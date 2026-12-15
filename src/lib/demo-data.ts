import { BASELINE_EDRPOU, COHORT } from "./cohort";
import { buildCompetitorInsights, medianNumber } from "./competitor-analytics";
import { fmtMln, fmtPct } from "./format";
import type {
  ActionPriorityItem,
  CtHospitalRow,
  DolynaPackageRow,
  ExecutivePulseReport,
  HospitalRankingRow,
  LeakDestinationRow,
  MissingPackageRow,
  UnderperformingPackageRow,
} from "./types";

/**
 * Генерує математично узгоджений демонстраційний зріз (isDemo: true)
 * для ознайомлення керівника з аналітикою конкурентів до завантаження live-даних з data.gov.ua.
 */
export function buildDemoPulseReport(): ExecutivePulseReport {
  const periods = [
    "2026-01",
    "2026-02",
    "2026-03",
    "2026-04",
    "2026-05",
    "2026-06",
    "2026-07",
    "2026-08",
    "2026-09",
    "2026-10",
  ];
  const latestPeriod = periods[periods.length - 1];
  const prevPeriod = periods[periods.length - 2];

  // Набір типових пакетів ПМГ для кластерних лікарень (демо-модель)
  const rawContracts: Record<string, Record<string, number>> = {
    // 25596594 — Коломийська ЦРЛ (лідер регіону)
    "25596594": {
      "3. Хірургічні операції дорослим та дітям у стаціонарних умовах": 68_500_000,
      "4. Стаціонарна допомога дорослим та дітям без проведення хірургічних операцій": 59_200_000,
      "9. Профілактика, діагностика, спостереження та лікування в амбулаторних умовах": 41_400_000,
      "5. Медична допомога при гострому мозковому інсульті": 29_800_000,
      "6. Медична допомога при гострому інфаркті міокарда": 18_400_000,
      "11. Медична допомога при пологах": 14_200_000,
      "54. Реабілітаційна допомога дорослим і дітям у стаціонарних умовах": 17_600_000,
      "55. Реабілітаційна допомога дорослим і дітям у амбулаторних умовах": 9_300_000,
      "19. Стаціонарна паліативна медична допомога дорослим та дітям": 11_800_000,
      "17. Мамографія": 3_400_000,
      "14. Гістероскопія": 3_900_000,
      "15. Езофагогастродуоденоскопія": 4_800_000,
      "16. Колоноскопія": 4_100_000,
      "35. Секційне забезпечення / Готовність до НС": 12_500_000,
    },
    // 33578224 — Калуська ЦРЛ (прямий сусід по кластеру)
    "33578224": {
      "3. Хірургічні операції дорослим та дітям у стаціонарних умовах": 54_200_000,
      "4. Стаціонарна допомога дорослим та дітям без проведення хірургічних операцій": 48_900_000,
      "9. Профілактика, діагностика, спостереження та лікування в амбулаторних умовах": 35_800_000,
      "5. Медична допомога при гострому мозковому інсульті": 24_600_000,
      "6. Медична допомога при гострому інфаркті міокарда": 14_100_000,
      "11. Медична допомога при пологах": 11_400_000,
      "54. Реабілітаційна допомога дорослим і дітям у стаціонарних умовах": 14_900_000,
      "55. Реабілітаційна допомога дорослим і дітям у амбулаторних умовах": 7_800_000,
      "19. Стаціонарна паліативна медична допомога дорослим та дітям": 8_600_000,
      "17. Мамографія": 2_900_000,
      "15. Езофагогастродуоденоскопія": 3_600_000,
      "16. Колоноскопія": 3_100_000,
    },
    // 01993575 — Надвірнянська ЦРЛ (співмірний бенчмарк)
    "01993575": {
      "3. Хірургічні операції дорослим та дітям у стаціонарних умовах": 41_800_000,
      "4. Стаціонарна допомога дорослим та дітям без проведення хірургічних операцій": 43_500_000,
      "9. Профілактика, діагностика, спостереження та лікування в амбулаторних умовах": 28_900_000,
      "5. Медична допомога при гострому мозковому інсульті": 19_200_000,
      "11. Медична допомога при пологах": 10_600_000,
      "54. Реабілітаційна допомога дорослим і дітям у стаціонарних умовах": 12_400_000,
      "55. Реабілітаційна допомога дорослим і дітям у амбулаторних умовах": 6_400_000,
      "19. Стаціонарна паліативна медична допомога дорослим та дітям": 9_100_000,
      "17. Мамографія": 2_200_000,
      "15. Езофагогастродуоденоскопія": 3_100_000,
      "16. Колоноскопія": 2_400_000,
    },
    // 01993457 — Долинська БЛ (наш заклад)
    "01993457": {
      "3. Хірургічні операції дорослим та дітям у стаціонарних умовах": 38_400_000,
      "4. Стаціонарна допомога дорослим та дітям без проведення хірургічних операцій": 42_100_000,
      "9. Профілактика, діагностика, спостереження та лікування в амбулаторних умовах": 25_600_000,
      "5. Медична допомога при гострому мозковому інсульті": 17_800_000,
      "11. Медична допомога при пологах": 9_400_000,
      "54. Реабілітаційна допомога дорослим і дітям у стаціонарних умовах": 10_900_000,
      "19. Стаціонарна паліативна медична допомога дорослим та дітям": 8_200_000,
      "15. Езофагогастродуоденоскопія": 2_900_000,
      "16. Колоноскопія": 2_100_000,
      "17. Мамографія": 1_800_000,
    },
    // 01993546 — Косівська ЦРЛ
    "01993546": {
      "3. Хірургічні операції дорослим та дітям у стаціонарних умовах": 33_100_000,
      "4. Стаціонарна допомога дорослим та дітям без проведення хірургічних операцій": 38_600_000,
      "9. Профілактика, діагностика, спостереження та лікування в амбулаторних умовах": 22_800_000,
      "5. Медична допомога при гострому мозковому інсульті": 14_900_000,
      "11. Медична допомога при пологах": 8_900_000,
      "19. Стаціонарна паліативна медична допомога дорослим та дітям": 7_400_000,
      "54. Реабілітаційна допомога дорослим і дітям у стаціонарних умовах": 8_500_000,
      "15. Езофагогастродуоденоскопія": 2_400_000,
    },
    // 01993428 — Городенківська БЛІЛ
    "01993428": {
      "3. Хірургічні операції дорослим та дітям у стаціонарних умовах": 29_500_000,
      "4. Стаціонарна допомога дорослим та дітям без проведення хірургічних операцій": 35_200_000,
      "9. Профілактика, діагностика, спостереження та лікування в амбулаторних умовах": 21_400_000,
      "5. Медична допомога при гострому мозковому інсульті": 13_600_000,
      "11. Медична допомога при пологах": 7_200_000,
      "19. Стаціонарна паліативна медична допомога дорослим та дітям": 6_800_000,
      "55. Реабілітаційна допомога дорослим і дітям у амбулаторних умовах": 5_600_000,
      "14. Гістероскопія": 2_300_000,
      "15. Езофагогастродуоденоскопія": 2_100_000,
    },
  };

  // Індивідуальні коефіцієнти вибірки за 10 місяців (реалістична модель)
  const execRatios: Record<string, Record<string, number>> = {
    "25596594": { default: 0.84, "5. Медична допомога при гострому мозковому інсульті": 0.91 },
    "33578224": { default: 0.82, "9. Профілактика, діагностика, спостереження та лікування в амбулаторних умовах": 0.88 },
    "01993575": { default: 0.81, "3. Хірургічні операції дорослим та дітям у стаціонарних умовах": 0.85 },
    "01993457": {
      default: 0.79,
      "3. Хірургічні операції дорослим та дітям у стаціонарних умовах": 0.74,
      "9. Профілактика, діагностика, спостереження та лікування в амбулаторних умовах": 0.71,
      "54. Реабілітаційна допомога дорослим і дітям у стаціонарних умовах": 0.67,
      "5. Медична допомога при гострому мозковому інсульті": 0.86,
      "17. Мамографія": 0.62,
    },
    "01993546": { default: 0.78 },
    "01993428": { default: 0.77 },
  };

  const paymentsByHospPkg: Record<string, Record<string, number>> = {};
  for (const [code, pkgs] of Object.entries(rawContracts)) {
    paymentsByHospPkg[code] = {};
    for (const [pkg, cVal] of Object.entries(pkgs)) {
      const ratio = execRatios[code]?.[pkg] ?? execRatios[code]?.default ?? 0.8;
      paymentsByHospPkg[code][pkg] = Math.round(cVal * ratio);
    }
  }

  // Помісячна розбивка оплат (віддзеркалює загальну суму оплат)
  const monthWeights: Record<string, number[]> = {
    "25596594": [0.091, 0.093, 0.098, 0.097, 0.101, 0.102, 0.099, 0.102, 0.106, 0.111],
    "33578224": [0.092, 0.094, 0.097, 0.099, 0.100, 0.101, 0.098, 0.103, 0.105, 0.111],
    "01993575": [0.094, 0.095, 0.098, 0.099, 0.101, 0.100, 0.099, 0.102, 0.105, 0.107],
    "01993457": [0.095, 0.096, 0.098, 0.100, 0.099, 0.101, 0.097, 0.100, 0.105, 0.109],
    "01993546": [0.097, 0.098, 0.099, 0.100, 0.101, 0.100, 0.099, 0.101, 0.102, 0.103],
    "01993428": [0.096, 0.098, 0.100, 0.101, 0.100, 0.099, 0.098, 0.101, 0.103, 0.104],
  };

  const paymentsByHospPeriod: Record<string, Record<string, number>> = {};
  for (const code of Object.keys(COHORT)) {
    const totalPaid = Object.values(paymentsByHospPkg[code] || {}).reduce((s, v) => s + v, 0);
    const weights = monthWeights[code] || periods.map(() => 1 / periods.length);
    paymentsByHospPeriod[code] = {};
    periods.forEach((per, idx) => {
      paymentsByHospPeriod[code][per] = Math.round(totalPaid * weights[idx]);
    });
  }

  const deductionsByHosp: Record<string, number> = {
    "25596594": -1_840_000,
    "33578224": -1_620_000,
    "01993575": -1_350_000,
    "01993457": -1_890_000,
    "01993546": -1_180_000,
    "01993428": -1_240_000,
  };

  const dolynaPaid = Object.values(paymentsByHospPkg[BASELINE_EDRPOU]).reduce((a, b) => a + b, 0);
  const dolynaContract = Object.values(rawContracts[BASELINE_EDRPOU]).reduce((a, b) => a + b, 0);
  const dolynaExecPct = Math.round((dolynaPaid / dolynaContract) * 1000) / 10;

  const peerMomValues: number[] = [];
  let dolynaMomPct: number | null = null;

  const ranking: HospitalRankingRow[] = Object.values(COHORT).map((meta) => {
    const code = meta.edrpou;
    const cUah = Object.values(rawContracts[code] || {}).reduce((a, b) => a + b, 0);
    const pUah = Object.values(paymentsByHospPkg[code] || {}).reduce((a, b) => a + b, 0);
    const execPct = cUah > 0 ? Math.round((pUah / cUah) * 1000) / 10 : 0;
    const curM = paymentsByHospPeriod[code][latestPeriod];
    const prvM = paymentsByHospPeriod[code][prevPeriod];
    const momPct = prvM > 0 ? Math.round(((curM - prvM) / prvM) * 1000) / 10 : null;
    if (momPct !== null) {
      if (code === BASELINE_EDRPOU) dolynaMomPct = momPct;
      else peerMomValues.push(momPct);
    }

    const ded = deductionsByHosp[code] || 0;
    const gross = pUah + Math.abs(ded);
    const dedPct = gross > 0 ? Math.round((Math.abs(ded) / gross) * 10000) / 100 : 0;

    return {
      rank: 0,
      edrpou: code,
      hospital: meta.name,
      shortName: meta.shortName,
      cluster: meta.cluster,
      role: meta.role,
      packagesCount: Object.keys(rawContracts[code] || {}).length,
      contractUah: Math.round(cUah),
      paidUah: Math.round(pUah),
      execPct,
      momPct,
      deductionsUah: ded,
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

  const cohortInsights = buildCompetitorInsights({
    ranking,
    contractsByHospPkg: rawContracts,
    paymentsByHospPkg,
    paymentsByHospPeriod,
    periods,
  });

  const allPackages = new Set<string>();
  for (const code of Object.keys(COHORT)) {
    Object.keys(rawContracts[code] || {}).forEach((p) => allPackages.add(p));
  }

  const allDolynaPackages: DolynaPackageRow[] = [];
  const missing: MissingPackageRow[] = [];
  const under: UnderperformingPackageRow[] = [];

  for (const pkg of allPackages) {
    const dp = paymentsByHospPkg[BASELINE_EDRPOU]?.[pkg] || 0;
    const dc = rawContracts[BASELINE_EDRPOU]?.[pkg] || 0;
    const peerVals: number[] = [];
    const activePeerNames: string[] = [];

    for (const [code, meta] of Object.entries(COHORT)) {
      if (code === BASELINE_EDRPOU) continue;
      const pv = paymentsByHospPkg[code]?.[pkg] || 0;
      if (pv > 0) {
        peerVals.push(pv);
        activePeerNames.push(meta.shortName);
      }
    }

    const med = peerVals.length ? medianNumber(peerVals) : 0;
    const kal = paymentsByHospPkg["33578224"]?.[pkg] || 0;
    const nad = paymentsByHospPkg["01993575"]?.[pkg] || 0;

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
  const reserveTop5 = under.slice(0, 5).reduce((s, x) => s + x.reserveUah, 0);
  const peerExecMedian =
    Math.round(medianNumber(ranking.filter((r) => r.edrpou !== BASELINE_EDRPOU).map((r) => r.execPct)) * 10) / 10;
  const peerDeductionMedian =
    Math.round(medianNumber(ranking.filter((r) => r.edrpou !== BASELINE_EDRPOU).map((r) => r.deductionPct)) * 100) / 100;
  const dolRow = ranking.find((r) => r.edrpou === BASELINE_EDRPOU)!;

  // Демо-маршрути пацієнтів
  const totalRefs = 42_850;
  const retainedRefs = 27_420;
  const kalushRefs = 5_980;
  const topDestinations: LeakDestinationRow[] = [
    { edrpou: "33578224", facility: "КНП «Калуська ЦРЛ»", count: kalushRefs, sharePct: 14.0, isClusterCompetitor: true },
    { edrpou: "01993300", facility: "КНП «Івано-Франківська ОКЛ»", count: 4_120, sharePct: 9.6, isClusterCompetitor: false },
    { edrpou: "25596594", facility: "КНП «Коломийська ЦРЛ»", count: 920, sharePct: 2.1, isClusterCompetitor: true },
    { edrpou: "01993575", facility: "КНП «Надвірнянська ЦРЛ»", count: 480, sharePct: 1.1, isClusterCompetitor: true },
    { edrpou: "01993546", facility: "КНП «Косівська ЦРЛ»", count: 210, sharePct: 0.5, isClusterCompetitor: true },
    { edrpou: "01993428", facility: "КНП «Городенківська БЛІЛ»", count: 140, sharePct: 0.3, isClusterCompetitor: true },
  ];

  // Демо КТ
  const ctRows: CtHospitalRow[] = [
    { edrpou: "25596594", hospital: COHORT["25596594"].name, cluster: "Коломийський", patients: 4680, scanZones: 6820, doctors: 5, zonesPerPatient: 1.46, zonesPerDoctor: 1364.0 },
    { edrpou: "33578224", hospital: COHORT["33578224"].name, cluster: "Калуський", patients: 3890, scanZones: 5410, doctors: 4, zonesPerPatient: 1.39, zonesPerDoctor: 1352.5 },
    { edrpou: "01993575", hospital: COHORT["01993575"].name, cluster: "Надвірнянський", patients: 3120, scanZones: 4180, doctors: 3, zonesPerPatient: 1.34, zonesPerDoctor: 1393.3 },
    { edrpou: "01993457", hospital: COHORT["01993457"].name, cluster: "Калуський", patients: 2640, scanZones: 3290, doctors: 3, zonesPerPatient: 1.25, zonesPerDoctor: 1096.7 },
    { edrpou: "01993546", hospital: COHORT["01993546"].name, cluster: "Косівський", patients: 1980, scanZones: 2490, doctors: 2, zonesPerPatient: 1.26, zonesPerDoctor: 1245.0 },
    { edrpou: "01993428", hospital: COHORT["01993428"].name, cluster: "Коломийський", patients: 1750, scanZones: 2210, doctors: 2, zonesPerPatient: 1.26, zonesPerDoctor: 1105.0 },
  ];

  const priorities: ActionPriorityItem[] = [
    {
      level: "high",
      title: `Аудит кодування та потоку за пакетом «${under[0]?.package.slice(0, 56) || "Хірургія"}»`,
      detail: `Відставання від медіани ТОП-5 становить ${fmtPct(Math.abs(under[0]?.gapPct || 18))}. Потенціал вирівнювання лише за цим пакетом: +${fmtMln(under[0]?.reserveUah || 0)}.`,
      targetSection: "packages",
    },
    {
      level: "high",
      title: "Повернення маршруту пацієнтів із ПМД громади (перетік у Калуську ЦРЛ — 14,0%)",
      detail: "Зовнішні заклади погасили 15 430 направлень куща. Головний напрям відтоку: «Амбулаторна спеціалізована допомога та КТ-діагностика».",
      targetSection: "migration",
    },
    {
      level: "medium",
      title: `Оцінка запуску пакета «${missing[0]?.package.slice(0, 56) || "Амбулаторна реабілітація"}»`,
      detail: `Пакет уже працює у ${missing[0]?.peersCount || 3} із 5 кластерних сусідів із медіанною виплатою ${fmtMln(missing[0]?.medianUah || 0)}.`,
      targetSection: "packages",
    },
  ];

  const bullets = [
    `Фінансова позиція (ДЕМО): КНП «Долинська БЛ» посідає #${dolynaRank} місце серед 6 кластерних лікарень когорти — фактично отримано ${fmtMln(dolynaPaid)}, вибірка договору ${fmtPct(dolynaExecPct)} при медіані ТОП-5 ${fmtPct(peerExecMedian)}.`,
    `Якість ведення ЕСОЗ (ДЕМО): ретроспективні зняття НСЗУ становлять ${dolRow.deductionsUah.toLocaleString("uk-UA")} грн (${fmtPct(dolRow.deductionPct, 2)} обороту проти медіани конкурентів ${fmtPct(peerDeductionMedian, 2)}).`,
    "Маршрут пацієнта громади (ДЕМО): у Долинській БЛ залишається 64,0% погашених е-направлень куща (27 420 із 42 850), тоді як Калуська ЦРЛ перехоплює 14,0% (5 980 направлень).",
    `Фінансовий резерв (ДЕМО): підтягування відстаючих пакетів до медіани ТОП-5 дає орієнтовний потенціал +${fmtMln(reserveTop5)}, а запуск амбулаторної реабілітації та гістероскопії відкриває нові ніші.`,
  ];

  return {
    isDemo: true,
    generatedAt: new Date().toISOString().replace("T", " ").slice(0, 16) + " UTC",
    latestPeriod,
    prevPeriod,
    expectedCalendarExecPct: 83.3,
    storageMode: "local",
    verification: {
      trustStatus: "ДЕМО_РЕЖИМ",
      anchorStatus: "EXTERNAL_ONLY",
      anchorMessage:
        "Увімкнено демонстраційний набір даних (тестовий зріз) для перегляду інструментів аналізу конкурентів. Для роботи з реальними даними натисніть «Оновити з data.gov.ua».",
      cohortFoundInPayments: 6,
      cohortExpected: 6,
      passports: [
        {
          datasetKey: "contracts",
          titleUk: "Укладені договори ПМГ (ДЕМО)",
          resourceId: "demo-contracts",
          resourceName: "Демонстраційна модель договорів ПМГ 2026",
          lastModified: "2026-10-31",
          sha256: "demo0000000000000000000000000000000000000000",
          scannedRows: 12450,
          matchedRows: 67,
        },
        {
          datasetKey: "payments",
          titleUk: "Фактичні оплати НСЗУ (ДЕМО)",
          resourceId: "demo-payments",
          resourceName: "Демонстраційна модель оплат ПМГ 2026 (січ–жовт)",
          lastModified: "2026-10-31",
          sha256: "demo1111111111111111111111111111111111111111",
          scannedRows: 84200,
          matchedRows: 670,
        },
      ],
    },
    delta: {
      hasPrevious: true,
      previousPeriod: prevPeriod,
      rankShift: 0,
      paidDeltaUah: Math.round(paymentsByHospPeriod[BASELINE_EDRPOU][latestPeriod] - paymentsByHospPeriod[BASELINE_EDRPOU][prevPeriod]),
      execDeltaPp: 1.4,
      retentionDeltaPp: 0.6,
    },
    bullets,
    priorities,
    kpi1: {
      status: dolynaExecPct - peerExecMedian < -4 ? "УВАГА" : "НОРМА",
      rank: dolynaRank,
      cohortSize: 6,
      paidUah: Math.round(dolynaPaid),
      contractUah: Math.round(dolynaContract),
      execPct: dolynaExecPct,
      peerExecMedianPct: peerExecMedian,
      momPct: dolynaMomPct,
      peerMomMedianPct: peerMomValues.length ? Math.round(medianNumber(peerMomValues) * 10) / 10 : null,
      leaderPaidUah: ranking[0].paidUah,
      ranking,
    },
    kpi2: {
      status: dolRow.deductionPct > peerDeductionMedian + 0.5 ? "УВАГА" : "НОРМА",
      grossPaidUah: Math.round(dolynaPaid + Math.abs(dolRow.deductionsUah)),
      deductionsUah: dolRow.deductionsUah,
      deductionPct: dolRow.deductionPct,
      peerMedianDeductionPct: peerDeductionMedian,
    },
    kpi3: {
      available: true,
      status: "УВАГА",
      total: totalRefs,
      retained: retainedRefs,
      retentionPct: 64.0,
      pmdExternalCapturePct: 58.2,
      internalSelfRetentionPct: 79.4,
      kalushCount: kalushRefs,
      kalushPct: 14.0,
      otherLeakPct: 22.0,
      topDestinations,
      topServices: [
        { service: "Консультація спеціаліста (кардіологія, неврологія, ортопедія)", count: 6420, shareOfLeakPct: 41.6 },
        { service: "Візуалізація та КТ-діагностика", count: 3890, shareOfLeakPct: 25.2 },
        { service: "Лабораторна та ендоскопічна діагностика", count: 2940, shareOfLeakPct: 19.1 },
        { service: "Планові хірургічні втручання", count: 2180, shareOfLeakPct: 14.1 },
      ],
      cohortInterceptions: {
        "33578224": kalushRefs,
        "25596594": 920,
        "01993575": 480,
        "01993546": 210,
        "01993428": 140,
      },
    },
    kpi4: {
      available: true,
      status: "УВАГА",
      sourceFilename: "demo_powerbi_ct_2026.xlsx",
      updatedAtUtc: new Date().toISOString().replace("T", " ").slice(0, 16) + " UTC",
      dolyna: ctRows.find((r) => r.edrpou === BASELINE_EDRPOU) || null,
      peerMedianZones: 4180,
      rows: ctRows,
    },
    kpi5: {
      status: "УВАГА",
      top3Pct,
      activePackagesCount: allDolynaPackages.length,
      laggingPackagesCount: allDolynaPackages.filter((p) => p.execPct < 72).length,
      allDolynaPackages,
    },
    kpi6: {
      status: "УВАГА",
      reserveUah: reserveTop5,
      missing,
      under,
    },
    cohortInsights,
  };
}
