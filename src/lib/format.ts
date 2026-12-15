/**
 * Єдиний модуль українського форматування чисел, грошових сум, відсотків і періодів
 * для ідеальної читабельності в таблицях і картках керівника.
 */

export function fmtInt(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return "—";
  return Math.round(val).toLocaleString("uk-UA");
}

export function fmtUahExact(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return "—";
  return `${val.toLocaleString("uk-UA", { minimumFractionDigits: 0, maximumFractionDigits: 0 })} грн`;
}

export function fmtMln(val: number | null | undefined, withSign = false): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return "—";
  const mln = val / 1_000_000;
  const sign = withSign && mln > 0 ? "+" : "";
  return `${sign}${mln.toLocaleString("uk-UA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} млн грн`;
}

export function fmtPct(val: number | null | undefined, digits = 1, withSign = false): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return "—";
  const sign = withSign && val > 0 ? "+" : "";
  return `${sign}${val.toLocaleString("uk-UA", { minimumFractionDigits: digits, maximumFractionDigits: digits })}%`;
}

export function fmtPeriodUk(rawPeriod: string | null | undefined): string {
  if (!rawPeriod || rawPeriod === "Н/Д") return "Актуальний зріз";
  const m = String(rawPeriod).match(/^(202\d)[-/.](0?[1-9]|1[0-2])$/);
  if (!m) return String(rawPeriod);
  const months = [
    "",
    "Січень",
    "Лютий",
    "Березень",
    "Квітень",
    "Травень",
    "Червень",
    "Липень",
    "Серпень",
    "Вересень",
    "Жовтень",
    "Листопад",
    "Грудень",
  ];
  const monthIdx = Number(m[2]);
  return `${months[monthIdx]} ${m[1]} (${rawPeriod})`;
}
