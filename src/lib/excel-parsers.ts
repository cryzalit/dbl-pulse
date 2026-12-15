import * as XLSX from "xlsx";
import {
  BASELINE_EDRPOU,
  COHORT,
  FACILITY_EXCLUDE_TOKENS,
  normalizeEdrpou,
  parseUah,
} from "./cohort";
import type { AnchorControl, CtHospitalRow } from "./types";

const AMOUNT_HEADERS = [
  "фактична сума оплати",
  "сума оплати",
  "до сплати",
  "оплачено",
  "сума за актом",
  "фактично оплачено",
  "нараховано до сплати",
];
const TOTAL_WORDS = ["всього", "разом", "усього", "підсумок", "загалом", "total"];

export function parseAccountingAnchorBuffer(buffer: Buffer, filename: string): AnchorControl {
  const wb = XLSX.read(buffer, { type: "buffer" });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "" });
  if (!rows.length) throw new Error("Обраний файл порожній.");

  let hdrIdx = 0;
  let bestScore = -1;
  for (let i = 0; i < Math.min(25, rows.length); i++) {
    const joined = (rows[i] || []).map((c) => String(c).toLowerCase()).join(" | ");
    let score = 0;
    if (AMOUNT_HEADERS.some((k) => joined.includes(k))) score += 3;
    if (["пакет", "група послуг", "період", "договір", "єдрпоу"].some((k) => joined.includes(k))) score += 2;
    if (score > bestScore) {
      bestScore = score;
      hdrIdx = i;
    }
  }

  const headers = (rows[hdrIdx] || []).map((h, idx) => String(h || `col_${idx}`).trim());
  const amtIdx = headers.findIndex((h) =>
    AMOUNT_HEADERS.some((kw) => h.toLowerCase().includes(kw))
  );
  if (amtIdx === -1) {
    throw new Error(
      `У файлі «${filename}» не знайдено стовпця із сумою оплати (очікується «Фактична сума оплати» або «До сплати»).`
    );
  }

  const edrpouIdx = headers.findIndex(
    (h) => h.toLowerCase().includes("єдрпоу") || h.toLowerCase().includes("edrpou")
  );

  let detailSum = 0;
  let detailCount = 0;
  const explicitTotals: number[] = [];

  for (let r = hdrIdx + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    if (edrpouIdx !== -1 && row[edrpouIdx]) {
      const code = normalizeEdrpou(row[edrpouIdx]);
      if (/^\d{8}$/.test(code) && code !== BASELINE_EDRPOU) continue;
    }
    const val = parseUah(row[amtIdx]);
    if (val === 0) continue;

    const otherText = row
      .filter((_, idx) => idx !== amtIdx)
      .map((c) => String(c).trim().toLowerCase())
      .join(" ");

    const isTotal =
      !otherText.trim() ||
      TOTAL_WORDS.some((w) => new RegExp(`(^|\\s|:)${w}(\\s|:|$)`).test(otherText));

    if (isTotal) {
      explicitTotals.push(val);
    } else {
      detailSum += val;
      detailCount += 1;
    }
  }

  let finalTotal = Math.round(detailSum * 100) / 100;
  let internalCheck = "NO_TOTAL_ROW";
  if (detailCount === 0 && explicitTotals.length > 0) {
    finalTotal = Math.round(Math.max(...explicitTotals) * 100) / 100;
    internalCheck = "FROM_TOTAL_ONLY";
  } else if (explicitTotals.length > 0) {
    const closest = explicitTotals.reduce((a, b) =>
      Math.abs(b - finalTotal) < Math.abs(a - finalTotal) ? b : a
    );
    internalCheck =
      Math.abs(closest - finalTotal) <= 1.0
        ? "VERIFIED_EXACT_MATCH"
        : `MISMATCH_WITH_TOTAL_ROW (${closest.toFixed(2)})`;
  }

  return {
    expectedPaidTotalUah: finalTotal,
    tolerancePct: 0.5,
    sourceFilename: filename,
    detailRowsSummed: detailCount,
    internalSheetCheck: internalCheck,
    updatedAtUtc: new Date().toISOString().replace("T", " ").slice(0, 16) + " UTC",
  };
}

function matchCohortFacility(raw: unknown): string | null {
  const txt = String(raw ?? "").trim().toLowerCase();
  if (!txt) return null;
  const codeMatches = txt.match(/\b\d{7,8}\b/g) || [];
  for (const m of codeMatches) {
    const padded = m.padStart(8, "0");
    if (COHORT[padded]) return padded;
  }
  if (FACILITY_EXCLUDE_TOKENS.some((ex) => txt.includes(ex))) return null;
  for (const [code, meta] of Object.entries(COHORT)) {
    if (meta.matchTokens.some((tok) => txt.includes(tok))) return code;
  }
  return null;
}

export interface CtImportPayload {
  sourceFilename: string;
  updatedAtUtc: string;
  rows: CtHospitalRow[];
}

export function parsePowerBiCtBuffer(buffer: Buffer, filename: string): CtImportPayload {
  const wb = XLSX.read(buffer, { type: "buffer" });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "" });
  if (!rows.length) throw new Error(`Файл «${filename}» порожній.`);

  let hdrIdx = 0;
  for (let i = 0; i < Math.min(20, rows.length); i++) {
    const joined = (rows[i] || []).map((c) => String(c).toLowerCase()).join(" | ");
    if (
      ["надавач", "заклад", "єдрпоу", "edrpou"].some((k) => joined.includes(k)) &&
      ["пацієнт", "зон", "обстежен", "послуг", "scan_zones"].some((k) => joined.includes(k))
    ) {
      hdrIdx = i;
      break;
    }
  }

  const headers = (rows[hdrIdx] || []).map((h, i) => String(h || `col_${i}`).trim().toLowerCase());
  const facIdxs = headers
    .map((h, idx) => (["єдрпоу", "edrpou", "надавач", "заклад", "лікарня"].some((k) => h.includes(k)) ? idx : -1))
    .filter((idx) => idx !== -1);
  const searchFacIdxs = facIdxs.length ? facIdxs : [0, 1];

  const patIdx = headers.findIndex((h) => ["пацієнт", "patients"].some((k) => h.includes(k)));
  const zoneIdx = headers.findIndex((h) =>
    ["кількість зон", "зон сканування", "кількість обстежень", "кількість послуг", "scan_zones"].some((k) =>
      h.includes(k)
    )
  );
  const docIdx = headers.findIndex((h) =>
    ["лікар", "виконавц", "doctors"].some((k) => h.includes(k))
  );

  if (patIdx === -1 && zoneIdx === -1) {
    throw new Error(`У файлі «${filename}» не знайдено стовпців кількості пацієнтів або зон сканування КТ.`);
  }

  const agg: Record<string, { patients: number; scanZones: number; doctors: number }> = {};
  for (let r = hdrIdx + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    let matched: string | null = null;
    for (const fi of searchFacIdxs) {
      matched = matchCohortFacility(row[fi]);
      if (matched) break;
    }
    if (!matched) continue;
    if (!agg[matched]) agg[matched] = { patients: 0, scanZones: 0, doctors: 0 };
    if (patIdx !== -1) agg[matched].patients += parseUah(row[patIdx]);
    if (zoneIdx !== -1) agg[matched].scanZones += parseUah(row[zoneIdx]);
    if (docIdx !== -1) agg[matched].doctors += parseUah(row[docIdx]);
  }

  const parsedRows: CtHospitalRow[] = Object.entries(agg).map(([edrpou, v]) => ({
    edrpou,
    hospital: COHORT[edrpou].name,
    cluster: COHORT[edrpou].cluster,
    patients: Math.round(v.patients),
    scanZones: Math.round(v.scanZones),
    doctors: Math.round(v.doctors),
    zonesPerPatient: v.patients > 0 ? Math.round((v.scanZones / v.patients) * 100) / 100 : 0,
    zonesPerDoctor: v.doctors > 0 ? Math.round((v.scanZones / v.doctors) * 10) / 10 : 0,
  }));

  parsedRows.sort((a, b) => b.scanZones - a.scanZones);

  return {
    sourceFilename: filename,
    updatedAtUtc: new Date().toISOString().replace("T", " ").slice(0, 16) + " UTC",
    rows: parsedRows,
  };
}
