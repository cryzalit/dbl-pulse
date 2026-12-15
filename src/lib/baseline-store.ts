import latestPulse from "./nhsu-baseline/reports/latest_pulse.json";
import contracts from "./nhsu-baseline/staging/contracts.json";
import packageGroups from "./nhsu-baseline/staging/package_groups.json";
import payments from "./nhsu-baseline/staging/payments.json";
import referrals from "./nhsu-baseline/staging/referrals.json";

const BUNDLED_MAP: Record<string, unknown> = {
  "reports/latest_pulse.json": latestPulse,
  "staging/contracts.json": contracts,
  "staging/package_groups.json": packageGroups,
  "staging/payments.json": payments,
  "staging/referrals.json": referrals,
};

export function readBundledBaseline<T>(relPath: string): T | null {
  const normalized = relPath.replace(/\\/g, "/");
  const entry = BUNDLED_MAP[normalized];
  if (!entry) return null;
  return JSON.parse(JSON.stringify(entry)) as T;
}
