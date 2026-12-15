"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Activity, Lock, ArrowRight } from "lucide-react";

export default function LoginPage() {
  const [pin, setPin] = useState("");
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setLoading(true);
    try {
      const r = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin }),
      });
      if (r.ok) {
        router.push("/");
        router.refresh();
      } else {
        setErr("Невірний код доступу. Перевірте PIN та спробуйте ще раз.");
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-[#F4F7FA] p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-lg border border-slate-200/90 overflow-hidden">
        <div className="bg-brand-900 px-7 py-6 text-white">
          <div className="flex items-center gap-3 mb-2">
            <div className="w-10 h-10 rounded-xl bg-sky-400/15 border border-sky-400/30 flex items-center justify-center">
              <Activity className="w-5 h-5 text-sky-300" />
            </div>
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-sky-300">
                ДБЛ Пульс
              </div>
              <h1 className="text-lg font-bold leading-snug">
                КНП «Долинська багатопрофільна лікарня»
              </h1>
            </div>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">
            Аналітична панель стратегічного моніторингу ПМГ на фоні ТОП-5 кластерних лікарень Івано-Франківської області
          </p>
        </div>

        <form onSubmit={submit} className="p-7">
          <label className="block text-sm font-semibold text-slate-800 mb-2">
            Код доступу для керівництва
          </label>
          <div className="relative mb-4">
            <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="password"
              inputMode="numeric"
              autoFocus
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              placeholder="Введіть PIN-код"
              className="w-full pl-10 pr-4 py-2.5 border border-slate-300 rounded-xl text-base text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-600 focus:border-brand-600 transition"
              required
            />
          </div>

          {err && (
            <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800 font-medium">
              {err}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full inline-flex items-center justify-center gap-2 bg-brand-800 hover:bg-brand-700 disabled:opacity-60 text-white text-sm font-semibold py-3 rounded-xl shadow-sm transition"
          >
            <span>{loading ? "Перевірка..." : "Відкрити панель керівника"}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>
      </div>
    </main>
  );
}
