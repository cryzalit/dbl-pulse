"use client";

import { useMemo, useState } from "react";
import { ArrowRightLeft, Search, Swords, TrendingDown, TrendingUp } from "lucide-react";
import { BASELINE_EDRPOU, COHORT } from "@/lib/cohort";
import { fmtInt, fmtMln, fmtPct } from "@/lib/format";
import type { ExecutivePulseReport } from "@/lib/types";

type DuelFilter = "losing" | "winning" | "only_comp" | "all";

interface Props {
  pulse: ExecutivePulseReport;
  selectedCompetitor: string;
  onSelectCompetitor: (edrpou: string) => void;
}

export function HeadToHeadComparator({
  pulse,
  selectedCompetitor,
  onSelectCompetitor,
}: Props) {
  const [filter, setFilter] = useState<DuelFilter>("losing");
  const [search, setSearch] = useState("");

  const dolRow = pulse.kpi1.ranking.find((r) => r.edrpou === BASELINE_EDRPOU);
  const compRow = pulse.kpi1.ranking.find((r) => r.edrpou === selectedCompetitor);
  const insights = pulse.cohortInsights;
  const dolScore = insights?.scores.find((s) => s.edrpou === BASELINE_EDRPOU);
  const compScore = insights?.scores.find((s) => s.edrpou === selectedCompetitor);

  const dolCt = pulse.kpi4.rows.find((c) => c.edrpou === BASELINE_EDRPOU);
  const compCt = pulse.kpi4.rows.find((c) => c.edrpou === selectedCompetitor);
  const interceptedCount = pulse.kpi3.cohortInterceptions?.[selectedCompetitor] ?? null;

  const packageDiffs = useMemo(() => {
    const matrix = insights?.packageMatrix || [];
    return matrix
      .map((row) => {
        const d = row.byHospital[BASELINE_EDRPOU] || { contractUah: 0, paidUah: 0, execPct: 0 };
        const c = row.byHospital[selectedCompetitor] || { contractUah: 0, paidUah: 0, execPct: 0 };
        const hasD = d.paidUah > 0 || d.contractUah > 0;
        const hasC = c.paidUah > 0 || c.contractUah > 0;
        if (!hasD && !hasC) return null;

        const diffUah = d.paidUah - c.paidUah;
        const diffPct = c.paidUah > 0 ? Math.round(((d.paidUah - c.paidUah) / c.paidUah) * 1000) / 10 : null;
        return {
          package: row.package,
          dolyna: d,
          comp: c,
          hasD,
          hasC,
          diffUah,
          diffPct,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [insights, selectedCompetitor]);

  const counts = useMemo(() => {
    let losing = 0;
    let winning = 0;
    let onlyComp = 0;
    let losingSum = 0;
    let winningSum = 0;

    for (const p of packageDiffs) {
      if (!p.hasD && p.hasC) {
        onlyComp++;
      } else if (p.diffUah < 0) {
        losing++;
        losingSum += Math.abs(p.diffUah);
      } else if (p.diffUah > 0) {
        winning++;
        winningSum += p.diffUah;
      }
    }
    return { losing, winning, onlyComp, losingSum, winningSum };
  }, [packageDiffs]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return packageDiffs
      .filter((p) => {
        if (q && !p.package.toLowerCase().includes(q)) return false;
        if (filter === "losing") return p.hasD && p.diffUah < 0;
        if (filter === "winning") return p.diffUah > 0;
        if (filter === "only_comp") return !p.hasD && p.hasC;
        return true;
      })
      .sort((a, b) => Math.abs(b.diffUah) - Math.abs(a.diffUah));
  }, [packageDiffs, filter, search]);

  if (!dolRow || !compRow) return null;

  const paidDiff = dolRow.paidUah - compRow.paidUah;
  const execDiff = Math.round((dolRow.execPct - compRow.execPct) * 10) / 10;
  const dedDiff = Math.round((dolRow.deductionPct - compRow.deductionPct) * 100) / 100;
  const pkgDiff = dolRow.packagesCount - compRow.packagesCount;

  const competitors = Object.values(COHORT).filter((c) => c.edrpou !== BASELINE_EDRPOU);

  return (
    <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 sm:p-6 mb-7 print-avoid-break">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 mb-5 pb-4 border-b border-slate-100">
        <div>
          <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
            <Swords className="w-5 h-5 text-brand-800" />
            <span>Порівняння 1-на-1: Долинська БЛ vs {compRow.shortName}</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Прямий бенчмаркінг по ключових показниках ефективності та розбір кожного пакета ПМГ
          </p>
        </div>

        {/* Вибір конкурента */}
        <div className="flex flex-wrap gap-1.5 no-print">
          {competitors.map((c) => {
            const active = c.edrpou === selectedCompetitor;
            return (
              <button
                key={c.edrpou}
                type="button"
                onClick={() => onSelectCompetitor(c.edrpou)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                  active
                    ? "bg-brand-900 border-brand-900 text-white shadow-sm"
                    : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100"
                }`}
              >
                {c.shortName}
              </button>
            );
          })}
        </div>
      </div>

      {/* КАРТКИ ПОРІВНЯННЯ КЛЮЧОВИХ ПОКАЗНИКІВ */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3.5 mb-6 tabular-nums">
        {/* 1. Оплати НСЗУ */}
        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80">
          <div className="text-xs font-bold text-slate-500 mb-2">Фактично оплачено НСЗУ</div>
          <div className="flex items-baseline justify-between gap-2 text-sm">
            <span className="font-semibold text-brand-900">Долина: {fmtMln(dolRow.paidUah)}</span>
          </div>
          <div className="flex items-baseline justify-between gap-2 text-xs text-slate-600 mt-0.5">
            <span>{compRow.shortName}: {fmtMln(compRow.paidUah)}</span>
          </div>
          <div
            className={`mt-2.5 pt-2 border-t border-slate-200/80 text-xs font-extrabold inline-flex items-center gap-1 ${
              paidDiff >= 0 ? "text-emerald-700" : "text-rose-700"
            }`}
          >
            {paidDiff >= 0 ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
            <span>Різниця: {fmtMln(paidDiff, true)}</span>
          </div>
        </div>

        {/* 2. Вибірка договору */}
        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80">
          <div className="text-xs font-bold text-slate-500 mb-2">Вибірка річного договору</div>
          <div className="text-sm font-semibold text-brand-900">Долина: {fmtPct(dolRow.execPct)}</div>
          <div className="text-xs text-slate-600 mt-0.5">
            {compRow.shortName}: {fmtPct(compRow.execPct)}
          </div>
          <div
            className={`mt-2.5 pt-2 border-t border-slate-200/80 text-xs font-extrabold ${
              execDiff >= 0 ? "text-emerald-700" : "text-rose-700"
            }`}
          >
            Різниця: {execDiff > 0 ? "+" : ""}
            {execDiff.toLocaleString("uk-UA")} в.п.
          </div>
        </div>

        {/* 3. Якість ЕСОЗ та портфель */}
        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80">
          <div className="text-xs font-bold text-slate-500 mb-2">Зняття ЕСОЗ та портфель</div>
          <div className="text-sm font-semibold text-brand-900">
            Зняття: {fmtPct(dolRow.deductionPct, 2)} ({dolRow.packagesCount} пак.)
          </div>
          <div className="text-xs text-slate-600 mt-0.5">
            {compRow.shortName}: {fmtPct(compRow.deductionPct, 2)} ({compRow.packagesCount} пак.)
          </div>
          <div className="mt-2.5 pt-2 border-t border-slate-200/80 text-xs font-bold text-slate-700 flex items-center justify-between">
            <span className={dedDiff <= 0 ? "text-emerald-700" : "text-rose-700"}>
              Зняття: {dedDiff > 0 ? "+" : ""}
              {dedDiff.toLocaleString("uk-UA")} в.п.
            </span>
            <span className={pkgDiff >= 0 ? "text-emerald-700" : "text-amber-700"}>
              Пакети: {pkgDiff > 0 ? "+" : ""}
              {pkgDiff}
            </span>
          </div>
        </div>

        {/* 4. Пацієнтський потік / КТ / Загальний індекс */}
        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80">
          <div className="text-xs font-bold text-slate-500 mb-2">Перетік пацієнтів та Індекс сили</div>
          <div className="text-sm font-semibold text-brand-900">
            Бал: {dolScore?.compositeScore ?? "—"} проти {compScore?.compositeScore ?? "—"} / 100
          </div>
          <div className="text-xs text-slate-600 mt-0.5">
            {interceptedCount !== null
              ? `Перехоплено направлень куща: ${fmtInt(interceptedCount)}`
              : "Е-направлення: дані не завантажено"}
          </div>
          <div className="mt-2.5 pt-2 border-t border-slate-200/80 text-xs font-bold text-slate-700">
            {dolCt && compCt
              ? `КТ-зони: ${fmtInt(dolCt.scanZones)} vs ${fmtInt(compCt.scanZones)}`
              : `Частка когорти: ${fmtPct(dolRow.marketSharePct)} vs ${fmtPct(compRow.marketSharePct)}`}
          </div>
        </div>
      </div>

      {/* ПАКЕТНА ДУЕЛЬ */}
      {insights && (
        <>
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 mb-3.5 no-print">
            <div className="inline-flex flex-wrap rounded-xl bg-slate-100 p-1 gap-1">
              <button
                type="button"
                onClick={() => setFilter("losing")}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                  filter === "losing"
                    ? "bg-white text-rose-800 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Програємо ({counts.losing} | -{fmtMln(counts.losingSum)})
              </button>
              <button
                type="button"
                onClick={() => setFilter("winning")}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                  filter === "winning"
                    ? "bg-white text-emerald-800 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Випереджаємо ({counts.winning} | +{fmtMln(counts.winningSum)})
              </button>
              <button
                type="button"
                onClick={() => setFilter("only_comp")}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                  filter === "only_comp"
                    ? "bg-white text-amber-800 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Є лише в {compRow.shortName} ({counts.onlyComp})
              </button>
              <button
                type="button"
                onClick={() => setFilter("all")}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                  filter === "all"
                    ? "bg-white text-brand-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Усі пакети ({packageDiffs.length})
              </button>
            </div>

            <div className="relative w-full md:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Фільтр за назвою пакета..."
                className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-brand-600"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-[13px] border-collapse">
              <thead>
                <tr className="border-b-2 border-slate-200 text-left text-xs font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-2.5 px-3">Пакет ПМГ</th>
                  <th className="py-2.5 px-3 text-right">Долинська БЛ</th>
                  <th className="py-2.5 px-3 text-right">{compRow.shortName}</th>
                  <th className="py-2.5 px-3 text-right">Розрив (Долина мінус конкурент)</th>
                  <th className="py-2.5 px-3 text-right">Статус</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {filteredRows.map((r) => {
                  const isMissingInDolyna = !r.hasD && r.hasC;
                  const isWin = r.diffUah > 0;
                  return (
                    <tr key={r.package} className="hover:bg-slate-50/80">
                      <td className="py-2.5 px-3 font-medium text-slate-900 max-w-md">{r.package}</td>
                      <td className="py-2.5 px-3 text-right">
                        {r.hasD ? (
                          <>
                            <div className="font-bold text-slate-900">{fmtMln(r.dolyna.paidUah)}</div>
                            <div className="text-[11px] text-slate-400">
                              Вибірка: {fmtPct(r.dolyna.execPct)}
                            </div>
                          </>
                        ) : (
                          <span className="text-xs text-slate-400">Немає договору</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        {r.hasC ? (
                          <>
                            <div className="font-semibold text-slate-800">{fmtMln(r.comp.paidUah)}</div>
                            <div className="text-[11px] text-slate-400">
                              Вибірка: {fmtPct(r.comp.execPct)}
                            </div>
                          </>
                        ) : (
                          <span className="text-xs text-slate-400">Немає договору</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-bold">
                        <span
                          className={
                            isWin
                              ? "text-emerald-700"
                              : isMissingInDolyna
                              ? "text-amber-800"
                              : "text-rose-700"
                          }
                        >
                          {fmtMln(r.diffUah, true)}
                        </span>
                        {r.diffPct !== null && (
                          <div className="text-[11px] font-medium text-slate-500">
                            {fmtPct(r.diffPct, 1, true)}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        {isMissingInDolyna ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-900 border border-amber-200">
                            Ніша конкурента
                          </span>
                        ) : isWin ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                            Попереду
                          </span>
                        ) : r.diffUah < 0 ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-800 border border-rose-200">
                            Відстаємо
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600">
                            <ArrowRightLeft className="w-3 h-3" /> Паритет
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {!filteredRows.length && (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-xs text-slate-500">
                      За обраним фільтром пакетів не знайдено.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
