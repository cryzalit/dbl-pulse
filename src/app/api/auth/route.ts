import { NextRequest, NextResponse } from "next/server";

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({ pin: "" }))) as { pin?: string };
  const pin = body.pin || "";
  const expected = process.env.ACCESS_PIN?.trim();
  if (!expected || pin === expected) {
    const res = NextResponse.json({ ok: true });
    res.cookies.set("dbl_pulse_pin", pin || "open", {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    });
    return res;
  }
  return NextResponse.json({ ok: false, error: "Невірний PIN-код доступу" }, { status: 401 });
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.delete("dbl_pulse_pin");
  return res;
}
