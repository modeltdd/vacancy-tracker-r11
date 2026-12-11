import ExcelJS from "exceljs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../src/lib/db";
import { buildReviewFormXlsx, REVIEW_FORM_HEADERS, reviewFormRows } from "../src/lib/quality/review-form";
import { thaiDate } from "../src/lib/thai-date";
import { dueSummary } from "../src/lib/vacancy/service";
import { dbWithFixture } from "./helpers/db";

let db: Db;
beforeAll(async () => {
  ({ db } = await dbWithFixture());
});
afterAll(() => db.close());

describe("due summary", () => {
  it("unconfirmed rule: overdue is null (shown as ยังไม่ยืนยันเกณฑ์), nothing assessable", async () => {
    expect(await dueSummary(db, null, "2026-12-11")).toEqual({
      ruleConfirmed: false, total: 9, assessable: 0, unassessable: 9, overdue: null, onTrack: null,
    });
  });
  it("after confirmation the counts split into assessable / unassessable", async () => {
    await db.query(`update due_rule set confirmed = true, start_date = '2026-10-01'`);
    try {
      expect(await dueSummary(db, null, "2026-12-11")).toEqual({
        ruleConfirmed: true, total: 9, assessable: 4, unassessable: 5, overdue: 1, onTrack: 3,
      });
    } finally {
      await db.query(`update due_rule set confirmed = false, start_date = null`);
    }
  });
});

describe("review answer form", () => {
  it("one row per field to confirm, original value shown, answer columns empty", async () => {
    const rows = await reviewFormRows(db);
    const by: Record<string, number> = {};
    for (const r of rows) by[r.issue] = (by[r.issue] ?? 0) + 1;
    expect(rows).toHaveLength(13); // 2 no-B + 2 dup + 1 label + 3 unit + 1 T/U + 1 V>W + 3 V/W cells
    expect(rows.find((r) => r.original === "นอก")).toMatchObject({ sheetRow: "เขต / 8", field: "A ลำดับ" });
    expect(rows.filter((r) => r.field === "B เลขที่ตำแหน่ง").length).toBe(4); // 2 rows without B + 2 duplicates
    expect(rows.find((r) => r.field.startsWith("T "))!.original).toContain("U=สรรหาบุคคลและบันทึกในระบบ HROPS แล้ว");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await buildReviewFormXlsx(db)) as unknown as ArrayBuffer);
    const ws = wb.getWorksheet("ข้อมูลรอตรวจ")!;
    expect((ws.getRow(1).values as unknown[]).slice(1)).toEqual(REVIEW_FORM_HEADERS);
    expect(ws.rowCount).toBe(rows.length + 1);
    expect([7, 8, 9].map((c) => ws.getRow(2).getCell(c).value)).toEqual(["", "", ""]);
  });
});

describe("thai date display", () => {
  it("converts ISO to พ.ศ. for display only", () => {
    expect(thaiDate("2026-10-31")).toBe("31 ต.ค. 2569");
    expect(thaiDate(null)).toBe("");
  });
});
