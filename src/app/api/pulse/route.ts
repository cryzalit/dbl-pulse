import { NextResponse } from "next/server";
import { getStorageMode, readJsonState } from "@/lib/storage";
import type { ExecutivePulseReport } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  const raw = await readJsonState<ExecutivePulseReport>("reports/latest_pulse.json");
  const pulse =
    raw && raw.kpi1 && (raw.kpi1.paidUah > 0 || raw.kpi1.contractUah > 0) ? raw : null;
  return NextResponse.json({
    ok: true,
    storageMode: getStorageMode(),
    pinEnabled: Boolean(process.env.ACCESS_PIN?.trim()),
    pulse,
  });
}
