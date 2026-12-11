import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../src/lib/db";
import { classifyRows } from "../src/lib/import/classify";
import { loadMasterLabels } from "../src/lib/import/load";
import { optionKey, progressWarnings } from "../src/lib/vacancy/consistency";
import { freshDb } from "./helpers/db";

/** The 24 step options in the order of the source Sheet5 list (confirmed by the owner 2026-12-11). */
export const CONFIRMED_STEPS = [
  "ไม่สามารถสรรหาบุคคลได้",
  "สรรหาบุคคลและบันทึกในระบบ HROPS แล้ว",
  "ยังไม่เริ่มกระบวนการสรรหา",
  "อยู่ระหว่างบันทึกคำสั่งในระบบ HROPS",
  "อยู่ระหว่างเสนอคำสั่งบรรจุ",
  "อยู่ระหว่างเสนอคำสั่งแต่งตั้ง",
  "อยู่ระหว่างเสนอคำสั่งเลื่อนระดับ",
  "อยู่ระหว่างเสนอคำสั่งย้าย",
  "อยู่ระหว่างเสนอคำสั่งรับโอน",
  "อยู่ระหว่างกระบวนการรับย้าย",
  "อยู่ระหว่างกระบวนการรับโอน",
  "อยู่ระหว่างกระบวนการสอบคัดเลือก",
  "อยู่ระหว่างแต่งตั้งคณะกรรมการสอบคัดเลือก",
  "อยู่ระหว่างเสนอคำสั่งแต่งตั้งคณะกรรมการสอบคัดเลือก",
  "อยู่ระหว่างเสนอประกาศสอบคัดเลือก",
  "ขึ้นบัญชีสอบคัดเลือกแล้ว",
  "อยู่ระหว่างยุบเพื่อกำหนดตำแหน่งสูงขึ้น (ผ่านแผนปี 68 แล้วเท่านั้น)",
  "อยู่ระหว่างยุบเพื่อกำหนดตำแหน่งเปลี่ยนสายงาน",
  "อยู่ระหว่างส่งหนังสือเรียกบรรจุผู้สอบแข่งขันไป สป.",
  "อยู่ระหว่าง สป.เรียกบรรจุผู้สอบแข่งขัน",
  "อยู่ระหว่างเสนอ สป. เพื่อปรับปรุงกำหนดตำแหน่ง/ตัดโอน",
  "อยู่ระหว่างยุบเพื่อกำหนดตำแหน่งสูงขึ้น (กำลังจัดทำแผนปี 69)",
  "อยู่ระหว่างส่งประเมินผลงาน/แก้ไขผลงาน",
  "อยู่ระหว่างกระบวนการคัดเลือก(เพื่อเลื่อน)",
];

let db: Db;
beforeAll(async () => {
  db = await freshDb();
});
afterAll(() => db.close());

describe("step options (T)", () => {
  it("24 options, confirmed text and order, stable unique codes separate from the text", async () => {
    const rows = await db.query<{ id: number; code: string; label: string; sort_order: number }>(
      `select id, code, label, sort_order from step order by sort_order`);
    expect(rows.map((r) => r.label)).toEqual(CONFIRMED_STEPS);
    expect(rows.map((r) => r.sort_order)).toEqual(CONFIRMED_STEPS.map((_, i) => i + 1));
    expect(new Set(rows.map((r) => r.code)).size).toBe(24);
    expect(rows.every((r) => /^[a-z0-9_]+$/.test(r.code))).toBe(true);
    expect(rows.find((r) => r.label === "สรรหาบุคคลและบันทึกในระบบ HROPS แล้ว")!.code).toBe("hrops_recorded");
  });

  it("no grouping and no sequence rule exist", async () => {
    const t = await db.query(`select 1 from information_schema.tables where table_name = 'step_group'`);
    const c = await db.query(`select 1 from information_schema.columns where table_name = 'step' and column_name = 'group_id'`);
    expect(t).toEqual([]);
    expect(c).toEqual([]);
  });

  it("matches source text ignoring repeated whitespace; keeps the raw text", async () => {
    const master = await loadMasterLabels(db);
    const [r] = classifyRows(
      [{ sheetRowNo: 2, raw: { B: { t: "number", v: 1 }, T: { t: "string", v: "อยู่ระหว่าง  สป.เรียกบรรจุผู้สอบแข่งขัน " }, U: { t: "string", v: "3  เดือน" } } }],
      master,
    );
    expect(r.flags.filter((f) => f.code === "unknown_step" || f.code === "unknown_duration")).toEqual([]);
    expect(r.vacancy!.progress.stepId).toBe(master.steps.get(optionKey("อยู่ระหว่าง สป.เรียกบรรจุผู้สอบแข่งขัน"))!.id);
    expect(r.vacancy!.progress.rawT).toBe("อยู่ระหว่าง  สป.เรียกบรรจุผู้สอบแข่งขัน ");
    expect(r.vacancy!.progress.rawU).toBe("3  เดือน");
  });
});

describe("duration options (U)", () => {
  it("6 options typed as completed status / fixed date 31 Oct 2569 / months", async () => {
    const rows = await db.query(
      `select label, code, kind, months, fixed_due::text from duration order by sort_order`);
    expect(rows).toEqual([
      { label: "สรรหาบุคคลและบันทึกในระบบ HROPS แล้ว", code: "hrops_recorded", kind: "completed_status", months: null, fixed_due: null },
      { label: "ภายใน 31 ตุลาคม 2569", code: "by_2569_10_31", kind: "fixed_date", months: null, fixed_due: "2026-10-31" },
      { label: "3 เดือน", code: "months_3", kind: "months", months: 3, fixed_due: null },
      { label: "6 เดือน", code: "months_6", kind: "months", months: 6, fixed_due: null },
      { label: "9 เดือน", code: "months_9", kind: "months", months: 9, fixed_due: null },
      { label: "1 ปี", code: "months_12", kind: "months", months: 12, fixed_due: null },
    ]);
  });

  it("31 ต.ค. 2569 is pinned: changing its year, date or label is rejected", async () => {
    for (const sql of [
      `update duration set fixed_due = '2027-10-31' where code = 'by_2569_10_31'`,
      `update duration set fixed_due = '2026-10-30' where code = 'by_2569_10_31'`,
      `update duration set label = 'ภายใน 31 ตุลาคม 2570' where code = 'by_2569_10_31'`,
      `update duration set kind = 'fixed_date', months = null, fixed_due = '2026-10-31' where code = 'months_3'`,
    ]) {
      await expect(db.query(sql), sql).rejects.toThrow();
    }
    const [d] = await db.query(`select fixed_due::text, label from duration where code = 'by_2569_10_31'`);
    expect(d).toEqual({ fixed_due: "2026-10-31", label: "ภายใน 31 ตุลาคม 2569" });
  });

  it("the database rejects an inconsistent duration definition", async () => {
    await expect(db.query(`update duration set fixed_due = '2027-10-31' where code = 'months_3'`)).rejects.toThrow();
    await expect(db.query(`update duration set months = 4 where code = 'months_3'`)).rejects.toThrow();
  });
});

describe("T/U consistency warnings", () => {
  const exam = { code: "selection_exam", label: "อยู่ระหว่างกระบวนการสอบคัดเลือก" };
  const done = { code: "hrops_recorded", label: "สรรหาบุคคลและบันทึกในระบบ HROPS แล้ว" };
  const uDone = { code: "hrops_recorded", label: done.label, kind: "completed_status" as const };
  const u3 = { code: "months_3", label: "3 เดือน", kind: "months" as const };

  it("warns when U says completed but T is another option", () => {
    expect(progressWarnings(exam, uDone).map((w) => w.code)).toEqual(["duration_completed_step_not_completed"]);
    expect(progressWarnings({ code: "cannot_recruit", label: "ไม่สามารถสรรหาบุคคลได้" }, uDone)).toHaveLength(1);
  });
  it("no warning for consistent or incomplete pairs", () => {
    expect(progressWarnings(done, uDone)).toEqual([]);
    expect(progressWarnings(exam, u3)).toEqual([]);
    expect(progressWarnings(null, uDone)).toEqual([]);
    expect(progressWarnings(exam, null)).toEqual([]);
  });
});
