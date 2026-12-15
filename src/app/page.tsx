"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import * as XLSX from "xlsx";
import {
  Activity,
  AlertTriangle,
  ArrowUpDown,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Database,
  Eye,
  FileSpreadsheet,
  Grid,
  HelpCircle,
  Info,
  Layers,
  LayoutDashboard,
  LogOut,
  Printer,
  RefreshCw,
  Search,
  ShieldCheck,
  Swords,
  TrendingUp,
  Upload,
  Users,
} from "lucide-react";

import { CompetitorRadarAndTrend } from "@/components/CompetitorRadarAndTrend";
import { HeadToHeadComparator } from "@/components/HeadToHeadComparator";
import { PackageMatrixView } from "@/components/PackageMatrixView";
import { KpiStatusPill, TrustBadge } from "@/components/StatusPill";
import { BASELINE_EDRPOU, COHORT } from "@/lib/cohort";
import { fmtInt, fmtMln, fmtPct, fmtPeriodUk, fmtUahExact } from "@/lib/format";
import type { ExecutivePulseReport, HospitalRankingRow } from "@/lib/types";

type ViewMode = "overview" | "head_to_head" | "matrix";
type SectionKey = "ranking" | "migration" | "packages" | "ct" | "audit";
type PackageTab = "under" | "missing" | "all_dolyna";
type RankSortKey = "paidUah" | "contractUah" | "execPct" | "deductionsUah";

const SYNC_STEPS = [
  { key: "contracts", short: "1. Договори ПМГ", detail: "Завантаження реєстру укладених договорів з data.gov.ua..." },
  { key: "payments", short: "2. Оплати НСЗУ", detail: "Потокова перевірка фактичних виплат і перерахунків..." },
  { key: "referrals", short: "3. Е-направлення", detail: "Аналіз маршрутів пацієнтів Долинського куща..." },
  { key: "finalize", short: "4. Розрахунок KPI", detail: "Перевірка достовірності V1–V4 та формування висновків..." },
] as const;

export default function ExecutiveDashboardPage() {
  const router = useRouter();
  const [pulse, setPulse] = useState<ExecutivePulseReport | null>(null);
  const [pinEnabled, setPinEnabled] = useState(false);
  const [loadingInit, setLoadingInit] = useState(true);

  // Стан покрокової синхронізації та демо-режиму
  const [activeStepIdx, setActiveStepIdx] = useState<number | null>(null);
  const [loadingDemo, setLoadingDemo] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Режим роботи директора та обраний конкурент для 1-на-1 порівняння
  const [viewMode, setViewMode] = useState<ViewMode>("overview");
  const [selectedCompetitor, setSelectedCompetitor] = useState<string>("33578224");

  // Панель імпорту файлів звірки та КТ
  const [showUploads, setShowUploads] = useState(false);
  const [uploadingKind, setUploadingKind] = useState<string | null>(null);
  const [uploadMsg, setUploadMsg] = useState<string | null>(null);

  // Ергономіка розгортання детальних розділів
  const [openSections, setOpenSections] = useState<Record<SectionKey, boolean>>({
    ranking: true,
    migration: false,
    packages: false,
    ct: false,
    audit: false,
  });

  // Фільтри та сортування в таблицях
  const [pkgTab, setPkgTab] = useState<PackageTab>("under");
  const [pkgSearch, setPkgSearch] = useState("");
  const [rankSort, setRankSort] = useState<{ key: RankSortKey; asc: boolean }>({
    key: "paidUah",
    asc: false,
  });
  const [showMethodHints, setShowMethodHints] = useState(false);

  useEffect(() => {
    async function loadCached() {
      try {
        const r = await fetch("/api/pulse", { cache: "no-store" });
        const d = await r.json();
        if (d.pulse) setPulse(d.pulse);
        if (d.pinEnabled) setPinEnabled(true);
      } finally {
        setLoadingInit(false);
      }
    }
    loadCached();
  }, []);

  function toggleSection(sec: SectionKey, forceOpen?: boolean) {
    setOpenSections((prev) => ({
      ...prev,
      [sec]: forceOpen !== undefined ? forceOpen : !prev[sec],
    }));
  }

  function jumpToSection(sec: SectionKey, subPkgTab?: PackageTab) {
    setViewMode("overview");
    if (subPkgTab) setPkgTab(subPkgTab);
    setOpenSections((prev) => ({ ...prev, [sec]: true }));
    setTimeout(() => {
      document.getElementById(`sec-${sec}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 60);
  }

  function openCompetitorDuel(edrpou: string) {
    if (edrpou === BASELINE_EDRPOU) return;
    setSelectedCompetitor(edrpou);
    setViewMode("head_to_head");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function loadDemoSnapshot() {
    setErrorMsg(null);
    setLoadingDemo(true);
    try {
      const r = await fetch("/api/demo", { method: "POST" });
      const d = await r.json();
      if (!r.ok || !d.ok || !d.pulse) {
        throw new Error("Не вдалося сформувати демонстраційний зріз.");
      }
      setPulse(d.pulse);
    } catch (e: unknown) {
      setErrorMsg(e instanceof Error ? e.message : "Помилка завантаження демо-зрізу");
    } finally {
      setLoadingDemo(false);
    }
  }

  function setAllSections(open: boolean) {
    setOpenSections({
      ranking: open,
      migration: open,
      packages: open,
      ct: open,
      audit: open,
    });
  }

  async function runStepByStepSync() {
    setErrorMsg(null);
    try {
      for (let i = 0; i < SYNC_STEPS.length; i++) {
        setActiveStepIdx(i);
        const st = SYNC_STEPS[i];
        const r = await fetch("/api/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ step: st.key }),
        });
        const data = await r.json();
        if (!r.ok || !data.ok) {
          throw new Error(data.error || `Помилка на етапі «${st.short}»`);
        }
        if (st.key === "finalize" && data.pulse) {
          setPulse(data.pulse);
        }
      }
    } catch (e: unknown) {
      setErrorMsg(e instanceof Error ? e.message : "Не вдалося оновити дані з порталу data.gov.ua");
    } finally {
      setActiveStepIdx(null);
    }
  }

  async function handleFileUpload(kind: "accounting" | "powerbi_ct", file?: File) {
    if (!file) return;
    setUploadingKind(kind);
    setUploadMsg(null);
    setErrorMsg(null);
    try {
      const fd = new FormData();
      fd.append("kind", kind);
      fd.append("file", file);
      const r = await fetch("/api/upload", { method: "POST", body: fd });
      const d = await r.json();
      if (!r.ok || !d.ok) {
        setErrorMsg(d.error || "Не вдалося обробити файл Excel/CSV");
        return;
      }
      if (d.pulse) setPulse(d.pulse);
      setUploadMsg(d.message || `Файл «${file.name}» успішно імпортовано.`);
      if (kind === "powerbi_ct") toggleSection("ct", true);
    } finally {
      setUploadingKind(null);
    }
  }

  function exportExcelWorkbook() {
    if (!pulse) return;
    const wb = XLSX.utils.book_new();

    const rankRows = pulse.kpi1.ranking.map((r) => ({
      Місце: r.rank,
      ЄДРПОУ: r.edrpou,
      Заклад: r.hospital,
      Кластер: r.cluster,
      "Активних пакетів": r.packagesCount,
      "Договір ПМГ, грн": r.contractUah,
      "Фактично оплачено, грн": r.paidUah,
      "Вибірка договору, %": r.execPct,
      "Динаміка MoM, %": r.momPct ?? "",
      "Перерахунки НСЗУ, грн": r.deductionsUah,
      "Різниця до Долини, грн": r.deltaVsDolynaUah,
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rankRows), "1_Рейтинг_ТОП5");

    const ownRows = pulse.kpi5.allDolynaPackages.map((p) => ({
      "Пакет ПМГ": p.package,
      "Договір Долини, грн": p.contractUah,
      "Оплачено Долині, грн": p.paidUah,
      "Вибірка, %": p.execPct,
      "Частка в бюджеті, %": p.shareInBudgetPct,
      "Медіана ТОП-5, грн": p.peerMedianPaidUah,
      "Калуська ЦРЛ, грн": p.kalushPaidUah,
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(ownRows), "2_Пакети_Долини");

    const gapRows = [
      ...pulse.kpi6.under.map((u) => ({
        Категорія: `Відставання (${u.gapPct}% до медіани)`,
        "Пакет ПМГ": u.package,
        "Долинська БЛ, грн": u.dolynaUah,
        "Медіана ТОП-5, грн": u.medianUah,
        "Калуська ЦРЛ, грн": u.kalushUah,
        "Надвірнянська ЦРЛ, грн": u.nadvirnaUah,
        "Резерв до медіани, грн": u.reserveUah,
      })),
      ...pulse.kpi6.missing.map((m) => ({
        Категорія: `Відсутній пакет (є у ${m.peersCount} конк.)`,
        "Пакет ПМГ": m.package,
        "Долинська БЛ, грн": 0,
        "Медіана ТОП-5, грн": m.medianUah,
        "Калуська ЦРЛ, грн": m.kalushUah,
        "Надвірнянська ЦРЛ, грн": m.nadvirnaUah,
        "Резерв до медіани, грн": m.medianUah,
      })),
    ];
    if (gapRows.length) {
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(gapRows), "3_Точки_росту");
    }

    if (pulse.kpi3.available) {
      const leakRows = pulse.kpi3.topDestinations.map((d) => ({
        ЄДРПОУ: d.edrpou,
        "Заклад-виконавець": d.facility,
        "Погашено направлень": d.count,
        "Частка потоку куща, %": d.sharePct,
      }));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(leakRows), "4_Маршрути_пацієнтів");
    }

    if (pulse.cohortInsights?.packageMatrix?.length) {
      const matrixRows = pulse.cohortInsights.packageMatrix.map((row) => {
        const out: Record<string, string | number> = {
          "Пакет ПМГ": row.package,
          "Місце ДБЛ": row.dolynaRank ?? "—",
          "Лідер когорти": row.leaderShortName,
        };
        for (const [code, meta] of Object.entries(COHORT)) {
          out[`${meta.shortName} (оплата, грн)`] = row.byHospital[code]?.paidUah || 0;
        }
        return out;
      });
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(matrixRows), "5_Матриця_пакетів_6ЗОЗ");
    }

    if (pulse.cohortInsights?.periods?.length) {
      const trendRows = pulse.cohortInsights.periods.map((per) => {
        const row: Record<string, string | number> = { Період: per };
        for (const [code, meta] of Object.entries(COHORT)) {
          row[meta.shortName] = pulse.cohortInsights?.monthlyByHosp[code]?.[per] || 0;
        }
        return row;
      });
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(trendRows), "6_Місячна_динаміка");
    }

    XLSX.writeFile(wb, `DBL_Pulse_Аналітика_${pulse.latestPeriod || "зріз"}.xlsx`);
  }

  function handlePrint() {
    setAllSections(true);
    setTimeout(() => window.print(), 120);
  }

  async function handleLogout() {
    await fetch("/api/auth", { method: "DELETE" });
    router.push("/login");
    router.refresh();
  }

  const sortedRanking = useMemo<HospitalRankingRow[]>(() => {
    if (!pulse) return [];
    const arr = [...pulse.kpi1.ranking];
    arr.sort((a, b) => {
      const va = a[rankSort.key];
      const vb = b[rankSort.key];
      return rankSort.asc ? va - vb : vb - va;
    });
    return arr;
  }, [pulse, rankSort]);

  function toggleRankSort(key: RankSortKey) {
    setRankSort((prev) =>
      prev.key === key ? { key, asc: !prev.asc } : { key, asc: false }
    );
  }

  const searchNorm = pkgSearch.trim().toLowerCase();
  const filteredUnder = useMemo(
    () =>
      (pulse?.kpi6.under || []).filter((x) =>
        !searchNorm ? true : x.package.toLowerCase().includes(searchNorm)
      ),
    [pulse, searchNorm]
  );
  const filteredMissing = useMemo(
    () =>
      (pulse?.kpi6.missing || []).filter((x) =>
        !searchNorm ? true : x.package.toLowerCase().includes(searchNorm)
      ),
    [pulse, searchNorm]
  );
  const filteredOwnPkgs = useMemo(
    () =>
      (pulse?.kpi5.allDolynaPackages || []).filter((x) =>
        !searchNorm ? true : x.package.toLowerCase().includes(searchNorm)
      ),
    [pulse, searchNorm]
  );

  const isSyncing = activeStepIdx !== null;
  const allExpanded = Object.values(openSections).every(Boolean);

  return (
    <div className="min-h-screen pb-14">
      {/* ВЕРХНЯ НАВІГАЦІЙНА ПАНЕЛЬ */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30 shadow-sm/50 no-print">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3.5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-brand-900 flex items-center justify-center shrink-0 shadow-sm">
              <Activity className="w-5 h-5 text-sky-300" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-base sm:text-lg font-extrabold text-brand-900 tracking-tight">
                  ДБЛ Пульс
                </span>
                <span className="text-xs font-medium text-slate-400">|</span>
                <span className="text-sm font-semibold text-slate-700">
                  КНП «Долинська багатопрофільна лікарня»
                </span>
              </div>
              <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2.5 gap-y-1 mt-0.5">
                <span>Порівняння з ТОП-5 кластерними лікарнями ІФ області</span>
                {pulse && (
                  <>
                    <span>•</span>
                    <span>
                      Період НСЗУ: <strong className="text-slate-800">{fmtPeriodUk(pulse.latestPeriod)}</strong>
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <TrustBadge status={pulse?.verification.trustStatus} />

            <button
              type="button"
              onClick={() => setShowUploads((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold transition ${
                showUploads
                  ? "bg-brand-50 border-brand-600 text-brand-800"
                  : "bg-white border-slate-300 hover:bg-slate-50 text-slate-700"
              }`}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Звірка / КТ</span>
            </button>

            <button
              type="button"
              onClick={runStepByStepSync}
              disabled={isSyncing}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-800 hover:bg-brand-700 disabled:opacity-60 text-xs font-semibold text-white shadow-sm transition"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? "animate-spin" : ""}`} />
              <span>{isSyncing ? "Синхронізація..." : "Оновити з data.gov.ua"}</span>
            </button>

            {pulse && (
              <>
                <button
                  type="button"
                  onClick={exportExcelWorkbook}
                  title="Завантажити всі таблиці у форматі Excel (.xlsx)"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-xs font-semibold text-white shadow-sm transition"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Excel</span>
                </button>
                <button
                  type="button"
                  onClick={handlePrint}
                  title="Роздрукувати або зберегти повну довідку в PDF"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white shadow-sm transition"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Друк / PDF</span>
                </button>
              </>
            )}

            {pinEnabled && (
              <button
                type="button"
                onClick={handleLogout}
                title="Вийти з панелі"
                className="p-2 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-500 transition"
              >
                <LogOut className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* ШАПКА ДЛЯ ДРУКУ НА А4 (видима лише на папері / PDF) */}
      <div className="hidden print-only max-w-6xl mx-auto pt-2 pb-4 border-b-2 border-slate-900 mb-4">
        <div className="text-xs font-bold uppercase tracking-wider text-slate-600">
          КНП «Долинська багатопрофільна лікарня» Долинської міської ради (ЄДРПОУ 01993457)
        </div>
        <h1 className="text-xl font-extrabold text-slate-900 mt-0.5">
          Аналітична довідка: моніторинг показників ПМГ на фоні ТОП-5 кластерних лікарень ІФ області
        </h1>
        <div className="text-xs text-slate-700 mt-1">
          Звітний період оплат НСЗУ: <b>{fmtPeriodUk(pulse?.latestPeriod)}</b> | Сформовано:{" "}
          <b>{pulse?.generatedAt}</b> | Верифікація: <b>{pulse?.verification.anchorMessage}</b>
        </div>
      </div>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 pt-6">
        {/* ВІЗУАЛЬНИЙ ПРОГРЕС СИНХРОНІЗАЦІЇ (4 кроки) */}
        {isSyncing && (
          <div className="mb-6 bg-white rounded-2xl border border-brand-200 shadow-sm p-5 no-print">
            <div className="flex items-center gap-2.5 text-sm font-bold text-brand-900 mb-3">
              <RefreshCw className="w-4 h-4 animate-spin text-brand-600" />
              <span>{SYNC_STEPS[activeStepIdx].detail}</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {SYNC_STEPS.map((st, idx) => {
                const done = idx < activeStepIdx;
                const current = idx === activeStepIdx;
                return (
                  <div
                    key={st.key}
                    className={`px-3 py-2.5 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                      done
                        ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                        : current
                        ? "bg-brand-50 border-brand-600 text-brand-900"
                        : "bg-slate-50 border-slate-200 text-slate-400"
                    }`}
                  >
                    {done ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : current ? (
                      <RefreshCw className="w-4 h-4 animate-spin text-brand-600 shrink-0" />
                    ) : (
                      <span className="w-4 h-4 rounded-full border border-slate-300 shrink-0" />
                    )}
                    <span>{st.short}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ПОВІДОМЛЕННЯ ПРО ПОМИЛКУ */}
        {errorMsg && (
          <div className="mb-6 p-4 rounded-2xl bg-rose-50 border border-rose-200 text-sm text-rose-900 flex items-start gap-3 no-print">
            <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold">Зверніть увагу</div>
              <div className="mt-0.5">{errorMsg}</div>
            </div>
          </div>
        )}

        {/* ПАНЕЛЬ ЗАВАНТАЖЕННЯ EXCEL ДЛЯ ЗВІРКИ З БУХГАЛТЕРІЄЮ ТА ІМПОРТУ КТ */}
        {showUploads && (
          <section className="mb-6 bg-white rounded-2xl border border-slate-200 shadow-sm p-5 sm:p-6 no-print">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Додаткова звірка з бухгалтерією та імпорт візуалізації КТ
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Основні фінанси й е-направлення завантажуються з data.gov.ua автоматично. Тут можна додати внутрішній акт для перехресної перевірки або вивантаження КТ із Power BI.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowUploads(false)}
                className="text-xs font-semibold text-slate-500 hover:text-slate-800"
              >
                Закрити
              </button>
            </div>

            <div className="grid md:grid-cols-2 gap-4">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-sm font-bold text-slate-800">
                    1. Бухгалтерський звіт оплат НСЗУ (01993457)
                  </span>
                  {pulse?.verification.anchorSource && (
                    <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                      Активний: {pulse.verification.anchorSource}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-600 leading-relaxed mb-3">
                  Завантажте внутрішній файл <code>.xlsx</code> або <code>.csv</code> із сумами за пакетами. Система сама відсіче рядок «Всього» від подвійного рахунку і звірить суму з реєстром НСЗУ.
                </p>
                <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-brand-800 hover:bg-brand-700 text-white text-xs font-semibold cursor-pointer transition">
                  <Upload className="w-3.5 h-3.5" />
                  <span>
                    {uploadingKind === "accounting" ? "Обробка файлу..." : "Обрати файл бухгалтерії (.xlsx / .csv)"}
                  </span>
                  <input
                    type="file"
                    accept=".xlsx,.xlsm,.csv"
                    className="hidden"
                    disabled={Boolean(uploadingKind)}
                    onChange={(e) => handleFileUpload("accounting", e.target.files?.[0])}
                  />
                </label>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-sm font-bold text-slate-800">
                    2. Експорт дашборду КТ / візуалізації НСЗУ
                  </span>
                  {pulse?.kpi4.sourceFilename && (
                    <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                      Активний: {pulse.kpi4.sourceFilename}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-600 leading-relaxed mb-3">
                  На дашборді візуалізації НСЗУ натисніть <i>«Експорт даних → Зведений макет (.xlsx)»</i>. Парсер сам знайде всі 6 кластерних лікарень області та відсіче ЦПМД.
                </p>
                <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold cursor-pointer transition">
                  <Upload className="w-3.5 h-3.5" />
                  <span>
                    {uploadingKind === "powerbi_ct" ? "Обробка файлу..." : "Обрати експорт Power BI (.xlsx / .csv)"}
                  </span>
                  <input
                    type="file"
                    accept=".xlsx,.xlsm,.csv"
                    className="hidden"
                    disabled={Boolean(uploadingKind)}
                    onChange={(e) => handleFileUpload("powerbi_ct", e.target.files?.[0])}
                  />
                </label>
              </div>
            </div>

            {uploadMsg && (
              <div className="mt-3 px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{uploadMsg}</span>
              </div>
            )}
          </section>
        )}

        {/* ІНДИКАТОР ПЕРВИННОГО ЗАВАНТАЖЕННЯ КЕШУ */}
        {loadingInit && !pulse && !isSyncing && (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-10 text-center max-w-xl mx-auto my-8 no-print">
            <RefreshCw className="w-6 h-6 animate-spin text-brand-700 mx-auto mb-3" />
            <div className="text-sm font-semibold text-slate-700">
              Завантаження збереженого аналітичного зрізу...
            </div>
          </div>
        )}

        {/* ПОЧАТКОВИЙ ПОРОЖНІЙ ЕКРАН (ПЕРШИЙ ЗАПУСК) */}
        {!loadingInit && !pulse && !isSyncing && (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-8 sm:p-12 text-center max-w-2xl mx-auto my-8">
            <div className="w-14 h-14 rounded-2xl bg-brand-50 border border-brand-200 flex items-center justify-center mx-auto mb-4">
              <Database className="w-7 h-7 text-brand-700" />
            </div>
            <h2 className="text-xl font-extrabold text-slate-900 mb-2">
              Панель готова до першого завантаження даних НСЗУ
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed mb-6">
              Натисніть кнопку нижче — сервер автоматично підключиться до офіційного API порталу{" "}
              <strong className="text-slate-800">data.gov.ua</strong>, відфільтрує договори, фактичні оплати та маршрути е-направлень по{" "}
              <strong className="text-slate-800">КНП «Долинська БЛ»</strong> і{" "}
              <strong className="text-slate-800">ТОП-5 кластерних лікарнях ІФ області</strong> та сформує управлінський звіт.
            </p>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
              <button
                type="button"
                onClick={runStepByStepSync}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-brand-800 hover:bg-brand-700 text-white text-sm font-semibold shadow-sm transition"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Завантажити актуальні дані НСЗУ (1–2 хв)</span>
              </button>
              <button
                type="button"
                onClick={loadDemoSnapshot}
                disabled={loadingDemo}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-sm font-semibold transition"
              >
                <Eye className="w-4 h-4 text-violet-700" />
                <span>{loadingDemo ? "Підготовка демо..." : "Оглянути на тестовому зрізі (Демо)"}</span>
              </button>
            </div>
          </div>
        )}

        {/* ОСНОВНИЙ КОНТЕНТ ПАНЕЛІ КЕРІВНИКА */}
        {pulse && (
          <>
            {/* ПОПЕРЕДЖЕННЯ ПРО ДЕМО-РЕЖИМ (якщо активний тестовий зріз) */}
            {pulse.isDemo && (
              <div className="mb-5 px-4 py-3 rounded-2xl bg-violet-50 border border-violet-200 text-xs sm:text-sm text-violet-950 flex flex-wrap items-center justify-between gap-3 no-print">
                <div className="flex items-center gap-2.5">
                  <Eye className="w-4 h-4 text-violet-700 shrink-0" />
                  <span>
                    <strong>Демонстраційний зріз:</strong> показані тестові дані для оцінки функціоналу аналізу конкурентів.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={runStepByStepSync}
                  disabled={isSyncing}
                  className="px-3.5 py-1.5 rounded-xl bg-violet-800 hover:bg-violet-700 text-white text-xs font-bold transition"
                >
                  Завантажити реальні дані з data.gov.ua
                </button>
              </div>
            )}

            {/* ПЕРЕМИКАЧ РЕЖИМІВ АНАЛІЗУ ДЛЯ ДИРЕКТОРА */}
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3 no-print">
              <div className="inline-flex flex-wrap rounded-2xl bg-white border border-slate-200 p-1.5 gap-1 shadow-xs">
                <button
                  type="button"
                  onClick={() => setViewMode("overview")}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition ${
                    viewMode === "overview"
                      ? "bg-brand-900 text-white shadow-sm"
                      : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
                  }`}
                >
                  <LayoutDashboard className="w-3.5 h-3.5" />
                  <span>Огляд директора (KPI та тренди)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("head_to_head")}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition ${
                    viewMode === "head_to_head"
                      ? "bg-brand-900 text-white shadow-sm"
                      : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
                  }`}
                >
                  <Swords className="w-3.5 h-3.5" />
                  <span>Порівняння 1-на-1 з конкурентом</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("matrix")}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition ${
                    viewMode === "matrix"
                      ? "bg-brand-900 text-white shadow-sm"
                      : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
                  }`}
                >
                  <Grid className="w-3.5 h-3.5" />
                  <span>Матриця пакетів (6 лікарень)</span>
                </button>
              </div>
            </div>

            {viewMode === "head_to_head" && (
              <>
                <HeadToHeadComparator
                  pulse={pulse}
                  selectedCompetitor={selectedCompetitor}
                  onSelectCompetitor={setSelectedCompetitor}
                />
                <CompetitorRadarAndTrend
                  pulse={pulse}
                  selectedCompetitor={selectedCompetitor}
                  onSelectCompetitor={setSelectedCompetitor}
                />
              </>
            )}

            {viewMode === "matrix" && <PackageMatrixView pulse={pulse} />}

            {viewMode === "overview" && (
              <>
            {/* ПЛАШКА ЗРУШЕНЬ МІЖ ПЕРІОДАМИ (якщо є попередній зріз) */}
            {pulse.delta.hasPrevious && (
              <div className="mb-5 px-4 py-3 rounded-2xl bg-brand-50 border border-brand-200 text-sm text-brand-900 flex flex-wrap items-center gap-x-5 gap-y-1.5 print-avoid-break">
                <span className="font-bold inline-flex items-center gap-1.5">
                  <TrendingUp className="w-4 h-4 text-brand-700" />
                  Динаміка до попереднього періоду ({pulse.delta.previousPeriod}):
                </span>
                <span className="tabular-nums">
                  Місце в когорті:{" "}
                  <strong>
                    {(pulse.delta.rankShift || 0) > 0
                      ? `▲ +${pulse.delta.rankShift}`
                      : (pulse.delta.rankShift || 0) < 0
                      ? `▼ ${pulse.delta.rankShift}`
                      : "▬ без змін"}
                  </strong>
                </span>
                <span className="tabular-nums">
                  Приріст оплат: <strong>{fmtMln(pulse.delta.paidDeltaUah, true)}</strong>
                </span>
                <span className="tabular-nums">
                  Вибірка плану:{" "}
                  <strong>
                    {(pulse.delta.execDeltaPp || 0) > 0 ? "+" : ""}
                    {pulse.delta.execDeltaPp?.toLocaleString("uk-UA")} в.п.
                  </strong>
                </span>
              </div>
            )}

            {/* БЛОК 1. ГОЛОВНЕ ЗА 30 СЕКУНД (ВИСНОВКИ + ПРІОРИТЕТНІ ДІЇ) */}
            <section className="grid lg:grid-cols-12 gap-5 mb-7 print-avoid-break">
              {/* Ліва колонка: 4 лаконічні висновки */}
              <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 shadow-sm p-5 sm:p-6">
                <div className="flex items-center justify-between mb-3.5">
                  <h2 className="text-sm font-extrabold uppercase tracking-wider text-brand-800">
                    Ключові висновки по закладу (стисло по суті)
                  </h2>
                  <span className="text-xs text-slate-400 tabular-nums">
                    Оновлено: {pulse.generatedAt.slice(0, 10)}
                  </span>
                </div>
                <ol className="space-y-3">
                  {pulse.bullets.map((b, idx) => (
                    <li key={idx} className="flex items-start gap-3 text-[15px] leading-relaxed text-slate-800">
                      <span className="w-6 h-6 rounded-lg bg-brand-50 border border-brand-200 text-brand-800 text-xs font-extrabold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                        {idx + 1}
                      </span>
                      <span>{b}</span>
                    </li>
                  ))}
                </ol>
              </div>

              {/* Права колонка: На що звернути увагу керівнику */}
              <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 shadow-sm p-5 sm:p-6 flex flex-col justify-between">
                <div>
                  <h2 className="text-sm font-extrabold uppercase tracking-wider text-slate-700 mb-3.5">
                    На що звернути увагу в першу чергу
                  </h2>
                  <div className="space-y-2.5">
                    {pulse.priorities.map((item, idx) => {
                      const borderCls =
                        item.level === "high"
                          ? "border-l-amber-500 bg-amber-50/40 hover:bg-amber-50/80"
                          : item.level === "medium"
                          ? "border-l-brand-600 bg-slate-50 hover:bg-brand-50/50"
                          : "border-l-emerald-500 bg-slate-50 hover:bg-slate-100/80";
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => jumpToSection(item.targetSection)}
                          className={`w-full text-left p-3.5 rounded-xl border border-slate-200/80 border-l-4 transition group ${borderCls}`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="text-[13.5px] font-bold text-slate-900 leading-snug">
                              {item.title}
                            </div>
                            <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-brand-700 shrink-0 mt-0.5 no-print" />
                          </div>
                          <p className="text-xs text-slate-600 leading-relaxed mt-1">
                            {item.detail}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </section>

            {/* БЛОК 2. ШІСТЬ ІНДИКАТОРІВ РУХУ ЗАКЛАДУ (ЕРГОНОМІЧНІ КАРТКИ KPI) */}
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-base font-extrabold text-slate-900">
                Шість ключових показників руху на фоні ТОП-5 кластерних лікарень
              </h2>
              <button
                type="button"
                onClick={() => setShowMethodHints((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-700 hover:text-brand-900 no-print"
              >
                <HelpCircle className="w-4 h-4" />
                <span>{showMethodHints ? "Сховати пояснення методики" : "Як рахуються показники?"}</span>
              </button>
            </div>

            <section className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 mb-8">
              {/* KPI 1 */}
              <div
                onClick={() => jumpToSection("ranking")}
                className="bg-white rounded-2xl border border-slate-200 hover:border-brand-600/60 shadow-sm p-5 cursor-pointer transition group print-avoid-break"
              >
                <div className="flex items-start justify-between gap-2 mb-2">
                  <span className="text-[13px] font-bold text-slate-600">
                    1. Фактичні оплати та вибірка плану
                  </span>
                  <KpiStatusPill status={pulse.kpi1.status} />
                </div>
                <div className="text-2xl font-extrabold text-slate-900 tabular-nums tracking-tight">
                  {fmtMln(pulse.kpi1.paidUah)}
                </div>
                <div className="text-xs text-slate-500 tabular-nums mt-0.5">
                  Договір року: {fmtMln(pulse.kpi1.contractUah)} • Місце{" "}
                  <strong className="text-slate-800">
                    #{pulse.kpi1.rank} із {pulse.kpi1.cohortSize}
                  </strong>
                </div>
                <div className="mt-3.5">
                  <div className="flex justify-between text-xs font-semibold mb-1 tabular-nums">
                    <span className="text-brand-800">Вибірка Долини: {fmtPct(pulse.kpi1.execPct)}</span>
                    <span className="text-slate-500">Медіана ТОП-5: {fmtPct(pulse.kpi1.peerExecMedianPct)}</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full bg-brand-700 rounded-full"
                      style={{ width: `${Math.min(100, Math.max(4, pulse.kpi1.execPct))}%` }}
                    />
                  </div>
                </div>
                {showMethodHints && (
                  <p className="mt-3 pt-2.5 border-t border-slate-100 text-xs text-slate-500 leading-relaxed">
                    Показує реальні надходження коштів НСЗУ та темп виконання річного договору порівняно з медіаною 5 регіональних конкурентів.
                  </p>
                )}
              </div>

              {/* KPI 2 */}
              <div
                onClick={() => jumpToSection("ranking")}
                className="bg-white rounded-2xl border border-slate-200 hover:border-brand-600/60 shadow-sm p-5 cursor-pointer transition group print-avoid-break"
              >
                <div className="flex items-start justify-between gap-2 mb-2">
                  <span className="text-[13px] font-bold text-slate-600">
                    2. Якість ЕСОЗ (перерахунки НСЗУ)
                  </span>
                  <KpiStatusPill status={pulse.kpi2.status} />
                </div>
                <div className="text-2xl font-extrabold text-slate-900 tabular-nums tracking-tight">
                  {fmtUahExact(pulse.kpi2.deductionsUah)}
                </div>
                <div className="text-xs text-slate-500 tabular-nums mt-0.5">
                  Частка зняттів: <strong className="text-slate-800">{fmtPct(pulse.kpi2.deductionPct, 2)}</strong> •
                  Медіана ТОП-5: {fmtPct(pulse.kpi2.peerMedianDeductionPct, 2)}
                </div>
                <div className="mt-3.5 pt-2.5 border-t border-slate-100 text-xs text-slate-600 flex items-center justify-between">
                  <span>Валові нарахування до зняттів:</span>
                  <strong className="tabular-nums">{fmtMln(pulse.kpi2.grossPaidUah)}</strong>
                </div>
                {showMethodHints && (
                  <p className="mt-2.5 pt-2 border-t border-slate-100 text-xs text-slate-500 leading-relaxed">
                    Сума від’ємних рядків оплат НСЗУ (зняття за результатами автоматичного моніторингу ЕМЗ попередніх періодів).
                  </p>
                )}
              </div>

              {/* KPI 3 */}
              <div
                onClick={() => jumpToSection("migration")}
                className="bg-white rounded-2xl border border-slate-200 hover:border-brand-600/60 shadow-sm p-5 cursor-pointer transition group print-avoid-break"
              >
                <div className="flex items-start justify-between gap-2 mb-2">
                  <span className="text-[13px] font-bold text-slate-600">
                    3. Утримання пацієнтів куща
                  </span>
                  <KpiStatusPill status={pulse.kpi3.status} />
                </div>
                <div className="text-2xl font-extrabold text-slate-900 tabular-nums tracking-tight">
                  {pulse.kpi3.available ? fmtPct(pulse.kpi3.retentionPct) : "Немає зрізу"}
                </div>
                <div className="text-xs text-slate-500 tabular-nums mt-0.5">
                  {pulse.kpi3.available
                    ? `У Долині: ${fmtInt(pulse.kpi3.retained)} із ${fmtInt(pulse.kpi3.total)} направлень`
                    : "Очікує завантаження реєстру е-направлень"}
                </div>
                {pulse.kpi3.available && (
                  <div className="mt-3.5">
                    <div className="flex justify-between text-xs font-semibold mb-1 tabular-nums">
                      <span className="text-emerald-800">
                        {pulse.kpi3.pmdExternalCapturePct !== null
                          ? `Із ЦПМД у ДБЛ: ${fmtPct(pulse.kpi3.pmdExternalCapturePct)}`
                          : `Долина: ${fmtPct(pulse.kpi3.retentionPct)}`}
                      </span>
                      <span className="text-amber-800">
                        {pulse.kpi3.kalushPct >= 1
                          ? `У Калуш: ${fmtPct(pulse.kpi3.kalushPct)}`
                          : `Відтік: ${fmtPct(Math.max(0, 100 - pulse.kpi3.retentionPct))}`}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 overflow-hidden flex">
                      <div className="h-full bg-emerald-600" style={{ width: `${pulse.kpi3.retentionPct}%` }} />
                      <div className="h-full bg-amber-500" style={{ width: `${pulse.kpi3.kalushPct}%` }} />
                    </div>
                  </div>
                )}
                {showMethodHints && (
                  <p className="mt-3 pt-2.5 border-t border-slate-100 text-xs text-slate-500 leading-relaxed">
                    Частка погашених е-направлень місцевої первинки (ЦПМД 42326482 та внутрішніх направлень), виконаних у Долинській БЛ, а не в сусідніх ЗОЗ.
                  </p>
                )}
              </div>

              {/* KPI 4 */}
              <div
                onClick={() => jumpToSection("ct")}
                className="bg-white rounded-2xl border border-slate-200 hover:border-brand-600/60 shadow-sm p-5 cursor-pointer transition group print-avoid-break"
              >
                <div className="flex items-start justify-between gap-2 mb-2">
                  <span className="text-[13px] font-bold text-slate-600">
                    4. Продуктивність КТ / візуалізації
                  </span>
                  <KpiStatusPill status={pulse.kpi4.status} />
                </div>
                <div className="text-2xl font-extrabold text-slate-900 tabular-nums tracking-tight">
                  {pulse.kpi4.available && pulse.kpi4.dolyna
                    ? `${fmtInt(pulse.kpi4.dolyna.scanZones)} зон`
                    : "Додайте файл КТ"}
                </div>
                <div className="text-xs text-slate-500 tabular-nums mt-0.5">
                  {pulse.kpi4.available && pulse.kpi4.dolyna
                    ? `Пацієнтів: ${fmtInt(pulse.kpi4.dolyna.patients)} • Медіана ТОП-5: ${fmtInt(pulse.kpi4.peerMedianZones)} зон`
                    : "Імпортується кнопкою «Звірка / КТ» зверху"}
                </div>
                <div className="mt-3.5 pt-2.5 border-t border-slate-100 text-xs text-slate-600 flex items-center justify-between">
                  <span>Зон сканування на 1 пацієнта:</span>
                  <strong className="tabular-nums">
                    {pulse.kpi4.available && pulse.kpi4.dolyna
                      ? pulse.kpi4.dolyna.zonesPerPatient.toLocaleString("uk-UA")
                      : "—"}
                  </strong>
                </div>
                {showMethodHints && (
                  <p className="mt-2.5 pt-2 border-t border-slate-100 text-xs text-slate-500 leading-relaxed">
                    Показує обсяг КТ-візуалізації та повноту обліку анатомічних зон сканування в ЕСОЗ порівняно з Калушем і Городенкою.
                  </p>
                )}
              </div>

              {/* KPI 5 */}
              <div
                onClick={() => jumpToSection("packages", "all_dolyna")}
                className="bg-white rounded-2xl border border-slate-200 hover:border-brand-600/60 shadow-sm p-5 cursor-pointer transition group print-avoid-break"
              >
                <div className="flex items-start justify-between gap-2 mb-2">
                  <span className="text-[13px] font-bold text-slate-600">
                    5. Стійкість портфеля пакетів ПМГ
                  </span>
                  <KpiStatusPill status={pulse.kpi5.status} />
                </div>
                <div className="text-2xl font-extrabold text-slate-900 tabular-nums tracking-tight">
                  {pulse.kpi5.activePackagesCount} пакетів
                </div>
                <div className="text-xs text-slate-500 tabular-nums mt-0.5">
                  Частка ТОП-3 пакетів у бюджеті:{" "}
                  <strong className="text-slate-800">{fmtPct(pulse.kpi5.top3Pct)}</strong>
                </div>
                <div className="mt-3.5 pt-2.5 border-t border-slate-100 text-xs text-slate-600 flex items-center justify-between">
                  <span>Пакетів із відставанням графіка:</span>
                  <strong className="tabular-nums">{pulse.kpi5.laggingPackagesCount}</strong>
                </div>
                {showMethodHints && (
                  <p className="mt-2.5 pt-2 border-t border-slate-100 text-xs text-slate-500 leading-relaxed">
                    Оцінює залежність бюджету лікарні від 3 найбільших пакетів та виявляє договори з низьким відсотком вибірки.
                  </p>
                )}
              </div>

              {/* KPI 6 */}
              <div
                onClick={() => jumpToSection("packages", "under")}
                className="bg-white rounded-2xl border border-slate-200 hover:border-brand-600/60 shadow-sm p-5 cursor-pointer transition group print-avoid-break"
              >
                <div className="flex items-start justify-between gap-2 mb-2">
                  <span className="text-[13px] font-bold text-slate-600">
                    6. Резерв росту до медіани ТОП-5
                  </span>
                  <KpiStatusPill status={pulse.kpi6.status} />
                </div>
                <div className="text-2xl font-extrabold text-emerald-800 tabular-nums tracking-tight">
                  +{fmtMln(pulse.kpi6.reserveUah)}
                </div>
                <div className="text-xs text-slate-500 tabular-nums mt-0.5">
                  Відстаючих пакетів (&gt;15%): <strong className="text-slate-800">{pulse.kpi6.under.length}</strong>
                </div>
                <div className="mt-3.5 pt-2.5 border-t border-slate-100 text-xs text-slate-600 flex items-center justify-between">
                  <span>Нових пакетів, активних у 2+ сусідів:</span>
                  <strong className="tabular-nums">{pulse.kpi6.missing.length}</strong>
                </div>
                {showMethodHints && (
                  <p className="mt-2.5 pt-2 border-t border-slate-100 text-xs text-slate-500 leading-relaxed">
                    Сума додаткового доходу у разі вирівнювання ТОП-5 відстаючих пакетів Долинської БЛ до медіанного рівня кластерних сусідів.
                  </p>
                )}
              </div>
            </section>

            {/* ВІЗУАЛЬНА АНАЛІТИКА КОНКУРЕНТІВ: МІСЯЧНА ДИНАМІКА ТА 6-ВИМІРНИЙ РАДАР */}
            <CompetitorRadarAndTrend
              pulse={pulse}
              selectedCompetitor={selectedCompetitor}
              onSelectCompetitor={setSelectedCompetitor}
            />

            {/* ПАНЕЛЬ ШВИДКОЇ НАВІГАЦІЇ ПО ДЕТАЛЬНИХ РОЗДІЛАХ */}
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5 no-print">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => jumpToSection("ranking")}
                  className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-white border border-slate-200 hover:border-brand-600 text-slate-700 transition"
                >
                  1. Рейтинг 6 лікарень
                </button>
                <button
                  type="button"
                  onClick={() => jumpToSection("migration")}
                  className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-white border border-slate-200 hover:border-brand-600 text-slate-700 transition"
                >
                  2. Маршрути пацієнтів
                </button>
                <button
                  type="button"
                  onClick={() => jumpToSection("packages")}
                  className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-white border border-slate-200 hover:border-brand-600 text-slate-700 transition"
                >
                  3. Пакети та точки росту
                </button>
                <button
                  type="button"
                  onClick={() => jumpToSection("ct")}
                  className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-white border border-slate-200 hover:border-brand-600 text-slate-700 transition"
                >
                  4. Діагностика КТ
                </button>
                <button
                  type="button"
                  onClick={() => jumpToSection("audit")}
                  className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-white border border-slate-200 hover:border-brand-600 text-slate-700 transition"
                >
                  5. Паспорт достовірності
                </button>
              </div>

              <button
                type="button"
                onClick={() => setAllSections(!allExpanded)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-brand-800 hover:bg-brand-50 transition"
              >
                <Layers className="w-3.5 h-3.5" />
                <span>{allExpanded ? "Згорнути всі таблиці" : "Розгорнути всі таблиці"}</span>
              </button>
            </div>

            {/* БЛОК 3. ДЕТАЛЬНІ РОЗДІЛИ З ПРОГРЕСИВНИМ РОЗГОРТАННЯМ */}
            <div className="space-y-4">
              {/* РОЗДІЛ 1: ФІНАНСОВИЙ РЕЙТИНГ КОГОРТИ */}
              <details
                id="sec-ranking"
                open={openSections.ranking}
                onToggle={(e) => {
                  const open = (e.currentTarget as HTMLDetailsElement).open;
                  setOpenSections((p) => ({ ...p, ranking: open }));
                }}
                className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden group"
              >
                <summary className="cursor-pointer px-5 py-4 bg-white hover:bg-slate-50/80 flex items-center justify-between gap-3 list-none select-none border-b border-slate-100">
                  <div className="flex items-center gap-3">
                    <span className="w-7 h-7 rounded-lg bg-brand-900 text-white text-xs font-bold flex items-center justify-center shrink-0">
                      1
                    </span>
                    <div>
                      <h3 className="text-[15px] font-bold text-slate-900">
                        Фінансовий рейтинг: Долинська БЛ та ТОП-5 регіональних кластерних лікарень
                      </h3>
                      <p className="text-xs text-slate-500">
                        Суми договорів ПМГ, фактичні надходження, відсоток вибірки та ретроспективні зняття НСЗУ
                      </p>
                    </div>
                  </div>
                  <ChevronDown className="w-5 h-5 text-slate-400 transition-transform group-open:rotate-180 shrink-0 no-print" />
                </summary>

                <div className="p-5 overflow-x-auto">
                  <table className="w-full text-[13.5px] border-collapse">
                    <thead>
                      <tr className="border-b-2 border-slate-200 text-left text-xs font-bold uppercase tracking-wider text-slate-500">
                        <th className="py-2.5 px-3 w-10">#</th>
                        <th className="py-2.5 px-3">Заклад охорони здоров’я</th>
                        <th className="py-2.5 px-3">Кластер / Роль</th>
                        <th className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => toggleRankSort("contractUah")}
                            className="inline-flex items-center gap-1 hover:text-slate-900"
                          >
                            <span>Договір ПМГ</span>
                            <ArrowUpDown className="w-3 h-3 no-print" />
                          </button>
                        </th>
                        <th className="py-2.5 px-3 text-right min-w-[175px]">
                          <button
                            type="button"
                            onClick={() => toggleRankSort("paidUah")}
                            className="inline-flex items-center gap-1 hover:text-slate-900"
                          >
                            <span>Фактично оплачено</span>
                            <ArrowUpDown className="w-3 h-3 no-print" />
                          </button>
                        </th>
                        <th className="py-2.5 px-3 text-right min-w-[115px]">
                          <button
                            type="button"
                            onClick={() => toggleRankSort("execPct")}
                            className="inline-flex items-center gap-1 hover:text-slate-900"
                          >
                            <span>Вибірка</span>
                            <ArrowUpDown className="w-3 h-3 no-print" />
                          </button>
                        </th>
                        <th className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => toggleRankSort("deductionsUah")}
                            className="inline-flex items-center gap-1 hover:text-slate-900"
                          >
                            <span>Зняття НСЗУ</span>
                            <ArrowUpDown className="w-3 h-3 no-print" />
                          </button>
                        </th>
                        <th className="py-2.5 px-3 text-right">Різниця до Долини</th>
                        <th className="py-2.5 px-3 text-right no-print">Аналіз</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 tabular-nums">
                      {sortedRanking.map((r) => {
                        const isDolyna = r.edrpou === "01993457";
                        const barWidth = Math.max(4, Math.round((r.paidUah / pulse.kpi1.leaderPaidUah) * 100));
                        return (
                          <tr
                            key={r.edrpou}
                            className={
                              isDolyna
                                ? "bg-brand-50/90 font-semibold"
                                : "hover:bg-slate-50/80 transition"
                            }
                          >
                            <td className="py-3.5 px-3 font-bold text-slate-700">{r.rank}</td>
                            <td className="py-3.5 px-3">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-bold text-slate-900">{r.hospital}</span>
                                {isDolyna && (
                                  <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-brand-800 text-white">
                                    Наш заклад
                                  </span>
                                )}
                              </div>
                              <div className="text-xs text-slate-500 mt-0.5">
                                ЄДРПОУ {r.edrpou} • {r.packagesCount} пакетів
                                {r.marketSharePct !== undefined ? ` • ${fmtPct(r.marketSharePct)} когорти` : ""}
                              </div>
                            </td>
                            <td className="py-3.5 px-3">
                              <div className="text-slate-800 font-medium">{r.cluster}</div>
                              <div className="text-xs text-slate-500">{r.role}</div>
                            </td>
                            <td className="py-3.5 px-3 text-right text-slate-700 whitespace-nowrap">
                              <div>{fmtMln(r.contractUah)}</div>
                              <div className="text-[11px] text-slate-400">{fmtInt(r.contractUah)} ₴</div>
                            </td>
                            <td className="py-3.5 px-3 text-right">
                              <div className="font-bold text-slate-900">{fmtMln(r.paidUah)}</div>
                              <div className="h-1.5 rounded-full bg-slate-200/70 mt-1.5 overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${isDolyna ? "bg-brand-700" : "bg-slate-400"}`}
                                  style={{ width: `${barWidth}%` }}
                                />
                              </div>
                            </td>
                            <td className="py-3.5 px-3 text-right">
                              <span className="font-bold text-slate-900">{fmtPct(r.execPct)}</span>
                              {r.momPct !== null && (
                                <div className="text-[11px] text-slate-500">
                                  MoM: {fmtPct(r.momPct, 1, true)}
                                </div>
                              )}
                            </td>
                            <td className="py-3.5 px-3 text-right whitespace-nowrap">
                              <div className={r.deductionsUah < 0 ? "text-rose-700 font-medium" : "text-slate-500"}>
                                {fmtInt(r.deductionsUah)} ₴
                              </div>
                              <div className="text-[11px] text-slate-400">{fmtPct(r.deductionPct, 2)}</div>
                            </td>
                            <td className="py-3.5 px-3 text-right">
                              {isDolyna ? (
                                <span className="text-xs text-slate-400">База порівняння</span>
                              ) : (
                                <span
                                  className={
                                    r.deltaVsDolynaUah > 0
                                      ? "text-slate-700 font-medium"
                                      : "text-emerald-700 font-medium"
                                  }
                                >
                                  {fmtMln(r.deltaVsDolynaUah, true)}
                                </span>
                              )}
                            </td>
                            <td className="py-3.5 px-3 text-right no-print">
                              {!isDolyna && (
                                <button
                                  type="button"
                                  onClick={() => openCompetitorDuel(r.edrpou)}
                                  className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-brand-900 hover:text-white text-slate-700 text-xs font-semibold transition whitespace-nowrap"
                                >
                                  1-на-1
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </details>

              {/* РОЗДІЛ 2: МАРШРУТИ ПАЦІЄНТІВ ТА ВИТІК Е-НАПРАВЛЕНЬ */}
              <details
                id="sec-migration"
                open={openSections.migration}
                onToggle={(e) => {
                  const open = (e.currentTarget as HTMLDetailsElement).open;
                  setOpenSections((p) => ({ ...p, migration: open }));
                }}
                className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden group"
              >
                <summary className="cursor-pointer px-5 py-4 bg-white hover:bg-slate-50/80 flex items-center justify-between gap-3 list-none select-none border-b border-slate-100">
                  <div className="flex items-center gap-3">
                    <span className="w-7 h-7 rounded-lg bg-brand-900 text-white text-xs font-bold flex items-center justify-center shrink-0">
                      2
                    </span>
                    <div>
                      <h3 className="text-[15px] font-bold text-slate-900">
                        Маршрути пацієнтів громади: куди йдуть е-направлення місцевої ПМД
                      </h3>
                      <p className="text-xs text-slate-500">
                        Аналіз погашених направлень КНП «ЦПМД» Долинської МР (42326482) та внутрішніх направлень лікарні
                      </p>
                    </div>
                  </div>
                  <ChevronDown className="w-5 h-5 text-slate-400 transition-transform group-open:rotate-180 shrink-0 no-print" />
                </summary>

                <div className="p-5">
                  {pulse.kpi3.available ? (
                    <>
                      {/* Візуальний баланс потоку */}
                      <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 mb-5">
                        <div className="flex flex-wrap items-center justify-between gap-3 text-xs font-semibold mb-2 tabular-nums">
                          <span className="text-emerald-800">
                            ● Погашено в Долинській БЛ: {fmtPct(pulse.kpi3.retentionPct)} ({fmtInt(pulse.kpi3.retained)})
                          </span>
                          <span className="text-amber-800">
                            ● Перехопила Калуська ЦРЛ: {fmtPct(pulse.kpi3.kalushPct)} ({fmtInt(pulse.kpi3.kalushCount)})
                          </span>
                          <span className="text-slate-600">
                            ● Інші ЗОЗ області / України: {fmtPct(pulse.kpi3.otherLeakPct)}
                          </span>
                        </div>
                        <div className="h-3 rounded-full bg-slate-200 overflow-hidden flex">
                          <div
                            className="h-full bg-emerald-600"
                            style={{ width: `${pulse.kpi3.retentionPct}%` }}
                          />
                          <div
                            className="h-full bg-amber-500"
                            style={{ width: `${pulse.kpi3.kalushPct}%` }}
                          />
                        </div>
                        <div className="mt-2.5 flex flex-wrap gap-x-6 gap-y-1 text-xs text-slate-600 tabular-nums">
                          {pulse.kpi3.pmdExternalCapturePct !== null && (
                            <span>
                              Залучення направлень із зовнішньої первинки (ЦПМД):{" "}
                              <strong className="text-slate-900">{fmtPct(pulse.kpi3.pmdExternalCapturePct)}</strong>
                            </span>
                          )}
                          {pulse.kpi3.internalSelfRetentionPct !== null && (
                            <span>
                              Внутрішня конверсія направлень власних лікарів ДБЛ:{" "}
                              <strong className="text-slate-900">{fmtPct(pulse.kpi3.internalSelfRetentionPct)}</strong>
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="grid lg:grid-cols-12 gap-5">
                        <div className="lg:col-span-7 overflow-x-auto">
                          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2.5 flex items-center gap-1.5">
                            <Users className="w-3.5 h-3.5" />
                            Заклади, що забирають пацієнтів куща (ТОП-8)
                          </h4>
                          <table className="w-full text-[13.5px] border-collapse">
                            <thead>
                              <tr className="border-b border-slate-200 text-left text-xs font-bold text-slate-500">
                                <th className="py-2 px-2.5">Заклад-виконавець</th>
                                <th className="py-2 px-2.5 text-right">Направлень</th>
                                <th className="py-2 px-2.5 text-right">Частка потоку</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 tabular-nums">
                              {pulse.kpi3.topDestinations.map((d) => (
                                <tr key={d.edrpou} className="hover:bg-slate-50">
                                  <td className="py-2.5 px-2.5">
                                    <div className="font-semibold text-slate-900">{d.facility}</div>
                                    <div className="text-xs text-slate-400">ЄДРПОУ {d.edrpou}</div>
                                  </td>
                                  <td className="py-2.5 px-2.5 text-right font-bold text-slate-800">
                                    {fmtInt(d.count)}
                                  </td>
                                  <td className="py-2.5 px-2.5 text-right font-semibold text-amber-800">
                                    {fmtPct(d.sharePct)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>

                        <div className="lg:col-span-5">
                          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2.5">
                            За якими послугами пацієнти їдуть в інші заклади
                          </h4>
                          <div className="space-y-2.5">
                            {pulse.kpi3.topServices.map((s) => (
                              <div key={s.service} className="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
                                <div className="flex justify-between items-start gap-2 text-xs font-semibold text-slate-800">
                                  <span>{s.service}</span>
                                  <span className="tabular-nums shrink-0 text-amber-900">
                                    {fmtInt(s.count)} ({fmtPct(s.shareOfLeakPct)})
                                  </span>
                                </div>
                                <div className="h-1.5 rounded-full bg-slate-200 mt-2 overflow-hidden">
                                  <div
                                    className="h-full bg-amber-500 rounded-full"
                                    style={{ width: `${Math.min(100, Math.max(4, s.shareOfLeakPct))}%` }}
                                  />
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    </>
                  ) : (
                    <p className="text-sm text-slate-500">
                      Дані погашених е-направлень з’являться після завершення синхронізації з data.gov.ua.
                    </p>
                  )}
                </div>
              </details>

              {/* РОЗДІЛ 3: ПАКЕТНИЙ ПОРТФЕЛЬ ТА ТОЧКИ РОСТУ */}
              <details
                id="sec-packages"
                open={openSections.packages}
                onToggle={(e) => {
                  const open = (e.currentTarget as HTMLDetailsElement).open;
                  setOpenSections((p) => ({ ...p, packages: open }));
                }}
                className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden group"
              >
                <summary className="cursor-pointer px-5 py-4 bg-white hover:bg-slate-50/80 flex items-center justify-between gap-3 list-none select-none border-b border-slate-100">
                  <div className="flex items-center gap-3">
                    <span className="w-7 h-7 rounded-lg bg-brand-900 text-white text-xs font-bold flex items-center justify-center shrink-0">
                      3
                    </span>
                    <div>
                      <h3 className="text-[15px] font-bold text-slate-900">
                        Пакетний аналіз ПМГ: точки росту, відсутні пакети та власний портфель Долини
                      </h3>
                      <p className="text-xs text-slate-500">
                        Порівняння виплат за кожним пакетом із медіаною ТОП-5 кластерних лікарень, Калушем і Надвірною
                      </p>
                    </div>
                  </div>
                  <ChevronDown className="w-5 h-5 text-slate-400 transition-transform group-open:rotate-180 shrink-0 no-print" />
                </summary>

                <div className="p-5">
                  {/* Перемикач вкладок та пошук пакета */}
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4 no-print">
                    <div className="inline-flex flex-wrap rounded-xl bg-slate-100 p-1 gap-1">
                      <button
                        type="button"
                        onClick={() => setPkgTab("under")}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                          pkgTab === "under"
                            ? "bg-white text-brand-900 shadow-sm"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        Відставання &gt;15% ({pulse.kpi6.under.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setPkgTab("missing")}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                          pkgTab === "missing"
                            ? "bg-white text-brand-900 shadow-sm"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        Відсутні в Долині ({pulse.kpi6.missing.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setPkgTab("all_dolyna")}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                          pkgTab === "all_dolyna"
                            ? "bg-white text-brand-900 shadow-sm"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        Усі пакети Долинської БЛ ({pulse.kpi5.allDolynaPackages.length})
                      </button>
                    </div>

                    <div className="relative w-full sm:w-64">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={pkgSearch}
                        onChange={(e) => setPkgSearch(e.target.value)}
                        placeholder="Пошук пакета ПМГ..."
                        className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-brand-600"
                      />
                    </div>
                  </div>

                  {/* Вкладка 1: Відстаючі пакети */}
                  {pkgTab === "under" && (
                    <div className="overflow-x-auto">
                      <table className="w-full text-[13.5px] border-collapse">
                        <thead>
                          <tr className="border-b-2 border-slate-200 text-left text-xs font-bold uppercase tracking-wider text-slate-500">
                            <th className="py-2.5 px-3">Група послуг (Пакет ПМГ)</th>
                            <th className="py-2.5 px-3 text-right">Долинська БЛ</th>
                            <th className="py-2.5 px-3 text-right">Медіана ТОП-5</th>
                            <th className="py-2.5 px-3 text-right">Калуська ЦРЛ</th>
                            <th className="py-2.5 px-3 text-right">Відставання</th>
                            <th className="py-2.5 px-3 text-right">Резерв до медіани</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 tabular-nums">
                          {filteredUnder.map((u) => (
                            <tr key={u.package} className="hover:bg-slate-50">
                              <td className="py-3 px-3 font-medium text-slate-900 max-w-md">{u.package}</td>
                              <td className="py-3 px-3 text-right font-semibold">{fmtMln(u.dolynaUah)}</td>
                              <td className="py-3 px-3 text-right text-slate-700">{fmtMln(u.medianUah)}</td>
                              <td className="py-3 px-3 text-right text-slate-600">{fmtMln(u.kalushUah)}</td>
                              <td className="py-3 px-3 text-right font-bold text-rose-700">
                                {fmtPct(u.gapPct)}
                              </td>
                              <td className="py-3 px-3 text-right font-extrabold text-emerald-800">
                                +{fmtMln(u.reserveUah)}
                              </td>
                            </tr>
                          ))}
                          {!filteredUnder.length && (
                            <tr>
                              <td colSpan={6} className="py-6 text-center text-sm text-slate-500">
                                За вашим фільтром пакетів із відставанням понад 15% не знайдено.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* Вкладка 2: Відсутні пакети */}
                  {pkgTab === "missing" && (
                    <div className="overflow-x-auto">
                      <table className="w-full text-[13.5px] border-collapse">
                        <thead>
                          <tr className="border-b-2 border-slate-200 text-left text-xs font-bold uppercase tracking-wider text-slate-500">
                            <th className="py-2.5 px-3">Пакет ПМГ (не законтрактований у Долині)</th>
                            <th className="py-2.5 px-3">У кого з ТОП-5 працює</th>
                            <th className="py-2.5 px-3 text-right">Медіана виплат</th>
                            <th className="py-2.5 px-3 text-right">Калуська ЦРЛ</th>
                            <th className="py-2.5 px-3 text-right">Надвірнянська ЦРЛ</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 tabular-nums">
                          {filteredMissing.map((m) => (
                            <tr key={m.package} className="hover:bg-amber-50/40">
                              <td className="py-3 px-3 font-medium text-slate-900 max-w-md">{m.package}</td>
                              <td className="py-3 px-3 text-xs text-slate-600">
                                <span className="font-bold text-amber-900">{m.peersCount} ЗОЗ:</span>{" "}
                                {m.activePeerNames.join(", ")}
                              </td>
                              <td className="py-3 px-3 text-right font-bold text-slate-900">
                                {fmtMln(m.medianUah)}
                              </td>
                              <td className="py-3 px-3 text-right text-slate-600">{fmtMln(m.kalushUah)}</td>
                              <td className="py-3 px-3 text-right text-slate-600">{fmtMln(m.nadvirnaUah)}</td>
                            </tr>
                          ))}
                          {!filteredMissing.length && (
                            <tr>
                              <td colSpan={5} className="py-6 text-center text-sm text-slate-500">
                                Відсутніх пакетів за цим запитом немає.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* Вкладка 3: Повний портфель Долинської БЛ */}
                  {pkgTab === "all_dolyna" && (
                    <div className="overflow-x-auto">
                      <table className="w-full text-[13.5px] border-collapse">
                        <thead>
                          <tr className="border-b-2 border-slate-200 text-left text-xs font-bold uppercase tracking-wider text-slate-500">
                            <th className="py-2.5 px-3">Пакет ПМГ КНП «Долинська БЛ»</th>
                            <th className="py-2.5 px-3 text-right">Договір року</th>
                            <th className="py-2.5 px-3 text-right">Факт оплат</th>
                            <th className="py-2.5 px-3 text-right min-w-[110px]">Вибірка</th>
                            <th className="py-2.5 px-3 text-right">Частка бюджету</th>
                            <th className="py-2.5 px-3 text-right">Медіана ТОП-5</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 tabular-nums">
                          {filteredOwnPkgs.map((p) => (
                            <tr key={p.package} className="hover:bg-slate-50">
                              <td className="py-3 px-3 font-medium text-slate-900 max-w-md">{p.package}</td>
                              <td className="py-3 px-3 text-right text-slate-600">{fmtMln(p.contractUah)}</td>
                              <td className="py-3 px-3 text-right font-bold text-slate-900">{fmtMln(p.paidUah)}</td>
                              <td className="py-3 px-3 text-right">
                                <div className="font-semibold text-brand-900">{fmtPct(p.execPct)}</div>
                                <div className="h-1.5 rounded-full bg-slate-200 mt-1 overflow-hidden">
                                  <div
                                    className="h-full bg-brand-700 rounded-full"
                                    style={{ width: `${Math.min(100, p.execPct)}%` }}
                                  />
                                </div>
                              </td>
                              <td className="py-3 px-3 text-right text-slate-600">
                                {fmtPct(p.shareInBudgetPct)}
                              </td>
                              <td className="py-3 px-3 text-right text-slate-600">
                                {p.peerMedianPaidUah > 0 ? fmtMln(p.peerMedianPaidUah) : "—"}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </details>

              {/* РОЗДІЛ 4: ДІАГНОСТИЧНА ВІЗУАЛІЗАЦІЯ ТА КТ */}
              <details
                id="sec-ct"
                open={openSections.ct}
                onToggle={(e) => {
                  const open = (e.currentTarget as HTMLDetailsElement).open;
                  setOpenSections((p) => ({ ...p, ct: open }));
                }}
                className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden group"
              >
                <summary className="cursor-pointer px-5 py-4 bg-white hover:bg-slate-50/80 flex items-center justify-between gap-3 list-none select-none border-b border-slate-100">
                  <div className="flex items-center gap-3">
                    <span className="w-7 h-7 rounded-lg bg-brand-900 text-white text-xs font-bold flex items-center justify-center shrink-0">
                      4
                    </span>
                    <div>
                      <h3 className="text-[15px] font-bold text-slate-900">
                        Продуктивність важкої діагностики (КТ / візуалізація)
                      </h3>
                      <p className="text-xs text-slate-500">
                        Пацієнти, анатомічні зони сканування, коефіцієнт зон на пацієнта та навантаження на лікаря
                      </p>
                    </div>
                  </div>
                  <ChevronDown className="w-5 h-5 text-slate-400 transition-transform group-open:rotate-180 shrink-0 no-print" />
                </summary>

                <div className="p-5">
                  {pulse.kpi4.available ? (
                    <div className="overflow-x-auto">
                      <table className="w-full text-[13.5px] border-collapse">
                        <thead>
                          <tr className="border-b-2 border-slate-200 text-left text-xs font-bold uppercase tracking-wider text-slate-500">
                            <th className="py-2.5 px-3">Заклад</th>
                            <th className="py-2.5 px-3">Кластер</th>
                            <th className="py-2.5 px-3 text-right">Пацієнтів</th>
                            <th className="py-2.5 px-3 text-right">Зон сканування</th>
                            <th className="py-2.5 px-3 text-right">Зон / 1 пацієнта</th>
                            <th className="py-2.5 px-3 text-right">Зон / 1 лікаря</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 tabular-nums">
                          {pulse.kpi4.rows.map((c) => {
                            const isD = c.edrpou === "01993457";
                            return (
                              <tr key={c.edrpou} className={isD ? "bg-brand-50 font-bold" : "hover:bg-slate-50"}>
                                <td className="py-3 px-3 text-slate-900">{c.hospital}</td>
                                <td className="py-3 px-3 text-slate-600">{c.cluster}</td>
                                <td className="py-3 px-3 text-right">{fmtInt(c.patients)}</td>
                                <td className="py-3 px-3 text-right font-bold text-slate-900">
                                  {fmtInt(c.scanZones)}
                                </td>
                                <td className="py-3 px-3 text-right">
                                  {c.zonesPerPatient.toLocaleString("uk-UA")}
                                </td>
                                <td className="py-3 px-3 text-right">
                                  {c.zonesPerDoctor > 0 ? c.zonesPerDoctor.toLocaleString("uk-UA") : "—"}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl bg-slate-50 border border-dashed border-slate-300">
                      <div className="flex items-start gap-3">
                        <Info className="w-5 h-5 text-brand-700 shrink-0 mt-0.5" />
                        <div className="text-xs text-slate-600 leading-relaxed">
                          <strong className="text-slate-900 block mb-0.5">
                            Зріз візуалізації КТ ще не підвантажено
                          </strong>
                          Оскільки дашборд візуалізації НСЗУ працює у закритому фреймі Power BI, вивантажте з нього таблицю Івано-Франківської області (<code>.xlsx</code>) та оберіть її тут — усі показники розрахуються автоматично.
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setShowUploads(true);
                          window.scrollTo({ top: 0, behavior: "smooth" });
                        }}
                        className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold shrink-0 no-print"
                      >
                        Завантажити файл КТ
                      </button>
                    </div>
                  )}
                </div>
              </details>

              {/* РОЗДІЛ 5: ПАСПОРТ ДОСТОВІРНОСТІ ДАНИХ (AUDIT TRAIL V1–V4) */}
              <details
                id="sec-audit"
                open={openSections.audit}
                onToggle={(e) => {
                  const open = (e.currentTarget as HTMLDetailsElement).open;
                  setOpenSections((p) => ({ ...p, audit: open }));
                }}
                className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden group"
              >
                <summary className="cursor-pointer px-5 py-4 bg-white hover:bg-slate-50/80 flex items-center justify-between gap-3 list-none select-none border-b border-slate-100">
                  <div className="flex items-center gap-3">
                    <span className="w-7 h-7 rounded-lg bg-slate-700 text-white text-xs font-bold flex items-center justify-center shrink-0">
                      <ShieldCheck className="w-4 h-4" />
                    </span>
                    <div>
                      <h3 className="text-[15px] font-bold text-slate-900">
                        Паспорт достовірності даних та протокол перевірки (рівні V1–V4)
                      </h3>
                      <p className="text-xs text-slate-500">
                        Криптографічні SHA-256 відбитки первинних файлів НСЗУ, повнота когорти та звірка з бухгалтерією
                      </p>
                    </div>
                  </div>
                  <ChevronDown className="w-5 h-5 text-slate-400 transition-transform group-open:rotate-180 shrink-0 no-print" />
                </summary>

                <div className="p-5 space-y-4">
                  <div className="grid sm:grid-cols-3 gap-3 text-xs">
                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="font-bold text-slate-800 mb-1">
                        V1. Звірка якоря (ЄДРПОУ 01993457)
                      </div>
                      <p className="text-slate-600 leading-relaxed">{pulse.verification.anchorMessage}</p>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="font-bold text-slate-800 mb-1">
                        V2–V3. Повнота когорти та перерахунків
                      </div>
                      <p className="text-slate-600 leading-relaxed">
                        Знайдено в реєстрі оплат:{" "}
                        <strong className="text-slate-900 tabular-nums">
                          {pulse.verification.cohortFoundInPayments} із {pulse.verification.cohortExpected} ЗОЗ
                        </strong>
                        . Ретроспективні мінусові зняття відокремлено від валових нарахувань.
                      </p>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="font-bold text-slate-800 mb-1">
                        V4. Детермінований захист чисел
                      </div>
                      <p className="text-slate-600 leading-relaxed">
                        Усі суми, частки, ранги та медіани розраховані математичним ядром напряму з первинних CSV-реєстрів data.gov.ua.
                      </p>
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="bg-slate-800 text-white text-left">
                          <th className="py-2.5 px-3 rounded-tl-lg">Набір відкритих даних НСЗУ</th>
                          <th className="py-2.5 px-3">Назва файлу на data.gov.ua</th>
                          <th className="py-2.5 px-3">Дата публікації</th>
                          <th className="py-2.5 px-3">SHA-256 контрольна сума</th>
                          <th className="py-2.5 px-3 text-right rounded-tr-lg">Відібрано / Перевірено рядків</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 tabular-nums">
                        {pulse.verification.passports.map((p) => (
                          <tr key={p.datasetKey} className="hover:bg-slate-50">
                            <td className="py-2.5 px-3 font-bold text-slate-800">{p.titleUk}</td>
                            <td className="py-2.5 px-3 text-slate-700">{p.resourceName}</td>
                            <td className="py-2.5 px-3 text-slate-600">{p.lastModified?.slice(0, 10) || "—"}</td>
                            <td className="py-2.5 px-3 font-mono text-[11px] text-slate-500">
                              {p.sha256?.slice(0, 20)}…
                            </td>
                            <td className="py-2.5 px-3 text-right font-semibold text-slate-800">
                              {fmtInt(p.matchedRows)} / {fmtInt(p.scannedRows)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </details>
            </div>
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
}
