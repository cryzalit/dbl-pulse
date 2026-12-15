export const BASELINE_EDRPOU = "01993457";

export interface CohortFacility {
  edrpou: string;
  name: string;
  shortName: string;
  cluster: string;
  role: string;
  matchTokens: string[];
}

export const COHORT: Record<string, CohortFacility> = {
  "01993457": {
    edrpou: "01993457",
    name: "КНП «Долинська БЛ»",
    shortName: "Долинська БЛ",
    cluster: "Калуський",
    role: "Наш заклад (кластерна)",
    matchTokens: ["долинська багатопрофільна", "долинська бл", "долинська црл"],
  },
  "33578224": {
    edrpou: "33578224",
    name: "КНП «Калуська ЦРЛ»",
    shortName: "Калуська ЦРЛ",
    cluster: "Калуський",
    role: "Прямий сусід по кластеру",
    matchTokens: ["калуської міської ради", "калуська црл", "центральна районна лікарня калуської"],
  },
  "25596594": {
    edrpou: "25596594",
    name: "КНП «Коломийська ЦРЛ»",
    shortName: "Коломийська ЦРЛ",
    cluster: "Коломийський",
    role: "Лідер регіональних пакетів",
    matchTokens: ["коломийська центральна", "коломийська црл"],
  },
  "01993575": {
    edrpou: "01993575",
    name: "КНП «Надвірнянська ЦРЛ»",
    shortName: "Надвірнянська ЦРЛ",
    cluster: "Надвірнянський",
    role: "Бенчмарк співмірного масштабу",
    matchTokens: ["надвірнянська центральна", "надвірнянська црл"],
  },
  "01993546": {
    edrpou: "01993546",
    name: "КНП «Косівська ЦРЛ»",
    shortName: "Косівська ЦРЛ",
    cluster: "Косівський",
    role: "Автономний кластерний хаб",
    matchTokens: ["косівська центральна", "косівська црл"],
  },
  "01993428": {
    edrpou: "01993428",
    name: "КНП «Городенківська БЛІЛ»",
    shortName: "Городенківська БЛІЛ",
    cluster: "Коломийський",
    role: "Друга кластерна лікарня округу",
    matchTokens: ["городенківська багатопрофільна", "городенківська бліл", "городенківська црл"],
  },
};

export const FACILITY_EXCLUDE_TOKENS = [
  "первинної",
  "цпмд",
  "пмсд",
  "стоматолог",
  "екстреної",
  "фтизіо",
  "психіатр",
  "обласна",
  "обласний",
];

export function getLocalPmdSet(): Set<string> {
  const raw = process.env.LOCAL_PMD_EDRPOUS || "42326482;01993457";
  return new Set(
    raw
      .replace(/,/g, ";")
      .split(";")
      .map((s) => normalizeEdrpou(s))
      .filter(Boolean)
  );
}

export function normalizeEdrpou(val: unknown): string {
  const clean = String(val ?? "")
    .trim()
    .replace(/\.0$/, "");
  if (/^\d{5,8}$/.test(clean)) {
    return clean.padStart(8, "0");
  }
  return clean;
}

export function parseUah(val: unknown): number {
  if (typeof val === "number") return Number.isFinite(val) ? val : 0;
  const cleaned = String(val ?? "0")
    .replace(/\u00a0/g, "")
    .replace(/\s+/g, "")
    .replace(/,/g, ".")
    .replace(/[^0-9.\-]/g, "");
  const num = Number.parseFloat(cleaned);
  return Number.isFinite(num) ? num : 0;
}

export const CKAN_API_URL = "https://data.gov.ua/api/3/action/package_show";

export const DATASETS = {
  contracts: "6da6e500-e3c0-4a6a-9cb1-764582b531ee",
  payments: "25a46db9-2f15-4302-9b59-9bd761c80f46",
  referrals: "005286ef-ec37-4ed4-b262-9a7597f146e0",
} as const;

export const ALIASES = {
  entityId: ["legal_entity_id"],
  entityName: ["legal_entity_name", "назва надавача", "назва закладу"],
  edrpou: [
    "legal_entity_edrpou",
    "єдрпоу надавача",
    "код єдрпоу надавача",
    "код єдрпоу закладу",
    "єдрпоу",
    "edrpou",
  ],
  packageId: ["package_id", "номер пакету", "код пакету"],
  packageName: ["package_name", "назва пакету", "назва групи послуг"],
  package: [
    "номер та назва групи послуг",
    "група послуг",
    "пакет послуг",
    "назва групи послуг",
    "назва пакету",
    "service_package",
    "package_name",
  ],
  paid: [
    "pay_package",
    "фактична сума оплати, грн",
    "сума оплати, грн",
    "фактична сума оплати",
    "сума оплати",
    "оплачено, грн",
    "до сплати",
    "paid_amount",
  ],
  contract: [
    "package_contract_price",
    "запланована вартість медичних послуг, грн",
    "сума договору, грн",
    "загальна сума договору, грн",
    "сума договору",
    "contract_amount",
  ],
  contractEnd: ["contract_end_date", "дата закінчення договору"],
  periodYear: ["period_year", "рік звіту", "рік"],
  periodMonth: ["period_month", "місяць звіту"],
  period: [
    "звітний період",
    "період оплати",
    "рік та місяць",
    "period_created_at",
    "дата оплати",
    "pay_date",
  ],
  sender: [
    "requester_legal_entity_id",
    "requester_edrpou",
    "єдрпоу закладу, що створив направлення",
    "єдрпоу замовника",
    "код єдрпоу автора",
    "єдрпоу автора",
  ],
  executor: [
    "used_by_legal_entity_identifier_value",
    "used_by_legal_entity_id",
    "executor_edrpou",
    "єдрпоу закладу, що погасив направлення",
    "єдрпоу виконавця",
    "код єдрпоу виконавця",
  ],
  execName: [
    "used_by_legal_entity_name",
    "назва закладу, що погасив направлення",
    "назва виконавця",
    "надавач-виконавець",
    "executor_name",
  ],
  refCnt: [
    "count_is_completed",
    "кількість погашених направлень",
    "кількість виконаних направлень",
  ],
  refCreatedCnt: ["count_created_requests_all", "кількість створених направлень"],
  svcCategory: ["service_request_category", "категорія послуги", "клас послуги"],
  svc: [
    "service_code_name",
    "service_request_category",
    "група послуг",
    "категорія послуги",
    "назва послуги",
    "service_category",
  ],
} as const;

const FORBIDDEN_COLUMN_NAMES: Partial<Record<keyof typeof ALIASES, string[]>> = {
  paid: ["pay_all"],
  contract: ["all_contract_price"],
  refCnt: ["count_created_requests_all", "count_is_recalled", "count_is_entered_in_error"],
};

export function pickColumnIndex(headers: string[], key: keyof typeof ALIASES): number {
  const norm = headers.map((h) => h.trim().toLowerCase().replace(/^"|"$/g, ""));
  const forbidden = new Set(FORBIDDEN_COLUMN_NAMES[key] || []);
  for (const cand of ALIASES[key]) {
    const exact = norm.indexOf(cand);
    if (exact !== -1 && !forbidden.has(norm[exact])) return exact;
  }
  for (const cand of ALIASES[key]) {
    const partial = norm.findIndex((h) => !forbidden.has(h) && h.includes(cand));
    if (partial !== -1) return partial;
  }
  return -1;
}

export function formatFacilityDisplayName(rawName: string, edrpou?: string): string {
  if (edrpou && COHORT[edrpou]) return COHORT[edrpou].name;
  const trimmed = String(rawName || "").trim();
  if (!trimmed) return edrpou || "Невідомий заклад";
  return trimmed
    .replace(/\s+/g, " ")
    .replace(/КОМУНАЛЬНЕ НЕКОМЕРЦІЙНЕ ПІДПРИЄМСТВО/gi, "КНП")
    .replace(/КОМУНАЛЬНЕ ПІДПРИЄМСТВО/gi, "КП")
    .replace(/ТОВАРИСТВО З ОБМЕЖЕНОЮ ВІДПОВІДАЛЬНІСТЮ/gi, "ТОВ")
    .replace(/ПРИВАТНЕ ПІДПРИЄМСТВО/gi, "ПП")
    .replace(/ІВАНО-ФРАНКІВСЬКОЇ ОБЛАСНОЇ РАДИ/gi, "ІФ ОР")
    .replace(/ІВАНО-ФРАНКІВСЬКОЇ ОБЛАСТІ/gi, "ІФ обл.")
    .replace(/"([^"]+)"/g, "«$1»")
    .trim();
}
