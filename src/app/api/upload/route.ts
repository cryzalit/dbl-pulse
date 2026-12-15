import { NextRequest, NextResponse } from "next/server";
import { parseAccountingAnchorBuffer, parsePowerBiCtBuffer } from "@/lib/excel-parsers";
import { finalizeExecutivePulse } from "@/lib/nhsu-sync";
import { readJsonState, writeJsonState } from "@/lib/storage";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const form = await req.formData();
    const kind = String(form.get("kind") || "");
    const file = form.get("file") as File | null;
    if (!file) {
      return NextResponse.json({ ok: false, error: "Файл не обрано." }, { status: 400 });
    }
    const buf = Buffer.from(await file.arrayBuffer());

    let summaryNote = "";
    if (kind === "accounting") {
      const anchor = parseAccountingAnchorBuffer(buf, file.name);
      await writeJsonState("inputs/anchor_control.json", anchor);
      summaryNote = `Бухгалтерський еталон оновлено: ${anchor.expectedPaidTotalUah.toLocaleString("uk-UA")} грн (${anchor.detailRowsSummed} рядків).`;
    } else if (kind === "powerbi_ct") {
      const ctPayload = parsePowerBiCtBuffer(buf, file.name);
      if (!ctPayload.rows.length) {
        return NextResponse.json(
          { ok: false, error: "У завантаженому файлі не знайдено жодної з 6 кластерних лікарень когорти." },
          { status: 400 }
        );
      }
      await writeJsonState("inputs/powerbi_ct.json", ctPayload);
      summaryNote = `Імпортовано показники КТ по ${ctPayload.rows.length} кластерних лікарнях із файлу «${file.name}».`;
    } else {
      return NextResponse.json({ ok: false, error: "Невідомий тип завантаження." }, { status: 400 });
    }

    const hasStaging = await readJsonState("staging/payments.json");
    const pulse = hasStaging ? await finalizeExecutivePulse() : null;
    return NextResponse.json({ ok: true, message: summaryNote, pulse });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Помилка читання Excel/CSV файлу";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
