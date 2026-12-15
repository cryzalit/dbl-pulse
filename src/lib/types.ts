export type KpiStatus = "НОРМА" | "УВАГА" | "РИЗИК" | "НЕМАЄ_ДАНИХ";

export type TrustStatus = "ДАНИХ_ЗВІРЕНО" | "РЕЄСТР_НСЗУ" | "РОЗБІЖНІСТЬ_ЗВІРКИ" | "ДЕМО_РЕЖИМ";

export interface DatasetPassport {
  datasetKey: "contracts" | "payments" | "referrals";
  titleUk: string;
  resourceId: string;
  resourceName: string;
  lastModified: string;
  sha256: string;
  scannedRows: number;
  matchedRows: number;
}

export interface AnchorControl {
  expectedPaidTotalUah: number;
  tolerancePct: number;
  sourceFilename: string;
  detailRowsSummed: number;
  internalSheetCheck: "VERIFIED_EXACT_MATCH" | "FROM_TOTAL_ONLY" | "NO_TOTAL_ROW" | string;
  updatedAtUtc: string;
}

export interface CtHospitalRow {
  edrpou: string;
  hospital: string;
  cluster: string;
  patients: number;
  scanZones: number;
  doctors: number;
  zonesPerPatient: number;
  zonesPerDoctor: number;
}

export interface HospitalPackageMetric {
  contractUah: number;
  paidUah: number;
  execPct: number;
}

export interface PackageCompetitorRow {
  package: string;
  byHospital: Record<string, HospitalPackageMetric>;
  peerMedianPaidUah: number;
  leaderEdrpou: string;
  leaderShortName: string;
  leaderPaidUah: number;
  dolynaPaidUah: number;
  dolynaContractUah: number;
  dolynaRank: number | null;
  activePeersCount: number;
}

export interface CompetitorScoreRow {
  edrpou: string;
  shortName: string;
  hospital: string;
  cluster: string;
  compositeScore: number;
  marketSharePct: number;
  avgPaidPerPackageUah: number;
  top3ConcentrationPct: number;
  pillars: {
    scale: number;
    execution: number;
    momentum: number;
    esozQuality: number;
    breadth: number;
    efficiency: number;
  };
}

export interface HospitalRankingRow {
  rank: number;
  edrpou: string;
  hospital: string;
  shortName: string;
  cluster: string;
  role: string;
  packagesCount: number;
  contractUah: number;
  paidUah: number;
  execPct: number;
  momPct: number | null;
  deductionsUah: number;
  deductionPct: number;
  deltaVsDolynaUah: number;
  marketSharePct?: number;
}

export interface DolynaPackageRow {
  package: string;
  contractUah: number;
  paidUah: number;
  execPct: number;
  shareInBudgetPct: number;
  peerMedianPaidUah: number;
  kalushPaidUah: number;
}

export interface MissingPackageRow {
  package: string;
  peersCount: number;
  activePeerNames: string[];
  medianUah: number;
  kalushUah: number;
  nadvirnaUah: number;
}

export interface UnderperformingPackageRow {
  package: string;
  dolynaUah: number;
  medianUah: number;
  kalushUah: number;
  nadvirnaUah: number;
  gapPct: number;
  reserveUah: number;
}

export interface LeakDestinationRow {
  edrpou: string;
  facility: string;
  count: number;
  sharePct: number;
  isClusterCompetitor: boolean;
}

export interface ActionPriorityItem {
  level: "high" | "medium" | "info";
  title: string;
  detail: string;
  targetSection: "ranking" | "migration" | "packages" | "ct" | "audit";
}

export interface ExecutivePulseReport {
  isDemo?: boolean;
  generatedAt: string;
  latestPeriod: string;
  prevPeriod: string | null;
  expectedCalendarExecPct: number | null;
  storageMode: "gcs" | "local";
  verification: {
    trustStatus: TrustStatus;
    anchorStatus: "PASS" | "WARN" | "EXTERNAL_ONLY";
    anchorMessage: string;
    anchorSource?: string;
    anchorExpectedUah?: number;
    anchorDiffUah?: number;
    cohortFoundInPayments: number;
    cohortExpected: number;
    passports: DatasetPassport[];
  };
  delta: {
    hasPrevious: boolean;
    previousPeriod?: string;
    rankShift?: number;
    paidDeltaUah?: number;
    execDeltaPp?: number;
    retentionDeltaPp?: number | null;
  };
  bullets: string[];
  priorities: ActionPriorityItem[];
  kpi1: {
    status: KpiStatus;
    rank: number;
    cohortSize: number;
    paidUah: number;
    contractUah: number;
    execPct: number;
    peerExecMedianPct: number;
    momPct: number | null;
    peerMomMedianPct: number | null;
    leaderPaidUah: number;
    ranking: HospitalRankingRow[];
  };
  kpi2: {
    status: KpiStatus;
    grossPaidUah: number;
    deductionsUah: number;
    deductionPct: number;
    peerMedianDeductionPct: number;
  };
  kpi3: {
    available: boolean;
    status: KpiStatus;
    total: number;
    retained: number;
    retentionPct: number;
    pmdExternalCapturePct: number | null;
    internalSelfRetentionPct: number | null;
    kalushCount: number;
    kalushPct: number;
    otherLeakPct: number;
    topDestinations: LeakDestinationRow[];
    topServices: Array<{ service: string; count: number; shareOfLeakPct: number }>;
    cohortInterceptions?: Record<string, number>;
  };
  kpi4: {
    available: boolean;
    status: KpiStatus;
    sourceFilename?: string;
    updatedAtUtc?: string;
    dolyna: CtHospitalRow | null;
    peerMedianZones: number;
    rows: CtHospitalRow[];
  };
  kpi5: {
    status: KpiStatus;
    top3Pct: number;
    activePackagesCount: number;
    laggingPackagesCount: number;
    allDolynaPackages: DolynaPackageRow[];
  };
  kpi6: {
    status: KpiStatus;
    reserveUah: number;
    missing: MissingPackageRow[];
    under: UnderperformingPackageRow[];
  };
  cohortInsights?: {
    periods: string[];
    monthlyByHosp: Record<string, Record<string, number>>;
    scores: CompetitorScoreRow[];
    packageMatrix: PackageCompetitorRow[];
    cohortTotalPaidUah: number;
    cohortTotalContractUah: number;
  };
}
