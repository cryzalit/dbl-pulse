"use client";

import { useMemo, useState } from "react";
import { BarChart3, LineChart, Radar } from "lucide-react";
import { BASELINE_EDRPOU, COHORT } from "@/lib/cohort";
import { fmtMln, fmtPct } from "@/lib/format";
import type { CompetitorScoreRow, ExecutivePulseReport } from "@/lib/types";

const HOSPITAL_COLORS: Record<string, string> = {
  "01993457": "#0F2F5C", // Долинська БЛ (brand navy)
  "33578224": "#D97706", // Калуська ЦРЛ (amber)
  "25596594": "#475569", // Коломийська ЦРЛ (slate)
  "01993575": "#059669", // Надвірнянська ЦРЛ (emerald)
  "01993546": "#7C3AED", // Косівська ЦРЛ (violet)
  "01993428": "#0284C7", // Городенківська БЛІЛ (sky)
};

const PILLAR_LABELS: Array<{ key: keyof CompetitorScoreRow["pillars"]; label: string }> = [
  { key: "scale", label: "Масштаб" },
  { key: "execution", label: "Вибірка" },
  { key: "momentum", label: "Динаміка" },
  { key: "esozQuality", label: "Якість ЕСОЗ" },
  { key: "breadth", label: "Портфель" },
  { key: "efficiency", label: "Дохід/пакет" },
];

interface Props {
  pulse: ExecutivePulseReport;
  selectedCompetitor: string;
  onSelectCompetitor: (edrpou: string) => void;
}

export function CompetitorRadarAndTrend({
  pulse,
  selectedCompetitor,
  onSelectCompetitor,
}: Props) {
  const insights = pulse.cohortInsights;
  const [visibleHospitals, setVisibleHospitals] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    Object.keys(COHORT).forEach((k) => {
      init[k] = true;
    });
    return init;
  });
  const [hoverPeriodIdx, setHoverPeriodIdx] = useState<number | null>(null);

  const periods = insights?.periods || [];
  const monthlyByHosp = insights?.monthlyByHosp || {};
  const scores = insights?.scores || [];

  const dolynaScore = scores.find((s) => s.edrpou === BASELINE_EDRPOU);
  const compScore = scores.find((s) => s.edrpou === selectedCompetitor);

  const isTrailingPartialMonth = useMemo(() => {
    if (periods.length < 2) return false;
    const lastP = periods[periods.length - 1];
    const prevP = periods[periods.length - 2];
    const lastSum = Object.keys(COHORT).reduce((s, c) => s + (monthlyByHosp[c]?.[lastP] || 0), 0);
    const prevSum = Object.keys(COHORT).reduce((s, c) => s + (monthlyByHosp[c]?.[prevP] || 0), 0);
    return prevSum > 0 && lastSum < prevSum * 0.65;
  }, [periods, monthlyByHosp]);

  // Розрахунок діапазону Y для графіка місячних оплат
  const { maxValMln, yTicks } = useMemo(() => {
    let maxUah = 1_000_000;
    for (const code of Object.keys(COHORT)) {
      if (!visibleHospitals[code]) continue;
      for (const per of periods) {
        const val = monthlyByHosp[code]?.[per] || 0;
        if (val > maxUah) maxUah = val;
      }
    }
    const rawMln = maxUah / 1_000_000;
    const step = rawMln > 25 ? 10 : rawMln > 10 ? 5 : 2;
    const top = Math.ceil(rawMln / step) * step;
    const ticks = [0, Math.round((top * 0.5) * 10) / 10, top];
    return { maxValMln: top || 10, yTicks: ticks };
  }, [periods, monthlyByHosp, visibleHospitals]);

  if (!insights) return null;

  // SVG параметри для лінійного графіка
  const W = 580;
  const H = 240;
  const padL = 44;
  const padR = 20;
  const padT = 18;
  const padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const activePeriodIdx =
    hoverPeriodIdx !== null && hoverPeriodIdx < periods.length
      ? hoverPeriodIdx
      : Math.max(0, periods.length - 1);
  const activePeriod = periods[activePeriodIdx];

  function xForIdx(idx: number): number {
    if (periods.length <= 1) return padL + plotW / 2;
    return padL + (idx / (periods.length - 1)) * plotW;
  }

  function yForUah(uah: number): number {
    const mln = Math.max(0, uah) / 1_000_000;
    return padT + plotH - (mln / maxValMln) * plotH;
  }

  // SVG параметри для 6-осьового радара
  const RCX = 155;
  const RCY = 140;
  const RR = 82;
  function radarPoint(axisIdx: number, val0to100: number): [number, number] {
    const angle = (-Math.PI / 2) + (axisIdx * 2 * Math.PI) / 6;
    const r = (Math.max(8, Math.min(100, val0to100)) / 100) * RR;
    return [RCX + r * Math.cos(angle), RCY + r * Math.sin(angle)];
  }
  function radarPolygon(pillars?: CompetitorScoreRow["pillars"]): string {
    if (!pillars) return "";
    return PILLAR_LABELS.map((p, idx) => {
      const [x, y] = radarPoint(idx, pillars[p.key]);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(" ");
  }

  return (
    <section className="grid lg:grid-cols-12 gap-5 mb-7">
      {/* ЛІВА ПАНЕЛЬ: МІСЯЧНА ДИНАМІКА ОПЛАТ НСЗУ */}
      <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 shadow-sm p-5 sm:p-6 print-avoid-break">
        <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
          <div>
            <h3 className="text-sm font-extrabold uppercase tracking-wider text-brand-800 flex items-center gap-2">
              <LineChart className="w-4 h-4" />
              Місячна динаміка оплат НСЗУ по когорті
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Наведіть на місяць, щоб порівняти виторг Долинської БЛ та кожного конкурента (млн грн)
              {isTrailingPartialMonth && periods.length > 0
                ? ` • ${periods[periods.length - 1]}: проміжний транш НСЗУ`
                : ""}
            </p>
          </div>
          {activePeriod && (
            <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-xs font-bold text-slate-800 tabular-nums">
              Зріз: {activePeriod}
            </span>
          )}
        </div>

        {/* Перемикач ліній лікарень */}
        <div className="flex flex-wrap gap-1.5 mb-3 no-print">
          {pulse.kpi1.ranking.map((r) => {
            const on = visibleHospitals[r.edrpou];
            const color = HOSPITAL_COLORS[r.edrpou] || "#64748B";
            return (
              <button
                key={r.edrpou}
                type="button"
                onClick={() =>
                  setVisibleHospitals((prev) => ({ ...prev, [r.edrpou]: !prev[r.edrpou] }))
                }
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition ${
                  on
                    ? "bg-white border-slate-300 text-slate-800 shadow-xs"
                    : "bg-slate-50 border-slate-200 text-slate-400 opacity-60"
                }`}
              >
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: color }}
                />
                <span>{r.shortName}</span>
              </button>
            );
          })}
        </div>

        {periods.length >= 2 ? (
          <>
            <div className="w-full overflow-x-auto">
              <svg
                viewBox={`0 0 ${W} ${H}`}
                className="w-full h-auto min-w-[440px]"
                role="img"
                aria-label="Графік місячних оплат НСЗУ по лікарнях когорти"
              >
                {/* Горизонтальні лінії сітки */}
                {yTicks.map((t) => {
                  const y = yForUah(t * 1_000_000);
                  return (
                    <g key={t}>
                      <line
                        x1={padL}
                        x2={W - padR}
                        y1={y}
                        y2={y}
                        stroke="#E2E8F0"
                        strokeDasharray="3 3"
                      />
                      <text
                        x={padL - 8}
                        y={y + 4}
                        textAnchor="end"
                        fontSize="10"
                        fill="#64748B"
                        className="tabular-nums"
                      >
                        {t}м
                      </text>
                    </g>
                  );
                })}

                {/* Підсвітка вибраного місяця */}
                {activePeriod && (
                  <line
                    x1={xForIdx(activePeriodIdx)}
                    x2={xForIdx(activePeriodIdx)}
                    y1={padT}
                    y2={H - padB}
                    stroke="#94A3B8"
                    strokeWidth="1"
                    strokeDasharray="4 2"
                  />
                )}

                {/* Підписи місяців по осі X */}
                {periods.map((per, idx) => (
                  <text
                    key={per}
                    x={xForIdx(idx)}
                    y={H - 10}
                    textAnchor="middle"
                    fontSize="10"
                    fontWeight={idx === activePeriodIdx ? "700" : "500"}
                    fill={idx === activePeriodIdx ? "#0F2F5C" : "#64748B"}
                  >
                    {per.slice(2)}
                  </text>
                ))}

                {/* Лінії конкурентів (спершу конкуренти, Долина поверх) */}
                {[...pulse.kpi1.ranking]
                  .sort((a, b) => (a.edrpou === BASELINE_EDRPOU ? 1 : b.edrpou === BASELINE_EDRPOU ? -1 : 0))
                  .map((r) => {
                    if (!visibleHospitals[r.edrpou]) return null;
                    const isD = r.edrpou === BASELINE_EDRPOU;
                    const isSel = r.edrpou === selectedCompetitor;
                    const color = HOSPITAL_COLORS[r.edrpou] || "#64748B";
                    const pts = periods
                      .map((per, idx) => `${xForIdx(idx).toFixed(1)},${yForUah(monthlyByHosp[r.edrpou]?.[per] || 0).toFixed(1)}`)
                      .join(" ");
                    return (
                      <g key={r.edrpou}>
                        <polyline
                          fill="none"
                          stroke={color}
                          strokeWidth={isD ? 3.2 : isSel ? 2.5 : 1.7}
                          strokeOpacity={isD || isSel ? 1 : 0.72}
                          strokeLinejoin="round"
                          strokeLinecap="round"
                          points={pts}
                        />
                        {periods.map((per, idx) => {
                          const cx = xForIdx(idx);
                          const cy = yForUah(monthlyByHosp[r.edrpou]?.[per] || 0);
                          if (!isD && !isSel && idx !== activePeriodIdx) return null;
                          return (
                            <circle
                              key={per}
                              cx={cx}
                              cy={cy}
                              r={idx === activePeriodIdx ? (isD ? 4.5 : 3.5) : isD ? 3 : 2.2}
                              fill={color}
                              stroke="#FFFFFF"
                              strokeWidth="1.2"
                            />
                          );
                        })}
                      </g>
                    );
                  })}

                {/* Невидимі інтерактивні колонки для наведення мишкою */}
                {periods.map((per, idx) => {
                  const colW = periods.length > 1 ? plotW / (periods.length - 1) : plotW;
                  return (
                    <rect
                      key={per}
                      x={xForIdx(idx) - colW / 2}
                      y={padT}
                      width={colW}
                      height={plotH}
                      fill="transparent"
                      className="cursor-pointer"
                      onMouseEnter={() => setHoverPeriodIdx(idx)}
                      onClick={() => setHoverPeriodIdx(idx)}
                    />
                  );
                })}
              </svg>
            </div>

            {/* Табличка значень за наведений місяць */}
            {activePeriod && (
              <div className="mt-2 pt-3 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs tabular-nums">
                {pulse.kpi1.ranking
                  .filter((r) => visibleHospitals[r.edrpou])
                  .map((r) => {
                    const val = monthlyByHosp[r.edrpou]?.[activePeriod] || 0;
                    const isD = r.edrpou === BASELINE_EDRPOU;
                    return (
                      <div
                        key={r.edrpou}
                        className={`px-2.5 py-1.5 rounded-lg border flex items-center justify-between gap-2 ${
                          isD
                            ? "bg-brand-50 border-brand-200 font-bold text-brand-900"
                            : "bg-slate-50 border-slate-200/70 text-slate-700"
                        }`}
                      >
                        <span className="inline-flex items-center gap-1.5 truncate">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: HOSPITAL_COLORS[r.edrpou] }}
                          />
                          <span className="truncate">{r.shortName}</span>
                        </span>
                        <span className="font-bold shrink-0">
                          {(val / 1_000_000).toLocaleString("uk-UA", {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                          м
                        </span>
                      </div>
                    );
                  })}
              </div>
            )}
          </>
        ) : (
          <div className="p-6 rounded-xl bg-slate-50 text-xs text-slate-500 text-center">
            Для побудови місячного тренду потрібно щонайменше 2 звітні періоди в реєстрі оплат НСЗУ.
          </div>
        )}
      </div>

      {/* ПРАВА ПАНЕЛЬ: 6-ВИМІРНИЙ ПРОФІЛЬ КОНКУРЕНТОСПРОМОЖНОСТІ (РАДАР + ІНДЕКС) */}
      <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 shadow-sm p-5 sm:p-6 flex flex-col justify-between print-avoid-break">
        <div>
          <div className="flex items-start justify-between gap-2 mb-2">
            <div>
              <h3 className="text-sm font-extrabold uppercase tracking-wider text-brand-800 flex items-center gap-2">
                <Radar className="w-4 h-4" />
                Профіль сили: 6 вимірів KPI
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Долинська БЛ vs обраний конкурент (100 = лідер когорти)
              </p>
            </div>
            <select
              aria-label="Обрати конкурента для радара"
              value={selectedCompetitor}
              onChange={(e) => onSelectCompetitor(e.target.value)}
              className="text-xs font-semibold border border-slate-300 rounded-lg px-2 py-1 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-600 no-print"
            >
              {Object.values(COHORT)
                .filter((c) => c.edrpou !== BASELINE_EDRPOU)
                .map((c) => (
                  <option key={c.edrpou} value={c.edrpou}>
                    vs {c.shortName}
                  </option>
                ))}
            </select>
          </div>

          <div className="flex items-center justify-center my-1">
            <svg viewBox="0 0 310 280" className="w-64 h-60" role="img" aria-label="Радар 6 показників конкурентоспроможності">
              {/* Концентричні шестикутники (33%, 66%, 100%) */}
              {[33, 66, 100].map((lvl) => (
                <polygon
                  key={lvl}
                  points={PILLAR_LABELS.map((_, idx) => {
                    const [x, y] = radarPoint(idx, lvl);
                    return `${x.toFixed(1)},${y.toFixed(1)}`;
                  }).join(" ")}
                  fill="none"
                  stroke="#E2E8F0"
                  strokeWidth="1"
                />
              ))}

              {/* Осі та підписи */}
              {PILLAR_LABELS.map((p, idx) => {
                const [ex, ey] = radarPoint(idx, 100);
                const [lx, ly] = radarPoint(idx, 118);
                const anchor = idx === 1 || idx === 2 ? "start" : idx === 4 || idx === 5 ? "end" : "middle";
                const dy = idx === 0 ? -4 : idx === 3 ? 11 : 3;
                return (
                  <g key={p.key}>
                    <line x1={RCX} y1={RCY} x2={ex} y2={ey} stroke="#CBD5E1" strokeWidth="1" />
                    <text
                      x={lx}
                      y={ly + dy}
                      textAnchor={anchor}
                      fontSize="10"
                      fontWeight="600"
                      fill="#334155"
                    >
                      {p.label}
                    </text>
                  </g>
                );
              })}

              {/* Конкурент */}
              {compScore && (
                <polygon
                  points={radarPolygon(compScore.pillars)}
                  fill="rgba(217, 119, 6, 0.18)"
                  stroke="#D97706"
                  strokeWidth="2"
                />
              )}

              {/* Долинська БЛ */}
              {dolynaScore && (
                <polygon
                  points={radarPolygon(dolynaScore.pillars)}
                  fill="rgba(15, 47, 92, 0.22)"
                  stroke="#0F2F5C"
                  strokeWidth="2.4"
                />
              )}
            </svg>
          </div>

          <div className="flex items-center justify-center gap-4 text-xs font-semibold mb-3">
            <span className="inline-flex items-center gap-1.5 text-brand-900">
              <span className="w-3 h-3 rounded-sm bg-brand-800/30 border-2 border-brand-800" />
              Долинська БЛ ({dolynaScore?.compositeScore ?? 0}/100)
            </span>
            <span className="inline-flex items-center gap-1.5 text-amber-800">
              <span className="w-3 h-3 rounded-sm bg-amber-500/25 border-2 border-amber-600" />
              {compScore?.shortName} ({compScore?.compositeScore ?? 0}/100)
            </span>
          </div>
        </div>

        {/* Міні-рейтинг частки ринку та індексу сили */}
        <div className="pt-3 border-t border-slate-100">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2 flex items-center gap-1.5">
            <BarChart3 className="w-3.5 h-3.5" />
            Частка бюджету когорти та інтегральний бал
          </div>
          <div className="space-y-1.5 tabular-nums">
            {scores.map((s) => {
              const isD = s.edrpou === BASELINE_EDRPOU;
              return (
                <div key={s.edrpou} className="flex items-center gap-2 text-xs">
                  <span className={`w-28 truncate ${isD ? "font-bold text-brand-900" : "text-slate-700"}`}>
                    {s.shortName}
                  </span>
                  <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${isD ? "bg-brand-800" : "bg-slate-400"}`}
                      style={{ width: `${Math.max(4, s.compositeScore)}%` }}
                    />
                  </div>
                  <span className="w-12 text-right font-bold text-slate-800">{s.compositeScore} б.</span>
                  <span className="w-12 text-right text-slate-500">{fmtPct(s.marketSharePct)}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
