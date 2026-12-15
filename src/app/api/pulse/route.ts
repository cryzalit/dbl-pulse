import { NextResponse } from "next/server";
import { getStorageMode, readJsonState } from "@/lib/storage";
import type { ExecutivePulseReport } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  const pulse = await readJsonState<ExecutivePulseReport>("reports/latest_pulse.json");
  return NextResponse.json({
    ok: true,
    storageMode: getStorageMode(),
    pinEnabled: Boolean(process.env.ACCESS_PIN?.trim()),
    pulse,
  });
}
