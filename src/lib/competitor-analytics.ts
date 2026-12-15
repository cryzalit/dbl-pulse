import { BASELINE_EDRPOU, COHORT } from "./cohort";
import type {
  CompetitorScoreRow,
  ExecutivePulseReport,
  HospitalPackageMetric,
  HospitalRankingRow,
  PackageCompetitorRow,
} from "./types";

export function medianNumber(nums: number[]): number {
  if (!nums.length) return 0;
  const s = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[mid - 1] + s[mid]) / 2 : s[mid];
}

export interface BuildCohortInsightsInput {
  ranking: HospitalRankingRow[];
  contractsByHospPkg: Record<string, Record<string, number>>;
  paymentsByHospPkg: Record<string, Record<string, number>>;
  paymentsByHospPeriod: Record<string, Record<string, number>>;
  periods: string[];
}

export function buildCompetitorInsights(
  input: BuildCohortInsightsInput
): NonNullable<ExecutivePulseReport["cohortInsights"]> {
  const { ranking, contractsByHospPkg, paymentsByHospPkg, paymentsByHospPeriod, periods } = input;

  const cohortTotalPaidUah = ranking.reduce((sum, r) => sum + Math.max(0, r.paidUah), 0);
  const cohortTotalContractUah = ranking.reduce((sum, r) => sum + Math.max(0, r.contractUah), 0);

  for (const r of ranking) {
    r.marketSharePct =
      cohortTotalPaidUah > 0 ? Math.round((r.paidUah / cohortTotalPaidUah) * 1000) / 10 : 0;
  }

  // Збір повної матриці пакетів для всіх 6 лікарень
  const allPackages = new Set<string>();
  for (const code of Object.keys(COHORT)) {
    Object.keys(contractsByHospPkg[code] || {}).forEach((p) => allPackages.add(p));
    Object.keys(paymentsByHospPkg[code] || {}).forEach((p) => allPackages.add(p));
  }

  const packageMatrix: PackageCompetitorRow[] = [];
  for (const pkg of allPackages) {
    const byHospital: Record<string, HospitalPackageMetric> = {};
    const peerPaidVals: number[] = [];
    const activeEntries: Array<{ edrpou: string; paidUah: number }> = [];

    for (const code of Object.keys(COHORT)) {
      const c = Math.round(contractsByHospPkg[code]?.[pkg] || 0);
      const p = Math.round(paymentsByHospPkg[code]?.[pkg] || 0);
      const execPct = c > 0 ? Math.round((p / c) * 1000) / 10 : 0;
      byHospital[code] = { contractUah: c, paidUah: p, execPct };

      if (c > 0 || p > 0) {
        activeEntries.push({ edrpou: code, paidUah: p });
        if (code !== BASELINE_EDRPOU) {
          peerPaidVals.push(p);
        }
      }
    }

    if (!activeEntries.length) continue;

    activeEntries.sort((a, b) => b.paidUah - a.paidUah);
    const leader = activeEntries[0];
    const dolynaIdx = activeEntries.findIndex((e) => e.edrpou === BASELINE_EDRPOU);
    const dolynaMetric = byHospital[BASELINE_EDRPOU] || { contractUah: 0, paidUah: 0, execPct: 0 };

    packageMatrix.push({
      package: pkg,
      byHospital,
      peerMedianPaidUah: Math.round(medianNumber(peerPaidVals)),
      leaderEdrpou: leader.edrpou,
      leaderShortName: COHORT[leader.edrpou]?.shortName || leader.edrpou,
      leaderPaidUah: leader.paidUah,
      dolynaPaidUah: dolynaMetric.paidUah,
      dolynaContractUah: dolynaMetric.contractUah,
      dolynaRank: dolynaIdx >= 0 ? dolynaIdx + 1 : null,
      activePeersCount: peerPaidVals.length,
    });
  }

  packageMatrix.sort((a, b) => {
    const maxA = Math.max(a.leaderPaidUah, a.dolynaPaidUah);
    const maxB = Math.max(b.leaderPaidUah, b.dolynaPaidUah);
    return maxB - maxA;
  });

  // Індекс конкурентоспроможності за 6 вимірами (0–100 в межах когорти)
  const leaderPaid = Math.max(1, ...ranking.map((r) => r.paidUah));
  const maxExec = Math.max(1, ...ranking.map((r) => r.execPct));
  const maxPkgs = Math.max(1, ...ranking.map((r) => r.packagesCount));

  const momList = ranking.map((r) => r.momPct).filter((v): v is number => v !== null);
  const minMom = momList.length ? Math.min(...momList) : 0;
  const maxMom = momList.length ? Math.max(...momList) : 0;

  const avgPerPkgMap: Record<string, number> = {};
  const top3PctMap: Record<string, number> = {};

  for (const r of ranking) {
    const pVals = Object.values(paymentsByHospPkg[r.edrpou] || {})
      .filter((v) => v > 0)
      .sort((a, b) => b - a);
    const top3Sum = pVals.slice(0, 3).reduce((s, v) => s + v, 0);
    top3PctMap[r.edrpou] = r.paidUah > 0 ? Math.round((top3Sum / r.paidUah) * 1000) / 10 : 0;
    avgPerPkgMap[r.edrpou] = r.packagesCount > 0 ? Math.round(r.paidUah / r.packagesCount) : 0;
  }

  const maxAvgPerPkg = Math.max(1, ...Object.values(avgPerPkgMap));

  const scores: CompetitorScoreRow[] = ranking.map((r) => {
    const scale = Math.round((r.paidUah / leaderPaid) * 100);
    const execution = Math.min(100, Math.round((r.execPct / maxExec) * 100));
    const breadth = Math.round((r.packagesCount / maxPkgs) * 100);
    const esozQuality = Math.max(0, Math.min(100, Math.round(100 - r.deductionPct * 15)));
    const efficiency = Math.round((avgPerPkgMap[r.edrpou] / maxAvgPerPkg) * 100);

    let momentum = 60;
    if (r.momPct !== null) {
      momentum =
        maxMom > minMom
          ? Math.round(30 + ((r.momPct - minMom) / (maxMom - minMom)) * 70)
          : 75;
    }

    const compositeScore = Math.round(
      scale * 0.25 +
        execution * 0.25 +
        esozQuality * 0.15 +
        breadth * 0.15 +
        momentum * 0.1 +
        efficiency * 0.1
    );

    return {
      edrpou: r.edrpou,
      shortName: r.shortName,
      hospital: r.hospital,
      cluster: r.cluster,
      compositeScore,
      marketSharePct: r.marketSharePct || 0,
      avgPaidPerPackageUah: avgPerPkgMap[r.edrpou],
      top3ConcentrationPct: top3PctMap[r.edrpou],
      pillars: {
        scale,
        execution,
        momentum,
        esozQuality,
        breadth,
        efficiency,
      },
    };
  });

  // Останні 12 звітних періодів для тренду
  const recentPeriods = [...periods].sort().slice(-12);
  const monthlyByHosp: Record<string, Record<string, number>> = {};
  for (const code of Object.keys(COHORT)) {
    monthlyByHosp[code] = {};
    for (const per of recentPeriods) {
      monthlyByHosp[code][per] = Math.round(paymentsByHospPeriod[code]?.[per] || 0);
    }
  }

  return {
    periods: recentPeriods,
    monthlyByHosp,
    scores,
    packageMatrix,
    cohortTotalPaidUah: Math.round(cohortTotalPaidUah),
    cohortTotalContractUah: Math.round(cohortTotalContractUah),
  };
}
