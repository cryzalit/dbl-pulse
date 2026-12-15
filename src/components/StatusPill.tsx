import { CheckCircle2, AlertTriangle, AlertOctagon, Clock, ShieldCheck } from "lucide-react";
import type { KpiStatus, TrustStatus } from "@/lib/types";

export function KpiStatusPill({ status }: { status: KpiStatus }) {
  const config: Record<
    KpiStatus,
    { label: string; cls: string; Icon: typeof CheckCircle2 }
  > = {
    НОРМА: {
      label: "Норма",
      cls: "bg-emerald-50 text-emerald-800 border-emerald-200",
      Icon: CheckCircle2,
    },
    УВАГА: {
      label: "Увага",
      cls: "bg-amber-50 text-amber-900 border-amber-300",
      Icon: AlertTriangle,
    },
    РИЗИК: {
      label: "Ризик",
      cls: "bg-rose-50 text-rose-800 border-rose-200",
      Icon: AlertOctagon,
    },
    НЕМАЄ_ДАНИХ: {
      label: "Очікує даних",
      cls: "bg-slate-100 text-slate-600 border-slate-200",
      Icon: Clock,
    },
  };

  const item = config[status] || config.НЕМАЄ_ДАНИХ;
  const Icon = item.Icon;

  return (
    <span
      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold border whitespace-nowrap ${item.cls}`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" />
      <span>{item.label}</span>
    </span>
  );
}

export function TrustBadge({ status }: { status?: TrustStatus }) {
  if (!status) {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200">
        <Clock className="w-3.5 h-3.5" />
        Очікує першого завантаження
      </span>
    );
  }

  const map: Record<TrustStatus, { label: string; cls: string }> = {
    ДАНИХ_ЗВІРЕНО: {
      label: "Звірено з бухгалтерією",
      cls: "bg-emerald-50 text-emerald-800 border-emerald-300",
    },
    РЕЄСТР_НСЗУ: {
      label: "Прямий реєстр data.gov.ua",
      cls: "bg-sky-50 text-sky-900 border-sky-200",
    },
    РОЗБІЖНІСТЬ_ЗВІРКИ: {
      label: "Розбіжність із актом",
      cls: "bg-amber-50 text-amber-900 border-amber-300",
    },
    ДЕМО_РЕЖИМ: {
      label: "Демо-зріз (тестові дані)",
      cls: "bg-violet-50 text-violet-900 border-violet-300",
    },
  };

  const item = map[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border whitespace-nowrap ${item.cls}`}
    >
      <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
      <span>{item.label}</span>
    </span>
  );
}
