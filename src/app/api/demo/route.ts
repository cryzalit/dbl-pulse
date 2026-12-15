import { NextResponse } from "next/server";
import { buildDemoPulseReport } from "@/lib/demo-data";

export const dynamic = "force-dynamic";

export async function POST() {
  const pulse = buildDemoPulseReport();
  return NextResponse.json({ ok: true, pulse });
}
