import crypto from "node:crypto";
import dns from "node:dns";
import fs from "node:fs";
import fsp from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { StringDecoder } from "node:string_decoder";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import * as iconv from "iconv-lite";
import * as yauzl from "yauzl";

import {
  BASELINE_EDRPOU,
  CKAN_API_URL,
  COHORT,
  DATASETS,
  formatFacilityDisplayName,
  getLocalPmdSet,
  normalizeEdrpou,
  parseUah,
  pickColumnIndex,
} from "./cohort";
import { buildCompetitorInsights } from "./competitor-analytics";
import type { CtImportPayload } from "./excel-parsers";
import { fmtMln, fmtPct } from "./format";
import { getStorageMode, readJsonState, writeJsonState } from "./storage";
import type {
  ActionPriorityItem,
  AnchorControl,
  DatasetPassport,
  DolynaPackageRow,
  ExecutivePulseReport,
  HospitalRankingRow,
  KpiStatus,
  LeakDestinationRow,
  MissingPackageRow,
  TrustStatus,
  UnderperformingPackageRow,
} from "./types";

// Захист від зависань IPv6 (Happy Eyeballs) при зверненні до data.gov.ua
try {
  dns.setDefaultResultOrder("ipv4first");
  if (typeof net.setDefaultAutoSelectFamily === "function") {
    net.setDefaultAutoSelectFamily(false);
  }
} catch {
  // Ігноруємо на середовищах без підтримки прапорця
}

export interface EntityInfo {
  edrpou: string;
  name: string;
}

interface ContractsAgg {
  passport: DatasetPassport;
  byHospPkg: Record<string, Record<string, number>>;
}

interface PaymentsAgg {
  passport: DatasetPassport;
  latestPeriod: string;
  prevPeriod: string | null;
  byHospPkg: Record<string, Record<string, number>>;
  byHospPeriod: Record<string, Record<string, number>>;
  grossByHosp: Record<string, number>;
  deductionsByHosp: Record<string, number>;
}

interface ReferralsAgg {
  passport: DatasetPassport;
  totalLocal: number;
  retainedInDolyna: number;
  pmdExternalTotal: number;
  pmdExternalToDolyna: number;
  internalSelfTotal: number;
  internalSelfKept: number;
  kalushIntercept: number;
  byExecutor: Record<string, { name: string; count: number }>;
  leakedByService: Record<string, number>;
}

interface CkanResourceRaw {
  id?: string;
  name?: string;
  url: string;
  format?: string;
  last_modified?: string;
  created?: string;
}

export function parseCsvLine(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === sep && !inQuotes) {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

async function fetchWithRetry(url: string, retries = 3): Promise<Response> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": "DBL-Pulse-Analytics/3.1" },
        cache: "no-store",
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} при зверненні до ${url}`);
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, attempt * 1500));
      }
    }
  }
  throw new Error(
    `Не вдалося отримати дані з data.gov.ua після ${retries} спроб: ${
      lastErr instanceof Error ? lastErr.message : String(lastErr)
    }`
  );
}

async function fetchCkanResources(datasetId: string): Promise<CkanResourceRaw[]> {
  const res = await fetchWithRetry(`${CKAN_API_URL}?id=${datasetId}`);
  const payload = (await res.json()) as { result?: { resources?: CkanResourceRaw[] } };
  return payload?.result?.resources || [];
}

function isDataCsvOrZip(r: CkanResourceRaw): boolean {
  const nm = String(r.name || "").toLowerCase();
  const url = String(r.url || "").toLowerCase();
  const fmt = String(r.format || "").toLowerCase();
  const skip = ["структура", "опис", "паспорт", "словник", "schema"];
  if (skip.some((w) => nm.includes(w))) return false;
  return (
    fmt.includes("csv") ||
    fmt.includes("zip") ||
    url.endsWith(".csv") ||
    url.endsWith(".zip")
  );
}

function extractYearAndQuarter(r: CkanResourceRaw): { year: number; quarter: number; mod: string } {
  const text = `${r.name || ""} ${r.url || ""}`.toLowerCase();
  const years = (text.match(/20[12]\d/g) || []).map(Number);
  const year = years.length ? Math.max(...years) : 0;
  const qMatch = text.match(/([1-4])\s*qrt|qrt\s*([1-4])/);
  const quarter = qMatch ? Number(qMatch[1] || qMatch[2]) : 0;
  const mod = String(r.last_modified || r.created || "");
  return { year, quarter, mod };
}

function pickContractsResources(resources: CkanResourceRaw[]): {
  contractsInfo: CkanResourceRaw;
  packageGroups: CkanResourceRaw | null;
} {
  const dataFiles = resources.filter(isDataCsvOrZip);
  const packageGroups =
    dataFiles.find((r) => `${r.name} ${r.url}`.toLowerCase().includes("package_groups")) || null;

  const contractsCandidates = dataFiles.filter((r) => {
    const s = `${r.name} ${r.url}`.toLowerCase();
    return !s.includes("package_groups") && !s.includes("address");
  });

  const explicitInfo = contractsCandidates.find((r) =>
    `${r.name} ${r.url}`.toLowerCase().includes("contracts_info")
  );
  if (explicitInfo) {
    return { contractsInfo: explicitInfo, packageGroups };
  }
  if (!contractsCandidates.length) {
    throw new Error("У наборі договорів data.gov.ua не знайдено таблиці pmg_contracts_info.csv");
  }
  contractsCandidates.sort((a, b) => {
    const ma = extractYearAndQuarter(a);
    const mb = extractYearAndQuarter(b);
    return mb.year !== ma.year ? mb.year - ma.year : mb.mod.localeCompare(ma.mod);
  });
  return { contractsInfo: contractsCandidates[0], packageGroups };
}

function pickPaymentsResource(resources: CkanResourceRaw[]): CkanResourceRaw {
  const dataFiles = resources.filter(isDataCsvOrZip);
  if (!dataFiles.length) {
    throw new Error("У наборі оплат НСЗУ на data.gov.ua не знайдено CSV/ZIP файлів");
  }
  const scored = dataFiles.map((raw) => {
    const s = `${raw.name} ${raw.url}`.toLowerCase();
    const isPmg = s.includes("_pmg_") ? 1 : 0;
    const { year, quarter, mod } = extractYearAndQuarter(raw);
    return { raw, isPmg, year, quarter, mod };
  });
  scored.sort((a, b) => {
    if (b.isPmg !== a.isPmg) return b.isPmg - a.isPmg;
    if (b.year !== a.year) return b.year - a.year;
    if (b.quarter !== a.quarter) return b.quarter - a.quarter;
    return b.mod.localeCompare(a.mod);
  });
  return scored[0].raw;
}

function pickReferralsResource(resources: CkanResourceRaw[]): CkanResourceRaw {
  const dataFiles = resources.filter(isDataCsvOrZip);
  if (!dataFiles.length) {
    throw new Error("У наборі е-направлень на data.gov.ua не знайдено CSV/ZIP файлів");
  }
  const scored = dataFiles.map((raw) => ({ raw, ...extractYearAndQuarter(raw) }));
  scored.sort((a, b) => {
    if (b.year !== a.year) return b.year - a.year;
    if (b.quarter !== a.quarter) return b.quarter - a.quarter;
    return b.mod.localeCompare(a.mod);
  });
  return scored[0].raw;
}

async function downloadToTmpWithSha256(
  url: string
): Promise<{ tmpPath: string; sha256: string; isZip: boolean }> {
  const tmpPath = path.join(
    os.tmpdir(),
    `dbl_nhsu_${Date.now()}_${Math.random().toString(36).slice(2)}.dat`
  );
  const res = await fetchWithRetry(url);
  if (!res.body) throw new Error("Порожня відповідь сервера data.gov.ua при завантаженні файлу");

  const hash = crypto.createHash("sha256");
  const nodeRead = Readable.fromWeb(res.body as unknown as WebReadableStream);
  nodeRead.on("data", (chunk: Buffer) => hash.update(chunk));
  await pipeline(nodeRead, fs.createWriteStream(tmpPath));

  const fd = await fsp.open(tmpPath, "r");
  const magic = Buffer.alloc(4);
  await fd.read(magic, 0, 4, 0);
  await fd.close();
  const isZip = magic[0] === 0x50 && magic[1] === 0x4b;

  return { tmpPath, sha256: hash.digest("hex"), isZip };
}

function createAutoEncodingTransform(): Transform {
  let detected: "utf8" | "win1251" | null = null;
  const utf8Decoder = new StringDecoder("utf8");
  let probeBuf = Buffer.alloc(0);

  function detectOnCompleteBoundary(buf: Buffer): "utf8" | "win1251" {
    const nlIdx = buf.indexOf(0x0a);
    const safeSlice =
      nlIdx > 0 ? buf.subarray(0, nlIdx) : buf.subarray(0, Math.max(1, buf.length - 4));
    const sampleTxt = safeSlice.toString("utf8");
    return sampleTxt.includes("\ufffd") ? "win1251" : "utf8";
  }

  return new Transform({
    decodeStrings: false,
    transform(chunk: Buffer, _enc, cb) {
      try {
        if (!detected) {
          probeBuf = Buffer.concat([probeBuf, chunk]);
          if (probeBuf.indexOf(0x0a) === -1 && probeBuf.length < 8192) {
            cb();
            return;
          }
          detected = detectOnCompleteBoundary(probeBuf);
          const text =
            detected === "utf8"
              ? utf8Decoder.write(probeBuf)
              : iconv.decode(probeBuf, "win1251");
          probeBuf = Buffer.alloc(0);
          cb(null, text);
          return;
        }
        const text =
          detected === "utf8" ? utf8Decoder.write(chunk) : iconv.decode(chunk, "win1251");
        cb(null, text);
      } catch (err) {
        cb(err as Error);
      }
    },
    flush(cb) {
      try {
        if (!detected && probeBuf.length > 0) {
          detected = detectOnCompleteBoundary(probeBuf);
          const text =
            detected === "utf8"
              ? utf8Decoder.write(probeBuf) + utf8Decoder.end()
              : iconv.decode(probeBuf, "win1251");
          cb(null, text);
          return;
        }
        if (detected === "utf8") {
          const rem = utf8Decoder.end();
          if (rem) cb(null, rem);
          else cb();
        } else {
          cb();
        }
      } catch (err) {
        cb(err as Error);
      }
    },
  });
}

async function streamCsvLinesFromStream(
  rawStream: NodeJS.ReadableStream,
  onRow: (cols: string[], headers: string[]) => void,
  rawLineFilter?: (line: string) => boolean
): Promise<number> {
  const decoderTransform = createAutoEncodingTransform();
  rawStream.pipe(decoderTransform);
  rawStream.on("error", (err) => decoderTransform.destroy(err));

  const rl = readline.createInterface({ input: decoderTransform, crlfDelay: Infinity });
  let headers: string[] | null = null;
  let sep = ",";
  let scanned = 0;

  for await (const rawLine of rl) {
    const line = rawLine.replace(/^\uFEFF/, "").trim();
    if (!line) continue;
    if (!headers) {
      sep = (line.match(/;/g) || []).length > (line.match(/,/g) || []).length ? ";" : ",";
      headers = parseCsvLine(line, sep);
      continue;
    }
    scanned++;
    if (rawLineFilter && !rawLineFilter(line)) continue;
    onRow(parseCsvLine(line, sep), headers);
  }
  return scanned;
}

async function processFileEntries(
  tmpPath: string,
  isZip: boolean,
  onRow: (cols: string[], headers: string[]) => void,
  rawLineFilter?: (line: string) => boolean
): Promise<number> {
  if (!isZip) {
    return streamCsvLinesFromStream(fs.createReadStream(tmpPath), onRow, rawLineFilter);
  }

  return new Promise<number>((resolve, reject) => {
    let totalScanned = 0;
    yauzl.open(tmpPath, { lazyEntries: true }, (err, zipfile) => {
      if (err || !zipfile) return reject(err || new Error("Не вдалося відкрити ZIP-архів НСЗУ"));
      zipfile.readEntry();
      zipfile.on("entry", (entry) => {
        const fname = entry.fileName.toLowerCase();
        if (fname.endsWith("/") || fname.startsWith("__macosx") || !fname.endsWith(".csv")) {
          zipfile.readEntry();
          return;
        }
        zipfile.openReadStream(entry, (sErr, readStream) => {
          if (sErr || !readStream) return reject(sErr || new Error("Помилка читання CSV із ZIP"));
          streamCsvLinesFromStream(readStream, onRow, rawLineFilter)
            .then((cnt) => {
              totalScanned += cnt;
              zipfile.readEntry();
            })
            .catch(reject);
        });
      });
      zipfile.on("end", () => resolve(totalScanned));
      zipfile.on("error", reject);
    });
  });
}

async function fetchPackageGroupsDictionary(
  packageGroupsRes: CkanResourceRaw | null
): Promise<Record<string, string>> {
  let target = packageGroupsRes;
  if (!target) {
    const resources = await fetchCkanResources(DATASETS.contracts);
    target = pickContractsResources(resources).packageGroups;
  }
  if (!target) return {};

  const { tmpPath, isZip } = await downloadToTmpWithSha256(target.url);
  const pkgMap: Record<string, string> = {};
  let idxId = -2;
  let idxName = -2;

  try {
    await processFileEntries(tmpPath, isZip, (cols, headers) => {
      if (idxId === -2) {
        idxId = pickColumnIndex(headers, "packageId");
        idxName = pickColumnIndex(headers, "packageName");
      }
      if (idxId === -1 || idxName === -1) return;
      const id = String(cols[idxId] || "")
        .trim()
        .replace(/\.0$/, "");
      const nm = String(cols[idxName] || "").trim();
      if (!id || !nm) return;
      pkgMap[id] = nm.startsWith(`${id}.`) ? nm : `${id}. ${nm}`;
    });
    if (Object.keys(pkgMap).length > 0) {
      await writeJsonState("staging/package_groups.json", pkgMap);
    }
    return pkgMap;
  } finally {
    await fsp.unlink(tmpPath).catch(() => {});
  }
}

async function getOrLoadPackageGroups(): Promise<Record<string, string>> {
  const cached = await readJsonState<Record<string, string>>("staging/package_groups.json");
  if (cached && Object.keys(cached).length > 0) return cached;
  return fetchPackageGroupsDictionary(null);
}

function resolvePackageLabel(
  pkgIdVal: string | undefined,
  pkgTextVal: string | undefined,
  pkgMap: Record<string, string>
): string {
  const cleanId = String(pkgIdVal || "")
    .trim()
    .replace(/\.0$/, "");
  const cleanTxt = String(pkgTextVal || "").trim();

  if (cleanId && pkgMap[cleanId]) return pkgMap[cleanId];
  if (cleanTxt && /^\d+$/.test(cleanTxt) && pkgMap[cleanTxt]) return pkgMap[cleanTxt];
  if (cleanId && cleanTxt && cleanTxt !== cleanId) {
    return cleanTxt.startsWith(`${cleanId}.`) ? cleanTxt : `${cleanId}. ${cleanTxt}`;
  }
  if (cleanTxt) return cleanTxt;
  if (cleanId) return `Пакет №${cleanId}`;
  return "Інший пакет";
}

export async function syncContractsStep(): Promise<ContractsAgg> {
  const resources = await fetchCkanResources(DATASETS.contracts);
  const { contractsInfo, packageGroups } = pickContractsResources(resources);
  const pkgMap = await fetchPackageGroupsDictionary(packageGroups);

  const { tmpPath, sha256, isZip } = await downloadToTmpWithSha256(contractsInfo.url);
  const byHospPkg: Record<string, Record<string, number>> = {};
  const entityDirectory: Record<string, EntityInfo> = {};

  let matchedRows = 0;
  let idxEntityId = -2;
  let idxE = -2;
  let idxName = -2;
  let idxPkgId = -2;
  let idxPkgTxt = -2;
  let idxAmt = -2;

  try {
    const scannedRows = await processFileEntries(tmpPath, isZip, (cols, headers) => {
      if (idxE === -2) {
        idxEntityId = pickColumnIndex(headers, "entityId");
        idxE = pickColumnIndex(headers, "edrpou");
        idxName = pickColumnIndex(headers, "entityName");
        idxPkgId = pickColumnIndex(headers, "packageId");
        idxPkgTxt = pickColumnIndex(headers, "package");
        idxAmt = pickColumnIndex(headers, "contract");
      }
      if (idxE === -1 || idxAmt === -1) return;

      const code = normalizeEdrpou(cols[idxE]);
      if (idxEntityId !== -1) {
        const uuid = String(cols[idxEntityId] || "")
          .trim()
          .toLowerCase();
        if (uuid && code && !entityDirectory[uuid]) {
          const rawNm = idxName !== -1 ? cols[idxName] : "";
          entityDirectory[uuid] = {
            edrpou: code,
            name: formatFacilityDisplayName(rawNm, code),
          };
        }
      }

      if (!COHORT[code]) return;
      matchedRows++;
      const pkg = resolvePackageLabel(
        idxPkgId !== -1 ? cols[idxPkgId] : undefined,
        idxPkgTxt !== -1 ? cols[idxPkgTxt] : undefined,
        pkgMap
      );
      const amt = parseUah(cols[idxAmt]);
      byHospPkg[code] ??= {};
      byHospPkg[code][pkg] = (byHospPkg[code][pkg] || 0) + amt;
    });

    if (matchedRows === 0) {
      throw new Error(
        `У файлі договорів «${contractsInfo.name}» не знайдено жодного запису по 6 лікарнях когорти.`
      );
    }

    if (Object.keys(entityDirectory).length > 0) {
      await writeJsonState("staging/entities.json", entityDirectory);
    }

    const agg: ContractsAgg = {
      passport: {
        datasetKey: "contracts",
        titleUk: "Укладені договори ПМГ",
        resourceId: String(contractsInfo.id || ""),
        resourceName: String(contractsInfo.name || "Договори ПМГ"),
        lastModified: String(contractsInfo.last_modified || contractsInfo.created || ""),
        sha256,
        scannedRows,
        matchedRows,
      },
      byHospPkg,
    };
    await writeJsonState("staging/contracts.json", agg);
    return agg;
  } finally {
    await fsp.unlink(tmpPath).catch(() => {});
  }
}

export async function syncPaymentsStep(): Promise<PaymentsAgg> {
  const resources = await fetchCkanResources(DATASETS.payments);
  const meta = pickPaymentsResource(resources);
  const pkgMap = await getOrLoadPackageGroups();
  const { tmpPath, sha256, isZip } = await downloadToTmpWithSha256(meta.url);

  const byHospPkg: Record<string, Record<string, number>> = {};
  const byHospPeriod: Record<string, Record<string, number>> = {};
  const grossByHosp: Record<string, number> = {};
  const deductionsByHosp: Record<string, number> = {};
  const periodsSet = new Set<string>();

  let matchedRows = 0;
  let idxE = -2;
  let idxPkgId = -2;
  let idxPkgTxt = -2;
  let idxAmt = -2;
  let idxPerYear = -2;
  let idxPerMonth = -2;
  let idxPer = -2;

  try {
    const scannedRows = await processFileEntries(tmpPath, isZip, (cols, headers) => {
      if (idxE === -2) {
        idxE = pickColumnIndex(headers, "edrpou");
        idxPkgId = pickColumnIndex(headers, "packageId");
        idxPkgTxt = pickColumnIndex(headers, "package");
        idxAmt = pickColumnIndex(headers, "paid");
        idxPerYear = pickColumnIndex(headers, "periodYear");
        idxPerMonth = pickColumnIndex(headers, "periodMonth");
        idxPer = pickColumnIndex(headers, "period");
      }
      if (idxE === -1 || idxAmt === -1) return;

      const code = normalizeEdrpou(cols[idxE]);
      if (!COHORT[code]) return;
      matchedRows++;

      const pkg = resolvePackageLabel(
        idxPkgId !== -1 ? cols[idxPkgId] : undefined,
        idxPkgTxt !== -1 ? cols[idxPkgTxt] : undefined,
        pkgMap
      );
      const amt = parseUah(cols[idxAmt]);

      let per = "";
      if (idxPerYear !== -1 && idxPerMonth !== -1) {
        const y = String(cols[idxPerYear] || "").trim();
        const m = String(cols[idxPerMonth] || "").trim();
        if (/^20\d{2}$/.test(y) && /^\d{1,2}$/.test(m)) {
          per = `${y}-${m.padStart(2, "0")}`;
        }
      }
      if (!per && idxPer !== -1) {
        const rawPer = String(cols[idxPer] || "").trim();
        const ym = rawPer.match(/(20\d{2})[-/.](0?[1-9]|1[0-2])/);
        per = ym ? `${ym[1]}-${ym[2].padStart(2, "0")}` : rawPer;
      }

      byHospPkg[code] ??= {};
      byHospPkg[code][pkg] = (byHospPkg[code][pkg] || 0) + amt;

      if (per) {
        periodsSet.add(per);
        byHospPeriod[code] ??= {};
        byHospPeriod[code][per] = (byHospPeriod[code][per] || 0) + amt;
      }
      if (amt >= 0) grossByHosp[code] = (grossByHosp[code] || 0) + amt;
      else deductionsByHosp[code] = (deductionsByHosp[code] || 0) + amt;
    });

    if (matchedRows === 0) {
      throw new Error(
        `У файлі оплат «${meta.name}» не знайдено жодного запису по 6 лікарнях когорти.`
      );
    }

    const sortedPeriods = Array.from(periodsSet).sort();
    const agg: PaymentsAgg = {
      passport: {
        datasetKey: "payments",
        titleUk: "Фактичні оплати НСЗУ",
        resourceId: String(meta.id || ""),
        resourceName: String(meta.name || "Оплати надавачам ПМГ"),
        lastModified: String(meta.last_modified || meta.created || ""),
        sha256,
        scannedRows,
        matchedRows,
      },
      latestPeriod: sortedPeriods.length ? sortedPeriods[sortedPeriods.length - 1] : "Н/Д",
      prevPeriod: sortedPeriods.length >= 2 ? sortedPeriods[sortedPeriods.length - 2] : null,
      byHospPkg,
      byHospPeriod,
      grossByHosp,
      deductionsByHosp,
    };
    await writeJsonState("staging/payments.json", agg);
    return agg;
  } finally {
    await fsp.unlink(tmpPath).catch(() => {});
  }
}

export async function syncReferralsStep(): Promise<ReferralsAgg> {
  let entityDirectory = await readJsonState<Record<string, EntityInfo>>("staging/entities.json");
  if (!entityDirectory || Object.keys(entityDirectory).length === 0) {
    await syncContractsStep();
    entityDirectory =
      (await readJsonState<Record<string, EntityInfo>>("staging/entities.json")) || {};
  }

  const resources = await fetchCkanResources(DATASETS.referrals);
  const meta = pickReferralsResource(resources);
  const { tmpPath, sha256, isZip } = await downloadToTmpWithSha256(meta.url);
  const localPmd = getLocalPmdSet();

  // Швидкі токени (UUID + ЄДРПОУ) місцевої ПМД та ДБЛ для потокової фільтрації мільйонів рядків
  const senderFastTokens: string[] = Array.from(localPmd);
  for (const [uuid, info] of Object.entries(entityDirectory)) {
    if (localPmd.has(info.edrpou)) {
      senderFastTokens.push(uuid);
    }
  }

  let totalLocal = 0;
  let retainedInDolyna = 0;
  let pmdExternalTotal = 0;
  let pmdExternalToDolyna = 0;
  let internalSelfTotal = 0;
  let internalSelfKept = 0;
  let kalushIntercept = 0;
  const byExecutor: Record<string, { name: string; count: number }> = {};
  const leakedByService: Record<string, number> = {};
  let matchedRows = 0;
  let idxS = -2;
  let idxX = -2;
  let idxCnt = -2;
  let idxName = -2;
  let idxSvc = -2;
  let idxSvcCat = -2;

  const fastFilter = (line: string): boolean => {
    const low = line.toLowerCase();
    for (let i = 0; i < senderFastTokens.length; i++) {
      if (low.includes(senderFastTokens[i])) return true;
    }
    return false;
  };

  try {
    const scannedRows = await processFileEntries(
      tmpPath,
      isZip,
      (cols, headers) => {
        if (idxS === -2) {
          idxS = pickColumnIndex(headers, "sender");
          idxX = pickColumnIndex(headers, "executor");
          idxCnt = pickColumnIndex(headers, "refCnt");
          idxName = pickColumnIndex(headers, "execName");
          idxSvc = pickColumnIndex(headers, "svc");
          idxSvcCat = pickColumnIndex(headers, "svcCategory");
        }
        if (idxS === -1 || idxX === -1) return;

        const rawSender = String(cols[idxS] || "")
          .trim()
          .toLowerCase();
        if (!rawSender) return;
        const sender = entityDirectory?.[rawSender]?.edrpou || normalizeEdrpou(rawSender);
        if (!localPmd.has(sender)) return;

        const cnt = idxCnt !== -1 ? Math.max(0, Math.round(parseUah(cols[idxCnt]))) : 1;
        const rawExec = String(cols[idxX] || "")
          .trim()
          .toLowerCase();

        // Враховуємо лише фактично погашені направлення (де є виконавець і count_is_completed > 0)
        if (cnt <= 0 || !rawExec) return;

        matchedRows++;
        const execInfo = entityDirectory?.[rawExec];
        const exec = execInfo?.edrpou || normalizeEdrpou(rawExec);
        const rawEname = idxName !== -1 ? (cols[idxName] || "").trim() : "";
        const displayExecName =
          COHORT[exec]?.name ||
          execInfo?.name ||
          formatFacilityDisplayName(rawEname, exec);

        const svcMain = idxSvc !== -1 ? (cols[idxSvc] || "").trim() : "";
        const svcCat = idxSvcCat !== -1 ? (cols[idxSvcCat] || "").trim() : "";
        const svc = svcMain || svcCat || "Інші послуги";

        totalLocal += cnt;
        if (sender === BASELINE_EDRPOU) {
          internalSelfTotal += cnt;
          if (exec === BASELINE_EDRPOU) internalSelfKept += cnt;
        } else {
          pmdExternalTotal += cnt;
          if (exec === BASELINE_EDRPOU) pmdExternalToDolyna += cnt;
        }

        if (exec === BASELINE_EDRPOU) {
          retainedInDolyna += cnt;
        } else if (exec) {
          if (exec === "33578224") kalushIntercept += cnt;
          byExecutor[exec] ??= { name: displayExecName, count: 0 };
          byExecutor[exec].count += cnt;
          leakedByService[svc] = (leakedByService[svc] || 0) + cnt;
        }
      },
      fastFilter
    );

    const agg: ReferralsAgg = {
      passport: {
        datasetKey: "referrals",
        titleUk: "Електронні направлення ЕСОЗ",
        resourceId: String(meta.id || ""),
        resourceName: String(meta.name || "Погашені е-направлення"),
        lastModified: String(meta.last_modified || meta.created || ""),
        sha256,
        scannedRows,
        matchedRows,
      },
      totalLocal,
      retainedInDolyna,
      pmdExternalTotal,
      pmdExternalToDolyna,
      internalSelfTotal,
      internalSelfKept,
      kalushIntercept,
      byExecutor,
      leakedByService,
    };
    await writeJsonState("staging/referrals.json", agg);
    return agg;
  } finally {
    await fsp.unlink(tmpPath).catch(() => {});
  }
}

function median(nums: number[]): number {
  if (!nums.length) return 0;
  const s = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[mid - 1] + s[mid]) / 2 : s[mid];
}

function extractCalendarNormPct(periodStr: string): number | null {
  const m = String(periodStr).match(/202\d[-/.](0?[1-9]|1[0-2])/);
  if (!m) return null;
  return Math.round((Number(m[1]) / 12) * 1000) / 10;
}

function clipText(text: string, maxLen: number): string {
  const clean = String(text || "").trim();
  if (clean.length <= maxLen) return clean;
  const sliced = clean.slice(0, maxLen - 1);
  const lastSpace = sliced.lastIndexOf(" ");
  const base = lastSpace > maxLen * 0.6 ? sliced.slice(0, lastSpace) : sliced;
  const withEllipsis = `${base.replace(/[«",;:\s]+$/, "")}…`;
  return withEllipsis.includes("«") && !withEllipsis.includes("»")
    ? `${withEllipsis}»`
    : withEllipsis;
}

function validateSummaryNumbers(text: string, payload: unknown): boolean {
  const raw = JSON.stringify(payload);
  const allowed = new Set<number>();
  for (const m of raw.match(/-?\d+(\.\d+)?/g) || []) {
    const v = Math.abs(Number(m));
    allowed.add(Math.trunc(v));
    allowed.add(Math.round(v));
    if (v >= 1_000_000) {
      allowed.add(Math.trunc(v / 1_000_000));
      allowed.add(Math.round(v / 1_000_000));
    }
  }
  const ignore = new Set([
    2025, 2026, 2027, 15, 30, 100, 1993457, 33578224, 25596594, 1993575, 1993546, 1993428, 42326482,
  ]);
  const clean = text.replace(/(\d)\s+(\d{3})/g, "$1$2").replace(/(\d)\s+(\d{3})/g, "$1$2");
  for (const tok of clean.match(/\b\d{3,}([.,]\d+)?\b/g) || []) {
    const iv = Math.round(Number(tok.replace(",", ".")));
    if (!ignore.has(iv) && !allowed.has(iv)) return false;
  }
  return true;
}

async function generateGeminiBulletsRest(
  apiKey: string,
  pulsePayload: unknown
): Promise<string[] | null> {
  const model = process.env.GEMINI_MODEL || "gemini-2.5-pro";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const prompt =
    "Сформулюй рівно 4 стислі управлінські висновки для Генерального директора лікарні українською мовою (по 1 чіткому реченню, кожен рядок починається з '- ') ВИКЛЮЧНО на основі цифр цього JSON без жодних вигаданих чисел:\n" +
    JSON.stringify(pulsePayload);

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.05 },
    }),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
  const lines = rawText
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.startsWith("-"))
    .map((l) => l.replace(/^[-•*\s]+/, "").trim());
  if (lines.length >= 3 && validateSummaryNumbers(lines.join(" "), pulsePayload)) {
    return lines.slice(0, 4);
  }
  return null;
}

export async function finalizeExecutivePulse(): Promise<ExecutivePulseReport> {
  let contracts = await readJsonState<ContractsAgg>("staging/contracts.json");
  let payments = await readJsonState<PaymentsAgg>("staging/payments.json");
  const referrals = await readJsonState<ReferralsAgg>("staging/referrals.json");
  const anchor = await readJsonState<AnchorControl>("inputs/anchor_control.json");
  const ctImport = await readJsonState<CtImportPayload>("inputs/powerbi_ct.json");
  const prevPulse = await readJsonState<ExecutivePulseReport>("reports/latest_pulse.json");

  if (!contracts) contracts = await syncContractsStep();
  if (!payments) payments = await syncPaymentsStep();

  const allPackages = new Set<string>();
  for (const code of Object.keys(COHORT)) {
    Object.keys(contracts.byHospPkg[code] || {}).forEach((p) => allPackages.add(p));
    Object.keys(payments.byHospPkg[code] || {}).forEach((p) => allPackages.add(p));
  }

  const dolynaPaid = Object.values(payments.byHospPkg[BASELINE_EDRPOU] || {}).reduce(
    (a, b) => a + b,
    0
  );
  const dolynaContract = Object.values(contracts.byHospPkg[BASELINE_EDRPOU] || {}).reduce(
    (a, b) => a + b,
    0
  );

  if (dolynaPaid <= 0 && dolynaContract <= 0) {
    throw new Error(
      "Перевірка цілісності V0: після обробки реєстрів НСЗУ суми договорів та оплат по КНП «Долинська БЛ» дорівнюють 0. Звіт із нульовими даними заблоковано."
    );
  }

  const sortedPeriods = Array.from(
    new Set(
      Object.keys(COHORT).flatMap((code) => Object.keys(payments.byHospPeriod[code] || {}))
    )
  ).sort();

  let momCurPeriod: string | null = payments.latestPeriod !== "Н/Д" ? payments.latestPeriod : null;
  let momPrevPeriod: string | null = payments.prevPeriod;
  let trailingTrancheRatio = 1;

  if (sortedPeriods.length >= 2) {
    const lastP = sortedPeriods[sortedPeriods.length - 1];
    const prevP = sortedPeriods[sortedPeriods.length - 2];
    const cohortLastSum = Object.keys(COHORT).reduce(
      (s, c) => s + (payments.byHospPeriod[c]?.[lastP] || 0),
      0
    );
    const cohortPrevSum = Object.keys(COHORT).reduce(
      (s, c) => s + (payments.byHospPeriod[c]?.[prevP] || 0),
      0
    );
    if (cohortPrevSum > 0 && cohortLastSum < cohortPrevSum * 0.65) {
      trailingTrancheRatio = Math.max(0.1, Math.min(1, cohortLastSum / cohortPrevSum));
      if (sortedPeriods.length >= 3) {
        momCurPeriod = sortedPeriods[sortedPeriods.length - 2];
        momPrevPeriod = sortedPeriods[sortedPeriods.length - 3];
      } else {
        momCurPeriod = null;
        momPrevPeriod = null;
      }
    }
  }

  const rawCalendarPct = extractCalendarNormPct(payments.latestPeriod);
  const expectedCalendarExecPct =
    rawCalendarPct !== null && trailingTrancheRatio < 0.99
      ? Math.round((rawCalendarPct - ((1 - trailingTrancheRatio) * 100) / 12) * 10) / 10
      : rawCalendarPct;
  const peerMomValues: number[] = [];
  let dolynaMomPct: number | null = null;

  const ranking: HospitalRankingRow[] = Object.values(COHORT).map((meta) => {
    const code = meta.edrpou;
    const cMap = contracts.byHospPkg[code] || {};
    const pMap = payments.byHospPkg[code] || {};
    const activeSet = new Set([
      ...Object.keys(cMap).filter((k) => cMap[k] > 0),
      ...Object.keys(pMap).filter((k) => pMap[k] > 0),
    ]);

    const cUah = Object.values(cMap).reduce((a, b) => a + b, 0);
    const pUah = Object.values(pMap).reduce((a, b) => a + b, 0);
    const execPct = cUah > 0 ? Math.round((pUah / cUah) * 1000) / 10 : 0;

    let momPct: number | null = null;
    if (momCurPeriod && momPrevPeriod) {
      const curM = payments.byHospPeriod[code]?.[momCurPeriod] || 0;
      const prvM = payments.byHospPeriod[code]?.[momPrevPeriod] || 0;
      if (prvM > 0) {
        momPct = Math.round(((curM - prvM) / prvM) * 1000) / 10;
        if (code === BASELINE_EDRPOU) dolynaMomPct = momPct;
        else peerMomValues.push(momPct);
      }
    }

    const gross = payments.grossByHosp[code] || 0;
    const ded = payments.deductionsByHosp[code] || 0;
    const dedPct = gross > 0 ? Math.round((Math.abs(ded) / gross) * 10000) / 100 : 0;

    return {
      rank: 0,
      edrpou: code,
      hospital: meta.name,
      shortName: meta.shortName,
      cluster: meta.cluster,
      role: meta.role,
      packagesCount: activeSet.size,
      contractUah: Math.round(cUah),
      paidUah: Math.round(pUah),
      execPct,
      momPct,
      deductionsUah: Math.round(ded),
      deductionPct: dedPct,
      deltaVsDolynaUah: Math.round(pUah - dolynaPaid),
    };
  });

  ranking.sort((a, b) => b.paidUah - a.paidUah);
  let dolynaRank = 1;
  ranking.forEach((r, idx) => {
    r.rank = idx + 1;
    if (r.edrpou === BASELINE_EDRPOU) dolynaRank = r.rank;
  });

  const leaderPaidUah = ranking[0]?.paidUah || 1;
  const cohortFoundInPayments = ranking.filter((r) => r.paidUah > 0).length;

  const peerExecMedian =
    Math.round(
      median(
        ranking
          .filter((r) => r.edrpou !== BASELINE_EDRPOU && r.contractUah > 0)
          .map((r) => r.execPct)
      ) * 10
    ) / 10;
  const peerMomMedian = peerMomValues.length ? Math.round(median(peerMomValues) * 10) / 10 : null;
  const dolynaExecPct =
    dolynaContract > 0 ? Math.round((dolynaPaid / dolynaContract) * 1000) / 10 : 0;

  // Шлюз V1: Еталонна звірка з бухгалтерією
  let anchorStatus: "PASS" | "WARN" | "EXTERNAL_ONLY" = "EXTERNAL_ONLY";
  let trustStatus: TrustStatus = "РЕЄСТР_НСЗУ";
  let anchorMessage =
    "Використано прямий офіційний реєстр НСЗУ з порталу data.gov.ua. Для перехресної звірки з бухгалтерією додайте внутрішній Excel-акт.";
  let anchorDiffUah: number | undefined;

  if (anchor && anchor.expectedPaidTotalUah > 0) {
    anchorDiffUah = Math.round((dolynaPaid - anchor.expectedPaidTotalUah) * 100) / 100;
    const diffPct = Math.round((Math.abs(anchorDiffUah) / anchor.expectedPaidTotalUah) * 100000) / 1000;
    const ok = diffPct <= (anchor.tolerancePct || 0.5);
    anchorStatus = ok ? "PASS" : "WARN";
    trustStatus = ok ? "ДАНИХ_ЗВІРЕНО" : "РОЗБІЖНІСТЬ_ЗВІРКИ";
    anchorMessage = ok
      ? `Сума по КНП «Долинська БЛ» збігається з бухгалтерським файлом «${anchor.sourceFilename}» (відхилення ${anchorDiffUah >= 0 ? "+" : ""}${anchorDiffUah.toLocaleString("uk-UA")} грн / ${fmtPct(diffPct, 3)}).`
      : `Увага: різниця між публічним реєстром data.gov.ua та файлом «${anchor.sourceFilename}» становить ${anchorDiffUah.toLocaleString("uk-UA")} грн (${fmtPct(diffPct, 2)}). Перевірте, чи обидва звіти охоплюють однаковий місяць.`;
  }

  // Пакетний портфель Долинської БЛ та точки росту (KPI 5 та KPI 6)
  const allDolynaPackages: DolynaPackageRow[] = [];
  const missing: MissingPackageRow[] = [];
  const under: UnderperformingPackageRow[] = [];

  for (const pkg of allPackages) {
    const dp = payments.byHospPkg[BASELINE_EDRPOU]?.[pkg] || 0;
    const dc = contracts.byHospPkg[BASELINE_EDRPOU]?.[pkg] || 0;

    const peerVals: number[] = [];
    const activePeerNames: string[] = [];
    for (const [code, meta] of Object.entries(COHORT)) {
      if (code === BASELINE_EDRPOU) continue;
      const pv = payments.byHospPkg[code]?.[pkg] || 0;
      const cv = contracts.byHospPkg[code]?.[pkg] || 0;
      if (pv > 0 || cv > 0) {
        peerVals.push(pv);
        activePeerNames.push(meta.shortName);
      }
    }

    const med = peerVals.length ? median(peerVals) : 0;
    const kal = payments.byHospPkg["33578224"]?.[pkg] || 0;
    const nad = payments.byHospPkg["01993575"]?.[pkg] || 0;

    if (dp > 0 || dc > 0) {
      allDolynaPackages.push({
        package: pkg,
        contractUah: Math.round(dc),
        paidUah: Math.round(dp),
        execPct: dc > 0 ? Math.round((dp / dc) * 1000) / 10 : 0,
        shareInBudgetPct: dolynaPaid > 0 ? Math.round((dp / dolynaPaid) * 1000) / 10 : 0,
        peerMedianPaidUah: Math.round(med),
        kalushPaidUah: Math.round(kal),
      });
    }

    if (!peerVals.length) continue;

    if (dp <= 0 && dc <= 0 && peerVals.length >= 2 && med > 0) {
      missing.push({
        package: pkg,
        peersCount: peerVals.length,
        activePeerNames,
        medianUah: Math.round(med),
        kalushUah: Math.round(kal),
        nadvirnaUah: Math.round(nad),
      });
    } else if (med > 0 && dp > 0 && (dp - med) / med <= -0.15) {
      under.push({
        package: pkg,
        dolynaUah: Math.round(dp),
        medianUah: Math.round(med),
        kalushUah: Math.round(kal),
        nadvirnaUah: Math.round(nad),
        gapPct: Math.round(((dp - med) / med) * 1000) / 10,
        reserveUah: Math.round(med - dp),
      });
    }
  }

  allDolynaPackages.sort((a, b) => b.paidUah - a.paidUah);
  missing.sort((a, b) => b.medianUah - a.medianUah);
  under.sort((a, b) => b.reserveUah - a.reserveUah);

  const top3Sum = allDolynaPackages.slice(0, 3).reduce((s, x) => s + x.paidUah, 0);
  const top3Pct = dolynaPaid > 0 ? Math.round((top3Sum / dolynaPaid) * 1000) / 10 : 0;
  const lagThreshold = expectedCalendarExecPct ? expectedCalendarExecPct - 12 : 50;
  const laggingPackagesCount = allDolynaPackages.filter(
    (p) => p.contractUah > 0 && p.execPct < lagThreshold
  ).length;
  const reserveTop5 = under.slice(0, 5).reduce((s, x) => s + x.reserveUah, 0);

  // KPI 3: Маршрут пацієнтів та витік е-направлень
  let kpi3: ExecutivePulseReport["kpi3"] = {
    available: false,
    status: "НЕМАЄ_ДАНИХ",
    total: 0,
    retained: 0,
    retentionPct: 0,
    pmdExternalCapturePct: null,
    internalSelfRetentionPct: null,
    kalushCount: 0,
    kalushPct: 0,
    otherLeakPct: 0,
    topDestinations: [],
    topServices: [],
  };

  if (referrals && referrals.totalLocal > 0) {
    const retPct = Math.round((referrals.retainedInDolyna / referrals.totalLocal) * 1000) / 10;
    const kalPct = Math.round((referrals.kalushIntercept / referrals.totalLocal) * 1000) / 10;
    const otherLeakPct = Math.max(0, Math.round((100 - retPct - kalPct) * 10) / 10);

    const pmdCapture =
      referrals.pmdExternalTotal > 0
        ? Math.round((referrals.pmdExternalToDolyna / referrals.pmdExternalTotal) * 1000) / 10
        : null;
    const selfRet =
      referrals.internalSelfTotal > 0
        ? Math.round((referrals.internalSelfKept / referrals.internalSelfTotal) * 1000) / 10
        : null;

    const leakedTotal = Math.max(1, referrals.totalLocal - referrals.retainedInDolyna);
    const topDestinations: LeakDestinationRow[] = Object.entries(referrals.byExecutor)
      .map(([edrpou, v]) => ({
        edrpou,
        facility: v.name,
        count: Math.round(v.count),
        sharePct: Math.round((v.count / referrals.totalLocal) * 1000) / 10,
        isClusterCompetitor: Boolean(COHORT[edrpou]),
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);

    const topServices = Object.entries(referrals.leakedByService)
      .map(([service, count]) => ({
        service,
        count: Math.round(count),
        shareOfLeakPct: Math.round((count / leakedTotal) * 1000) / 10,
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 7);

    const cohortInterceptions: Record<string, number> = {};
    for (const code of Object.keys(COHORT)) {
      if (code === BASELINE_EDRPOU) continue;
      cohortInterceptions[code] = Math.round(referrals.byExecutor[code]?.count || 0);
    }

    kpi3 = {
      available: true,
      status: retPct >= 70 ? "НОРМА" : retPct >= 55 ? "УВАГА" : "РИЗИК",
      total: Math.round(referrals.totalLocal),
      retained: Math.round(referrals.retainedInDolyna),
      retentionPct: retPct,
      pmdExternalCapturePct: pmdCapture,
      internalSelfRetentionPct: selfRet,
      kalushCount: Math.round(referrals.kalushIntercept),
      kalushPct: kalPct,
      otherLeakPct,
      topDestinations,
      topServices,
      cohortInterceptions,
    };
  }

  // KPI 4: Продуктивність КТ
  let kpi4: ExecutivePulseReport["kpi4"] = {
    available: false,
    status: "НЕМАЄ_ДАНИХ",
    dolyna: null,
    peerMedianZones: 0,
    rows: [],
  };
  if (ctImport && ctImport.rows?.length > 0) {
    const dolCt = ctImport.rows.find((r) => r.edrpou === BASELINE_EDRPOU) || null;
    const peerMedZones = Math.round(
      median(ctImport.rows.filter((r) => r.edrpou !== BASELINE_EDRPOU).map((r) => r.scanZones))
    );
    const ctStatus: KpiStatus =
      dolCt && peerMedZones > 0 && dolCt.scanZones < peerMedZones * 0.75 ? "УВАГА" : "НОРМА";
    kpi4 = {
      available: true,
      status: ctStatus,
      sourceFilename: ctImport.sourceFilename,
      updatedAtUtc: ctImport.updatedAtUtc,
      dolyna: dolCt,
      peerMedianZones: peerMedZones,
      rows: ctImport.rows,
    };
  }

  const dolRow = ranking.find((r) => r.edrpou === BASELINE_EDRPOU)!;
  const peerDeductionMedian =
    Math.round(
      median(ranking.filter((r) => r.edrpou !== BASELINE_EDRPOU).map((r) => r.deductionPct)) * 100
    ) / 100;

  const kpi1Status: KpiStatus =
    dolynaPaid <= 0
      ? "НЕМАЄ_ДАНИХ"
      : dolynaExecPct - peerExecMedian < -8
      ? "РИЗИК"
      : dolynaExecPct - peerExecMedian < -4
      ? "УВАГА"
      : "НОРМА";

  const kpi2Status: KpiStatus =
    dolynaPaid <= 0
      ? "НЕМАЄ_ДАНИХ"
      : dolRow.deductionPct > 3.0
      ? "РИЗИК"
      : dolRow.deductionPct > Math.max(1.0, peerDeductionMedian + 0.5)
      ? "УВАГА"
      : "НОРМА";

  const kpi5Status: KpiStatus =
    allDolynaPackages.length === 0
      ? "НЕМАЄ_ДАНИХ"
      : top3Pct > 75 || laggingPackagesCount >= 4
      ? "РИЗИК"
      : top3Pct > 66 || laggingPackagesCount >= 2
      ? "УВАГА"
      : "НОРМА";

  const kpi6Status: KpiStatus =
    allDolynaPackages.length === 0
      ? "НЕМАЄ_ДАНИХ"
      : under.length > 0 || missing.length > 0
      ? "УВАГА"
      : "НОРМА";

  const passports: DatasetPassport[] = [
    contracts.passport,
    payments.passport,
    ...(referrals ? [referrals.passport] : []),
  ];

  const priorities: ActionPriorityItem[] = [];

  if (under.length > 0) {
    const topGap = under[0];
    priorities.push({
      level: "high",
      title: `Аудит кодування та потоку за пакетом «${clipText(topGap.package, 62)}»`,
      detail: `Відставання від медіани ТОП-5 становить ${fmtPct(Math.abs(topGap.gapPct))}. Потенціал вирівнювання лише за цим пакетом: +${fmtMln(topGap.reserveUah)}.`,
      targetSection: "packages",
    });
  }

  if (kpi3.available && kpi3.total > kpi3.retained) {
    const leakedCount = kpi3.total - kpi3.retained;
    const topDest = kpi3.topDestinations[0];
    const topLeakSvc = kpi3.topServices[0]?.service || "консультативно-діагностичні послуги";
    priorities.push({
      level: kpi3.retentionPct < 70 ? "high" : "medium",
      title: topDest
        ? `Маршрутизація пацієнтів куща (лідер відтоку — ${clipText(topDest.facility, 48)})`
        : "Контроль маршрутизації е-направлень громади",
      detail: `Зовнішні заклади погасили ${leakedCount.toLocaleString("uk-UA")} направлень куща (конверсія зовнішньої ПМД у ДБЛ — ${fmtPct(kpi3.pmdExternalCapturePct ?? kpi3.retentionPct)}). Топ послуга відтоку: «${clipText(topLeakSvc, 58)}».`,
      targetSection: "migration",
    });
  }

  if (dolRow.deductionsUah < 0) {
    priorities.push({
      level: kpi2Status === "НОРМА" ? "info" : "high",
      title: "Контроль ретроспективних перерахунків НСЗУ по ЕМЗ",
      detail: `Зняття попередніх періодів склали ${Math.abs(dolRow.deductionsUah).toLocaleString("uk-UA")} грн (${fmtPct(dolRow.deductionPct, 2)} обороту проти медіани сусідів ${fmtPct(peerDeductionMedian, 2)}).`,
      targetSection: "ranking",
    });
  }

  if (missing.length > 0 && priorities.length < 4) {
    const topMiss = missing[0];
    priorities.push({
      level: "medium",
      title: `Оцінка запуску пакета «${clipText(topMiss.package, 62)}» на наступний період`,
      detail: `Пакет уже працює у ${topMiss.peersCount} із 5 кластерних сусідів із медіанною виплатою ${fmtMln(topMiss.medianUah)}.`,
      targetSection: "packages",
    });
  }

  const delta: ExecutivePulseReport["delta"] =
    prevPulse &&
    !prevPulse.isDemo &&
    prevPulse.kpi1 &&
    prevPulse.kpi1.paidUah > 0 &&
    prevPulse.latestPeriod !== payments.latestPeriod
      ? {
          hasPrevious: true,
          previousPeriod: prevPulse.latestPeriod,
          rankShift: Number(prevPulse.kpi1.rank || dolynaRank) - dolynaRank,
          paidDeltaUah: Math.round(dolynaPaid - Number(prevPulse.kpi1.paidUah || 0)),
          execDeltaPp:
            Math.round((dolynaExecPct - Number(prevPulse.kpi1.execPct || 0)) * 10) / 10,
          retentionDeltaPp:
            kpi3.available && prevPulse.kpi3?.available
              ? Math.round((kpi3.retentionPct - prevPulse.kpi3.retentionPct) * 10) / 10
              : null,
        }
      : { hasPrevious: false };

  const nadvirnaRow = ranking.find((r) => r.edrpou === "01993575");
  const nadvirnaNote = nadvirnaRow
    ? ` (співмірна Надвірнянська ЦРЛ — ${fmtMln(nadvirnaRow.paidUah)}, вибірка ${fmtPct(nadvirnaRow.execPct)})`
    : "";

  const deterministicBullets: string[] = [
    `Фінансова позиція: КНП «Долинська БЛ» посідає #${dolynaRank} місце серед ${Object.keys(COHORT).length} кластерних лікарень когорти — фактично отримано ${fmtMln(dolynaPaid)}, вибірка річного договору ${fmtPct(dolynaExecPct)} при медіані ТОП-5 ${fmtPct(peerExecMedian)}${nadvirnaNote}.`,
    `Якість ведення ЕСОЗ: ретроспективні мінусові коригування НСЗУ становлять ${dolRow.deductionsUah.toLocaleString("uk-UA")} грн (${fmtPct(dolRow.deductionPct, 2)} обороту проти медіани конкурентів ${fmtPct(peerDeductionMedian, 2)}).`,
  ];

  if (kpi3.available) {
    const pmdClause =
      kpi3.pmdExternalCapturePct !== null
        ? `, із зовнішньої первинки ЦПМД залучено ${fmtPct(kpi3.pmdExternalCapturePct)}`
        : "";
    deterministicBullets.push(
      `Маршрут пацієнта громади: у Долинській БЛ погашено ${fmtPct(kpi3.retentionPct)} е-направлень куща (${kpi3.retained.toLocaleString("uk-UA")} із ${kpi3.total.toLocaleString("uk-UA")}${pmdClause}); зовнішній відтік склав ${(kpi3.total - kpi3.retained).toLocaleString("uk-UA")} направлень.`
    );
  }

  if (reserveTop5 > 0 && under.length > 0) {
    deterministicBullets.push(
      `Фінансовий резерв: підтягування ТОП-5 відстаючих пакетів до медіанного рівня кластерних лікарень дає розрахунковий потенціал +${fmtMln(reserveTop5)} (найбільший розрив — «${clipText(under[0].package, 58)}»).`
    );
  }

  const periodsSet = new Set<string>();
  for (const code of Object.keys(COHORT)) {
    Object.keys(payments.byHospPeriod[code] || {}).forEach((per) => periodsSet.add(per));
  }
  const cohortInsights = buildCompetitorInsights({
    ranking,
    contractsByHospPkg: contracts.byHospPkg,
    paymentsByHospPkg: payments.byHospPkg,
    paymentsByHospPeriod: payments.byHospPeriod,
    periods: Array.from(periodsSet).sort(),
  });

  const pulse: ExecutivePulseReport = {
    isDemo: false,
    generatedAt: new Date().toISOString().replace("T", " ").slice(0, 16) + " UTC",
    latestPeriod: payments.latestPeriod,
    prevPeriod: payments.prevPeriod,
    expectedCalendarExecPct,
    storageMode: getStorageMode(),
    verification: {
      trustStatus,
      anchorStatus,
      anchorMessage,
      anchorSource: anchor?.sourceFilename,
      anchorExpectedUah: anchor?.expectedPaidTotalUah,
      anchorDiffUah,
      cohortFoundInPayments,
      cohortExpected: Object.keys(COHORT).length,
      passports,
    },
    delta,
    bullets: deterministicBullets,
    priorities,
    kpi1: {
      status: kpi1Status,
      rank: dolynaRank,
      cohortSize: Object.keys(COHORT).length,
      paidUah: Math.round(dolynaPaid),
      contractUah: Math.round(dolynaContract),
      execPct: dolynaExecPct,
      peerExecMedianPct: peerExecMedian,
      momPct: dolynaMomPct,
      peerMomMedianPct: peerMomMedian,
      leaderPaidUah,
      ranking,
    },
    kpi2: {
      status: kpi2Status,
      grossPaidUah: Math.round(payments.grossByHosp[BASELINE_EDRPOU] || 0),
      deductionsUah: dolRow.deductionsUah,
      deductionPct: dolRow.deductionPct,
      peerMedianDeductionPct: peerDeductionMedian,
    },
    kpi3,
    kpi4,
    kpi5: {
      status: kpi5Status,
      top3Pct,
      activePackagesCount: allDolynaPackages.length,
      laggingPackagesCount,
      allDolynaPackages,
    },
    kpi6: {
      status: kpi6Status,
      reserveUah: reserveTop5,
      missing: missing.slice(0, 15),
      under: under.slice(0, 15),
    },
    cohortInsights,
  };

  if (process.env.GEMINI_API_KEY) {
    try {
      const aiBullets = await generateGeminiBulletsRest(process.env.GEMINI_API_KEY, pulse);
      if (aiBullets) pulse.bullets = aiBullets;
    } catch {
      // Залишаємо перевірені детерміновані висновки
    }
  }

  await writeJsonState("reports/latest_pulse.json", pulse);
  return pulse;
}
