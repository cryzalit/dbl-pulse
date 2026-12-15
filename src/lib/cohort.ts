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

export const ALIASES: Record<string, string[]> = {
  edrpou: ["єдрпоу надавача", "код єдрпоу надавача", "код єдрпоу закладу", "єдрпоу", "edrpou"],
  package: ["номер та назва групи послуг", "група послуг", "пакет послуг", "назва групи послуг", "назва пакету", "service_package"],
  paid: ["фактична сума оплати, грн", "сума оплати, грн", "фактична сума оплати", "сума оплати", "оплачено, грн", "до сплати", "paid_amount"],
  contract: ["запланована вартість медичних послуг, грн", "сума договору, грн", "загальна сума договору, грн", "сума договору", "contract_amount"],
  period: ["звітний період", "період оплати", "період", "рік та місяць", "місяць", "дата оплати", "period"],
  sender: ["єдрпоу закладу, що створив направлення", "єдрпоу замовника", "код єдрпоу автора", "єдрпоу автора", "requester_edrpou"],
  executor: ["єдрпоу закладу, що погасив направлення", "єдрпоу виконавця", "код єдрпоу виконавця", "executor_edrpou"],
  execName: ["назва закладу, що погасив направлення", "назва виконавця", "надавач-виконавець", "виконавець", "executor_name"],
  refCnt: ["кількість погашених направлень", "кількість виконаних направлень", "кількість направлень", "кількість"],
  svc: ["група послуг", "категорія послуги", "клас послуги", "назва послуги", "послуга", "service_category"],
};

export function pickColumnIndex(headers: string[], key: keyof typeof ALIASES): number {
  const norm = headers.map((h) => h.trim().toLowerCase().replace(/^"|"$/g, ""));
  for (const cand of ALIASES[key]) {
    const exact = norm.indexOf(cand);
    if (exact !== -1) return exact;
  }
  for (const cand of ALIASES[key]) {
    const partial = norm.findIndex((h) => h.includes(cand));
    if (partial !== -1) return partial;
  }
  return -1;
}
