import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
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

function parseCsvLine(line: string, sep: string): string[] {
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

async function fetchLatestCkanResource(datasetId: string): Promise<CkanResourceRaw> {
  const res = await fetch(`${CKAN_API_URL}?id=${datasetId}`, {
    headers: { "User-Agent": "DBL-Pulse-Analytics/3.0" },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Портал data.gov.ua повернув помилку HTTP ${res.status}`);
  const payload = (await res.json()) as { result?: { resources?: CkanResourceRaw[] } };
  const skip = ["структура", "опис", "паспорт", "словник", "schema"];

  const candidates: Array<{ year: number; mod: string; raw: CkanResourceRaw }> = [];
  for (const r of payload?.result?.resources || []) {
    const nm = String(r.name || "").toLowerCase();
    const url = String(r.url || "").toLowerCase();
    const fmt = String(r.format || "").toLowerCase();
    if (skip.some((w) => nm.includes(w))) continue;
    if (!["csv", "zip"].includes(fmt) && !url.endsWith(".csv") && !url.endsWith(".zip")) continue;
    const years = (`${nm} ${url}`.match(/202[4-9]/g) || []).map(Number);
    const maxY = years.length ? Math.max(...years) : 0;
    const mod = String(r.last_modified || r.created || "");
    candidates.push({ year: maxY, mod, raw: r });
  }
  if (!candidates.length) throw new Error(`Не знайдено файлів даних CSV/ZIP у наборі ${datasetId}`);
  candidates.sort((a, b) => (b.year !== a.year ? b.year - a.year : b.mod.localeCompare(a.mod)));
  return candidates[0].raw;
}

async function downloadToTmpWithSha256(url: string): Promise<{ tmpPath: string; sha256: string; isZip: boolean }> {
  const tmpPath = path.join(os.tmpdir(), `dbl_nhsu_${Date.now()}_${Math.random().toString(36).slice(2)}.dat`);
  const res = await fetch(url, { headers: { "User-Agent": "DBL-Pulse-Analytics/3.0" } });
  if (!res.ok || !res.body) throw new Error(`Не вдалося завантажити файл НСЗУ: HTTP ${res.status}`);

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
  onRow: (cols: string[], headers: string[]) => void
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
      sep = (line.match(/;/g) || []).length >= (line.match(/,/g) || []).length ? ";" : ",";
      headers = parseCsvLine(line, sep);
      continue;
    }
    scanned++;
    onRow(parseCsvLine(line, sep), headers);
  }
  return scanned;
}

async function processFileEntries(
  tmpPath: string,
  isZip: boolean,
  onRow: (cols: string[], headers: string[]) => void
): Promise<number> {
  if (!isZip) {
    return streamCsvLinesFromStream(fs.createReadStream(tmpPath), onRow);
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
          streamCsvLinesFromStream(readStream, onRow)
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

export async function syncContractsStep(): Promise<ContractsAgg> {
  const meta = await fetchLatestCkanResource(DATASETS.contracts);
  const { tmpPath, sha256, isZip } = await downloadToTmpWithSha256(meta.url);
  const byHospPkg: Record<string, Record<string, number>> = {};
  let matchedRows = 0;
  let idxE = -2, idxPkg = -2, idxAmt = -2;

  try {
    const scannedRows = await processFileEntries(tmpPath, isZip, (cols, headers) => {
      if (idxE === -2) {
        idxE = pickColumnIndex(headers, "edrpou");
        idxPkg = pickColumnIndex(headers, "package");
        idxAmt = pickColumnIndex(headers, "contract");
      }
      if (idxE === -1 || idxAmt === -1) return;
      const code = normalizeEdrpou(cols[idxE]);
      if (!COHORT[code]) return;
      matchedRows++;
      const pkg = (idxPkg !== -1 ? cols[idxPkg] : "Інший пакет")?.trim() || "Інший пакет";
      const amt = parseUah(cols[idxAmt]);
      byHospPkg[code] ??= {};
      byHospPkg[code][pkg] = (byHospPkg[code][pkg] || 0) + amt;
    });

    const agg: ContractsAgg = {
      passport: {
        datasetKey: "contracts",
        titleUk: "Укладені договори ПМГ",
        resourceId: String(meta.id || ""),
        resourceName: String(meta.name || "Договори ПМГ"),
        lastModified: String(meta.last_modified || meta.created || ""),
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
  const meta = await fetchLatestCkanResource(DATASETS.payments);
  const { tmpPath, sha256, isZip } = await downloadToTmpWithSha256(meta.url);
  const byHospPkg: Record<string, Record<string, number>> = {};
  const byHospPeriod: Record<string, Record<string, number>> = {};
  const grossByHosp: Record<string, number> = {};
  const deductionsByHosp: Record<string, number> = {};
  const periodsSet = new Set<string>();
  let matchedRows = 0;
  let idxE = -2, idxPkg = -2, idxAmt = -2, idxPer = -2;

  try {
    const scannedRows = await processFileEntries(tmpPath, isZip, (cols, headers) => {
      if (idxE === -2) {
        idxE = pickColumnIndex(headers, "edrpou");
        idxPkg = pickColumnIndex(headers, "package");
        idxAmt = pickColumnIndex(headers, "paid");
        idxPer = pickColumnIndex(headers, "period");
      }
      if (idxE === -1 || idxAmt === -1) return;
      const code = normalizeEdrpou(cols[idxE]);
      if (!COHORT[code]) return;
      matchedRows++;
      const pkg = (idxPkg !== -1 ? cols[idxPkg] : "Інший пакет")?.trim() || "Інший пакет";
      const amt = parseUah(cols[idxAmt]);
      const per = (idxPer !== -1 ? cols[idxPer] : "")?.trim() || "";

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
  const meta = await fetchLatestCkanResource(DATASETS.referrals);
  const { tmpPath, sha256, isZip } = await downloadToTmpWithSha256(meta.url);
  const localPmd = getLocalPmdSet();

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
  let idxS = -2, idxX = -2, idxCnt = -2, idxName = -2, idxSvc = -2;

  try {
    const scannedRows = await processFileEntries(tmpPath, isZip, (cols, headers) => {
      if (idxS === -2) {
        idxS = pickColumnIndex(headers, "sender");
        idxX = pickColumnIndex(headers, "executor");
        idxCnt = pickColumnIndex(headers, "refCnt");
        idxName = pickColumnIndex(headers, "execName");
        idxSvc = pickColumnIndex(headers, "svc");
      }
      if (idxS === -1 && idxX === -1) return;
      const sender = idxS !== -1 ? normalizeEdrpou(cols[idxS]) : "";
      if (!localPmd.has(sender)) return;

      matchedRows++;
      const exec = idxX !== -1 ? normalizeEdrpou(cols[idxX]) : "";
      const cnt = idxCnt !== -1 ? Math.max(0, parseUah(cols[idxCnt])) : 1;
      const ename = idxName !== -1 ? (cols[idxName] || "").trim() : "";
      const svc = idxSvc !== -1 ? (cols[idxSvc] || "Інші послуги").trim() : "Усі послуги";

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
        byExecutor[exec] ??= { name: COHORT[exec]?.name || ename || exec, count: 0 };
        byExecutor[exec].count += cnt;
        leakedByService[svc] = (leakedByService[svc] || 0) + cnt;
      }
    });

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
  const ignore = new Set([2025, 2026, 2027, 15, 30, 100, 1993457, 33578224, 25596594, 1993575, 1993546, 1993428, 42326482]);
  const clean = text.replace(/(\d)\s+(\d{3})/g, "$1$2").replace(/(\d)\s+(\d{3})/g, "$1$2");
  for (const tok of clean.match(/\b\d{3,}([.,]\d+)?\b/g) || []) {
    const iv = Math.round(Number(tok.replace(",", ".")));
    if (!ignore.has(iv) && !allowed.has(iv)) return false;
  }
  return true;
}

async function generateGeminiBulletsRest(apiKey: string, pulsePayload: unknown): Promise<string[] | null> {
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
  const contracts = await readJsonState<ContractsAgg>("staging/contracts.json");
  const payments = await readJsonState<PaymentsAgg>("staging/payments.json");
  const referrals = await readJsonState<ReferralsAgg>("staging/referrals.json");
  const anchor = await readJsonState<AnchorControl>("inputs/anchor_control.json");
  const ctImport = await readJsonState<CtImportPayload>("inputs/powerbi_ct.json");
  const prevPulse = await readJsonState<ExecutivePulseReport>("reports/latest_pulse.json");

  if (!contracts || !payments) {
    throw new Error("Спочатку натисніть «Оновити з data.gov.ua» для завантаження договорів та оплат НСЗУ.");
  }

  const allPackages = new Set<string>();
  for (const code of Object.keys(COHORT)) {
    Object.keys(contracts.byHospPkg[code] || {}).forEach((p) => allPackages.add(p));
    Object.keys(payments.byHospPkg[code] || {}).forEach((p) => allPackages.add(p));
  }

  const dolynaPaid = Object.values(payments.byHospPkg[BASELINE_EDRPOU] || {}).reduce((a, b) => a + b, 0);
  const dolynaContract = Object.values(contracts.byHospPkg[BASELINE_EDRPOU] || {}).reduce((a, b) => a + b, 0);
  const expectedCalendarExecPct = extractCalendarNormPct(payments.latestPeriod);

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
    if (payments.prevPeriod) {
      const curM = payments.byHospPeriod[code]?.[payments.latestPeriod] || 0;
      const prvM = payments.byHospPeriod[code]?.[payments.prevPeriod] || 0;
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
      median(ranking.filter((r) => r.edrpou !== BASELINE_EDRPOU && r.contractUah > 0).map((r) => r.execPct)) * 10
    ) / 10;
  const peerMomMedian = peerMomValues.length ? Math.round(median(peerMomValues) * 10) / 10 : null;
  const dolynaExecPct = dolynaContract > 0 ? Math.round((dolynaPaid / dolynaContract) * 1000) / 10 : 0;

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

    if (dp <= 0 && dc <= 0 && peerVals.length >= 2) {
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
      if (referrals.byExecutor[code]) {
        cohortInterceptions[code] = Math.round(referrals.byExecutor[code].count);
      }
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
    dolynaExecPct - peerExecMedian < -8
      ? "РИЗИК"
      : dolynaExecPct - peerExecMedian < -4
      ? "УВАГА"
      : "НОРМА";

  const kpi2Status: KpiStatus =
    dolRow.deductionPct > 3.0
      ? "РИЗИК"
      : dolRow.deductionPct > Math.max(1.0, peerDeductionMedian + 0.5)
      ? "УВАГА"
      : "НОРМА";

  const kpi5Status: KpiStatus =
    top3Pct > 75 || laggingPackagesCount >= 4
      ? "РИЗИК"
      : top3Pct > 66 || laggingPackagesCount >= 2
      ? "УВАГА"
      : "НОРМА";

  const kpi6Status: KpiStatus = under.length > 0 || missing.length > 0 ? "УВАГА" : "НОРМА";

  const passports: DatasetPassport[] = [
    contracts.passport,
    payments.passport,
    ...(referrals ? [referrals.passport] : []),
  ];

  // Пріоритетні управлінські фокуси (чіткі картки дій для керівника)
  const priorities: ActionPriorityItem[] = [];

  if (under.length > 0) {
    const topGap = under[0];
    priorities.push({
      level: "high",
      title: `Аудит кодування та потоку за пакетом «${topGap.package.slice(0, 62)}»`,
      detail: `Відставання від медіани ТОП-5 становить ${fmtPct(Math.abs(topGap.gapPct))}. Потенціал вирівнювання лише за цим пакетом: +${fmtMln(topGap.reserveUah)}.`,
      targetSection: "packages",
    });
  }

  if (kpi3.available && kpi3.kalushPct >= 8) {
    const topLeakSvc = kpi3.topServices[0]?.service || "консультативно-діагностичні послуги";
    priorities.push({
      level: kpi3.retentionPct < 65 ? "high" : "medium",
      title: `Повернення маршруту пацієнтів із ПМД громади (перетік у Калуську ЦРЛ — ${fmtPct(kpi3.kalushPct)})`,
      detail: `Зовнішні заклади погасили ${(kpi3.total - kpi3.retained).toLocaleString("uk-UA")} направлень куща. Головний напрям відтоку: «${topLeakSvc.slice(0, 65)}».`,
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

  if (missing.length > 0 && priorities.length < 3) {
    const topMiss = missing[0];
    priorities.push({
      level: "medium",
      title: `Оцінка запуску пакета «${topMiss.package.slice(0, 62)}» на наступний період`,
      detail: `Пакет уже працює у ${topMiss.peersCount} із 5 кластерних сусідів із медіанною виплатою ${fmtMln(topMiss.medianUah)}.`,
      targetSection: "packages",
    });
  }

  const delta: ExecutivePulseReport["delta"] =
    prevPulse && prevPulse.kpi1 && prevPulse.latestPeriod !== payments.latestPeriod
      ? {
          hasPrevious: true,
          previousPeriod: prevPulse.latestPeriod,
          rankShift: Number(prevPulse.kpi1.rank || dolynaRank) - dolynaRank,
          paidDeltaUah: Math.round(dolynaPaid - Number(prevPulse.kpi1.paidUah || 0)),
          execDeltaPp: Math.round((dolynaExecPct - Number(prevPulse.kpi1.execPct || 0)) * 10) / 10,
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
    deterministicBullets.push(
      `Маршрут пацієнта громади: у Долинській БЛ залишається ${fmtPct(kpi3.retentionPct)} погашених е-направлень куща (${kpi3.retained.toLocaleString("uk-UA")} із ${kpi3.total.toLocaleString("uk-UA")}), тоді як Калуська ЦРЛ перехоплює ${fmtPct(kpi3.kalushPct)} (${kpi3.kalushCount.toLocaleString("uk-UA")} направлень).`
    );
  }

  if (reserveTop5 > 0 && under.length > 0) {
    deterministicBullets.push(
      `Фінансовий резерв: підтягування відстаючих пакетів до медіанного рівня ТОП-5 кластерних лікарень дає розрахунковий потенціал +${fmtMln(reserveTop5)} (найбільший розрив — «${under[0].package.slice(0, 55)}»).`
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
      missing: missing.slice(0, 10),
      under: under.slice(0, 10),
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
