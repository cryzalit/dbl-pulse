import { NextRequest, NextResponse } from "next/server";
import {
  finalizeExecutivePulse,
  syncContractsStep,
  syncPaymentsStep,
  syncReferralsStep,
} from "@/lib/nhsu-sync";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as { step?: string };
    const step = body.step || "all";

    if (step === "contracts") {
      const res = await syncContractsStep();
      return NextResponse.json({ ok: true, step, passport: res.passport });
    }
    if (step === "payments") {
      const res = await syncPaymentsStep();
      return NextResponse.json({ ok: true, step, passport: res.passport });
    }
    if (step === "referrals") {
      const res = await syncReferralsStep();
      return NextResponse.json({ ok: true, step, passport: res.passport });
    }
    if (step === "finalize") {
      const pulse = await finalizeExecutivePulse();
      return NextResponse.json({ ok: true, step, pulse });
    }

    await syncContractsStep();
    await syncPaymentsStep();
    await syncReferralsStep();
    const pulse = await finalizeExecutivePulse();
    return NextResponse.json({ ok: true, step: "all", pulse });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Помилка з'єднання з порталом відкритих даних data.gov.ua";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
