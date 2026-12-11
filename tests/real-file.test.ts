/**
 * Acceptance checks against the REAL source workbook. The file is never committed;
 * point SOURCE_XLSX at a local copy to run:  SOURCE_XLSX=../data/source.xlsx npm test
 * Expected numbers below were measured from the file itself (not forced to match the design targets).
 */
import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../src/lib/db";
import { importWorkbook, sha256, type ImportResult } from "../src/lib/import/load";
import { parseWorkbook, type ParsedWorkbook } from "../src/lib/import/workbook";
import { countByStep } from "../src/lib/vacancy/service";
import { qualityReport } from "../src/lib/quality/report";
import { COLUMNS } from "../src/lib/import/workbook";
import { freshDb } from "./helpers/db";
import { readSheetXml } from "./helpers/xlsx-xml";
import { reviewFormRows } from "../src/lib/quality/review-form";
import { dueSummary } from "../src/lib/vacancy/service";

const file = process.env.SOURCE_XLSX;

describe.skipIf(!file)("real source workbook", () => {
  let db: Db;
  let wb: ParsedWorkbook;
  let result: ImportResult;
  let shaBefore: string;

  beforeAll(async () => {
    shaBefore = sha256(await readFile(file!));
    wb = await parseWorkbook(file!);
    db = await freshDb();
    result = await importWorkbook(db, wb, { filename: "source.xlsx", fileBytes: await readFile(file!) });
  });
  afterAll(() => db?.close());

  it("every sheet row is stored; 507 rows with a position number become vacancies", () => {
    expect(result.sourceRows).toBe(510); // sheet rows 2..511
    expect(result.byKind).toEqual({ vacancy: 507, incomplete: 2, blank: 1 });
    expect(result.vacancies).toBe(507);
    expect(result.vacanciesClean + result.vacanciesWithReviewFlag).toBe(507);
  });

  it("flag counts measured from the file", () => {
    expect(result.flagCounts).toEqual({
      unknown_unit: 14,
      duplicate_position_no: 2,
      conflicting_status: 1,
      no_position_no: 2,
      nonnumeric_row_label: 1,
      non_date_value: 352, // cells: V 43 + W 309
    });
    expect(result.vacanciesWithReviewFlag).toBe(15);
  });

  it("raw A–Z of every row equals the sheet XML read independently (no exceljs)", async () => {
    const xml = readSheetXml(file!, wb.sheetName);
    const stored = await db.query<{ sheet_row_no: number; raw: Record<string, { t: string; v: unknown; f?: string }> }>(
      `select sheet_row_no, raw from source_row order by sheet_row_no`);
    expect(stored).toHaveLength(510);
    let compared = 0;
    for (const { sheet_row_no: n, raw } of stored) {
      for (const col of COLUMNS) {
        const x = xml.get(`${col}${n}`);
        const r = raw[col];
        const xEmpty = !x || (x.value === null && x.formula === null);
        if (xEmpty) {
          expect(r, `${col}${n}`).toBeUndefined();
          continue;
        }
        compared++;
        expect(r, `${col}${n}`).toBeDefined();
        if (x!.formula !== null) {
          expect(r.t).toBe("formula");
          if (x!.formula) expect(r.f).toBe(x!.formula);
          else expect(r.f).toMatch(/^shared:/);
          expect(String(r.v)).toBe(x!.value);
        } else if (x!.type === "n") {
          expect(r).toEqual({ t: "number", v: Number(x!.value) });
        } else if (x!.type === "b") {
          expect(r).toEqual({ t: "boolean", v: x!.value === "1" });
        } else {
          expect(["string", "richtext"]).toContain(r.t);
          expect(r.v).toBe(x!.value);
        }
      }
    }
    expect(compared).toBeGreaterThan(10_000);
  });

  it("data quality report: unique items vs flags, V/W cells vs rows", async () => {
    const q = await qualityReport(db);
    expect(q.sourceRows).toEqual({ total: 510, vacancy: 507, incomplete: 2, blank: 1 });
    expect(q.blankRows).toEqual([511]);
    expect(q.incompleteRows.map((r) => r.sheet_row_no)).toEqual([509, 510]);
    expect(q.vacancies).toEqual({ total: 507, reviewItems: 15, clean: 492 });
    expect(q.reviewRowsWithoutVacancy).toBe(2);
    expect(q.nonDate).toEqual({ V: 43, W: 309, cells: 352, rows: 309 });
  });

  it("re-importing the same real file adds nothing", async () => {
    const before = await db.query(`select (select count(*)::int from source_row) s, (select count(*)::int from vacancy) v,
                                          (select count(*)::int from review_flag) f, (select count(*)::int from import_batch) b`);
    const again = await importWorkbook(db, await parseWorkbook(file!), { filename: "source.xlsx", fileBytes: await readFile(file!) });
    expect(again.skipped).toBe(true);
    const after = await db.query(`select (select count(*)::int from source_row) s, (select count(*)::int from vacancy) v,
                                         (select count(*)::int from review_flag) f, (select count(*)::int from import_batch) b`);
    expect(after).toEqual(before);
  });

  it("counts per step option (no grouping), measured from the file", async () => {
    const g = Object.fromEntries((await countByStep(db, null)).map((x) => [x.code, x.n]));
    expect(g).toEqual({
      selection_exam: 294, hrops_recorded: 40, receiving_transfer: 32, exam_list_published: 30,
      proposing_appointment_order: 25, proposing_ops_restructure: 16, sending_call_to_ops: 16,
      receiving_inbound_transfer: 14, ops_calling_candidates: 13, merge_higher_plan68: 3,
      proposing_inbound_transfer_order: 2, proposing_transfer_order: 2, appointing_exam_committee: 1,
      cannot_recruit: 1, merge_change_line: 1, proposing_committee_order: 1, proposing_exam_announcement: 1,
      recording_order_hrops: 1, none: 14,
    });
    expect(Object.values(g).reduce((a, b) => a + b, 0)).toBe(507);
  });

  it("all Sheet5 dropdown options exist in the master tables", async () => {
    const steps = (await db.query<{ label: string }>(`select label from step order by sort_order`)).map((r) => r.label);
    const durations = (await db.query<{ label: string }>(`select label from duration order by sort_order`)).map((r) => r.label);
    // same text AND same order as the source dropdown lists
    expect(steps).toEqual(wb.sheet5.steps);
    expect(durations).toEqual(wb.sheet5.durations);
  });

  it("no overdue items while the due rule is unconfirmed", async () => {
    const rows = await db.query<{ status: string; n: number }>(
      `select status, count(*)::int n from vacancy_due_status('2026-11-26') group by 1 order by 1`);
    expect(Object.fromEntries(rows.map((r) => [r.status, r.n]))).toEqual({ unassessable: 507 });
  });

  it("review answer form covers every open flag (372 rows) and due summary is 'ยังไม่ยืนยันเกณฑ์'", async () => {
    const rows = await reviewFormRows(db);
    expect(rows).toHaveLength(372); // 2 no-B + 2 dup + 1 "นอก" + 14 unit + 1 T/U + 352 V/W cells
    const dupNo = rows.find((r) => r.issue === "เลขตำแหน่งซ้ำ")!.positionNo; // read from data, never hard-coded
    expect(rows.filter((r) => r.positionNo === dupNo)).toHaveLength(5); // dup ×2, "นอก", unknown unit ×2
    expect(await dueSummary(db, null, "2026-11-26")).toMatchObject({ ruleConfirmed: false, overdue: null, unassessable: 507 });
  });

  it("source file checksum unchanged", async () => {
    expect(sha256(await readFile(file!))).toBe(shaBefore);
  });
});
