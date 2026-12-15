"use client";

import { useMemo, useState } from "react";
import { Award, Grid, Search } from "lucide-react";
import { BASELINE_EDRPOU, COHORT } from "@/lib/cohort";
import { fmtPct } from "@/lib/format";
import type { ExecutivePulseReport } from "@/lib/types";

type MatrixFilter = "all" | "weak" | "strong" | "missing";

const COLUMN_ORDER = [
  "01993457", // Долинська БЛ
  "33578224", // Калуська ЦРЛ
  "01993575", // Надвірнянська ЦРЛ
  "25596594", // Коломийська ЦРЛ
  "01993546", // Косівська ЦРЛ
  "01993428", // Городенківська БЛІЛ
];

function fmtShortMln(uah: number): string {
  if (!uah || uah <= 0) return "—";
  return `${(uah / 1_000_000).toLocaleString("uk-UA", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}м`;
}

export function PackageMatrixView({ pulse }: { pulse: ExecutivePulseReport }) {
  const [filter, setFilter] = useState<MatrixFilter>("all");
  const [search, setSearch] = useState("");
  const matrix = pulse.cohortInsights?.packageMatrix || [];

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return matrix.filter((row) => {
      if (q && !row.package.toLowerCase().includes(q)) return false;
      if (filter === "weak") return row.dolynaRank !== null && row.dolynaRank >= 4;
      if (filter === "strong") return row.dolynaRank !== null && row.dolynaRank <= 2;
      if (filter === "missing") return row.dolynaRank === null && row.activePeersCount >= 1;
      return true;
    });
  }, [matrix, filter, search]);

  if (!matrix.length) return null;

  return (
    <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 sm:p-6 mb-7">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 mb-4 pb-4 border-b border-slate-100">
        <div>
          <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
            <Grid className="w-5 h-5 text-brand-800" />
            <span>Конкурентна матриця пакетів ПМГ: усі 6 лікарень поруч</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Фактичні оплати (млн грн) та % виконання договору по кожному пакету в розрізі всіх кластерних конкурентів
          </p>
        </div>

        <div className="relative w-full lg:w-72 no-print">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Пошук пакета ПМГ у матриці..."
            className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-brand-600"
          />
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5 mb-4 no-print">
        <button
          type="button"
          onClick={() => setFilter("all")}
          className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
            filter === "all"
              ? "bg-brand-900 border-brand-900 text-white"
              : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100"
          }`}
        >
          Усі пакети ({matrix.length})
        </button>
        <button
          type="button"
          onClick={() => setFilter("weak")}
          className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
            filter === "weak"
              ? "bg-rose-700 border-rose-700 text-white"
              : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100"
          }`}
        >
          Долина поза ТОП-3 (#4–#6)
        </button>
        <button
          type="button"
          onClick={() => setFilter("strong")}
          className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
            filter === "strong"
              ? "bg-emerald-700 border-emerald-700 text-white"
              : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100"
          }`}
        >
          Сильні позиції Долини (#1–#2)
        </button>
        <button
          type="button"
          onClick={() => setFilter("missing")}
          className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
            filter === "missing"
              ? "bg-amber-700 border-amber-700 text-white"
              : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100"
          }`}
        >
          Немає в Долини
        </button>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-xs border-collapse">
          <thead>
            <tr className="border-b-2 border-slate-200 text-left font-bold uppercase tracking-wider text-slate-500">
              <th className="py-2.5 px-2.5 min-w-[240px]">Пакет ПМГ</th>
              <th className="py-2.5 px-2 text-center w-16">Місце ДБЛ</th>
              {COLUMN_ORDER.map((code) => {
                const isD = code === BASELINE_EDRPOU;
                return (
                  <th
                    key={code}
                    className={`py-2.5 px-2.5 text-right min-w-[96px] ${
                      isD ? "bg-brand-50 text-brand-900 rounded-t-lg" : ""
                    }`}
                  >
                    {COHORT[code]?.shortName}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 tabular-nums">
            {filtered.map((row) => (
              <tr key={row.package} className="hover:bg-slate-50/70">
                <td className="py-2.5 px-2.5 font-medium text-slate-900">{row.package}</td>
                <td className="py-2.5 px-2 text-center">
                  {row.dolynaRank ? (
                    <span
                      className={`inline-flex items-center justify-center px-2 py-0.5 rounded-md font-extrabold ${
                        row.dolynaRank <= 2
                          ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                          : row.dolynaRank === 3
                          ? "bg-slate-100 text-slate-800"
                          : "bg-rose-50 text-rose-800 border border-rose-200"
                      }`}
                    >
                      #{row.dolynaRank}
                    </span>
                  ) : (
                    <span className="text-amber-700 font-semibold">—</span>
                  )}
                </td>
                {COLUMN_ORDER.map((code) => {
                  const m = row.byHospital[code];
                  const isD = code === BASELINE_EDRPOU;
                  const isLeader = code === row.leaderEdrpou && row.leaderPaidUah > 0;
                  return (
                    <td
                      key={code}
                      className={`py-2.5 px-2.5 text-right ${
                        isD ? "bg-brand-50/60 font-bold" : ""
                      }`}
                    >
                      {m && (m.paidUah > 0 || m.contractUah > 0) ? (
                        <div>
                          <div className="inline-flex items-center justify-end gap-1 text-slate-900 font-semibold">
                            {isLeader && (
                              <span title="Лідер когорти за цим пакетом">
                                <Award className="w-3 h-3 text-amber-600 shrink-0" />
                              </span>
                            )}
                            <span>{fmtShortMln(m.paidUah)}</span>
                          </div>
                          <div className="text-[10.5px] text-slate-400">{fmtPct(m.execPct)}</div>
                        </div>
                      ) : (
                        <span className="text-slate-300">—</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
            {!filtered.length && (
              <tr>
                <td colSpan={8} className="py-6 text-center text-slate-500">
                  За вашим фільтром пакетів у матриці не знайдено.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
