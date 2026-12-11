import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../src/lib/db";
import { importWorkbook, sha256 } from "../src/lib/import/load";
import { qualityReport } from "../src/lib/quality/report";
import { countByStep } from "../src/lib/vacancy/service";
import { dbWithFixture } from "./helpers/db";

let ctx: Awaited<ReturnType<typeof dbWithFixture>>;
let db: Db;

beforeAll(async () => {
  ctx = await dbWithFixture();
  db = ctx.db;
});
afterAll(() => db.close());

describe("import of the synthetic workbook", () => {
  it("keeps every sheet row and reconciles: vacancies = clean + flagged", () => {
    expect(ctx.result.sourceRows).toBe(12);
    expect(ctx.result.byKind).toEqual({ vacancy: 9, incomplete: 2, blank: 1 });
    expect(ctx.result.incompleteRows).toEqual([11, 12]);
    expect(ctx.result.blankRows).toEqual([13]);
    expect(ctx.result.vacancies).toBe(9);
    expect(ctx.result.vacanciesClean + ctx.result.vacanciesWithReviewFlag).toBe(9);
    expect(ctx.result.vacanciesWithReviewFlag).toBe(5);
  });

  it("flags exceptions from the data instead of dropping or merging rows", () => {
    expect(ctx.result.flagCounts).toEqual({
      unknown_unit: 3,
      duplicate_position_no: 2,
      nonnumeric_row_label: 1,
      conflicting_status: 1, // row 4: U = HROPS-completed while T is still an in-progress option
      dates_out_of_order: 1, // row 7: V after W
      no_position_no: 2, // row 11 (no B) and row 12 (only a Z note)
      non_date_value: 3, // cells: row 2 W, row 3 V + W
    });
  });

  it("does not merge duplicate position numbers", async () => {
    const rows = await db.query<{ n: number }>(`select count(*)::int n from vacancy where position_no = '900007'`);
    expect(rows[0].n).toBe(2);
  });

  it("stores raw A–Z cells exactly as read from the workbook, with sheet row numbers", async () => {
    const stored = await db.query<{ sheet_row_no: number; raw: unknown }>(
      `select sheet_row_no, raw from source_row order by sheet_row_no`);
    expect(stored.map((r) => r.sheet_row_no)).toEqual(ctx.wb.rows.map((r) => r.sheetRowNo));
    for (const r of ctx.wb.rows) {
      expect(stored.find((s) => s.sheet_row_no === r.sheetRowNo)!.raw).toEqual(r.raw);
    }
    const row3 = stored.find((s) => s.sheet_row_no === 8)!.raw as Record<string, { v: unknown }>;
    expect(row3.A.v).toBe("นอก");
    expect((stored.find((s) => s.sheet_row_no === 2)!.raw as Record<string, { f?: string }>).X.f).toBe("COUNTA(T2:W2)");
  });

  it("keeps non-date V/W as raw text and leaves the date columns empty", async () => {
    const [p] = await db.query<{ raw_w: string; effective_date: string | null }>(
      `select p.raw_w, p.effective_date from progress p join vacancy v on v.id = p.vacancy_id where v.position_no = '900001'`);
    expect(p).toEqual({ raw_w: "3 เดือน", effective_date: null });
    const [d] = await db.query(
      `select p.proposal_date::text, p.effective_date::text from progress p join vacancy v on v.id = p.vacancy_id
       where v.position_no = '900005'`);
    expect(d).toEqual({ proposal_date: "2026-10-05", effective_date: "2026-10-15" });
    const [bad] = await db.query(
      `select p.proposal_date, p.effective_date, p.raw_v, p.raw_w from progress p join vacancy v on v.id = p.vacancy_id
       where v.position_no = '900006'`);
    expect(bad).toEqual({ proposal_date: null, effective_date: null, raw_v: "20/11/2569", raw_w: "1/11/2569" });
  });

  it("counts per step option (no grouping) including 'no data'", async () => {
    const g = Object.fromEntries((await countByStep(db, null)).map((x) => [x.code, x.n]));
    expect(g).toEqual({ selection_exam: 4, recording_order_hrops: 1, hrops_recorded: 1, none: 3 });
  });

  it("keeps U as selected option + raw text; HROPS-completed in U does not change T", async () => {
    const [p] = await db.query(
      `select s.code step, d.code duration, d.kind, p.raw_t, p.raw_u from progress p join vacancy v on v.id = p.vacancy_id
       left join step s on s.id = p.step_id left join duration d on d.id = p.duration_id where v.position_no = '900003'`);
    expect(p).toEqual({
      step: "selection_exam", duration: "hrops_recorded", kind: "completed_status",
      raw_t: "อยู่ระหว่างกระบวนการสอบคัดเลือก", raw_u: "สรรหาบุคคลและบันทึกในระบบ HROPS แล้ว",
    });
  });

  it("leaves the source file unchanged (checksum)", async () => {
    expect(sha256(await readFile(ctx.file))).toBe(sha256(ctx.bytes));
    const [b] = await db.query<{ source_sha256: string }>(`select source_sha256 from import_batch`);
    expect(b.source_sha256).toBe(sha256(ctx.bytes));
  });

  it("re-importing the same file adds nothing", async () => {
    const counts = async () =>
      (await db.query(`select (select count(*)::int from import_batch) b, (select count(*)::int from source_row) s,
                              (select count(*)::int from vacancy) v, (select count(*)::int from progress) p,
                              (select count(*)::int from review_flag) f, (select count(*)::int from unit) u`))[0];
    const before = await counts();
    const again = await importWorkbook(db, ctx.wb, { filename: "fixture.xlsx", fileBytes: ctx.bytes });
    expect(again.skipped).toBe(true);
    expect(again.batchId).toBe(ctx.result.batchId);
    expect(again.vacancies).toBe(9);
    expect(await counts()).toEqual(before);
  });

  it("refuses a different file while data exists (needs --reset)", async () => {
    const other = Buffer.concat([ctx.bytes, Buffer.from("x")]);
    await expect(importWorkbook(db, ctx.wb, { filename: "other.xlsx", fileBytes: other })).rejects.toThrow(/--reset/);
  });
});

describe("data quality report", () => {
  it("separates flag counts from unique items and lists blank / incomplete rows", async () => {
    const q = await qualityReport(db);
    expect(q.sourceRows).toEqual({ total: 12, vacancy: 9, incomplete: 2, blank: 1 });
    expect(q.blankRows).toEqual([13]);
    expect(q.incompleteRows.map((r) => r.sheet_row_no)).toEqual([11, 12]);
    expect(q.incompleteRows[1].columns).toEqual({ Z: "หมายเหตุทดสอบ" });
    expect(q.vacancies).toEqual({ total: 9, reviewItems: 5, clean: 4 });
    expect(q.reviewRowsWithoutVacancy).toBe(2);
    expect(q.nonDate).toEqual({ V: 1, W: 2, cells: 3, rows: 2 });
    const dup = q.flags.find((f) => f.code === "duplicate_position_no")!;
    expect(dup).toMatchObject({ flags: 2, rows: 2, vacancies: 2 });
    const nd = q.flags.find((f) => f.code === "non_date_value")!;
    expect(nd).toMatchObject({ severity: "info", flags: 3, rows: 2, vacancies: 2 });
  });
});

describe("due-date status", () => {
  const statuses = async (asOf: string) =>
    Object.fromEntries(
      (await db.query<{ status: string; n: number }>(
        `select status, count(*)::int n from vacancy_due_status($1::date) group by 1`, [asOf])).map((r) => [r.status, r.n]),
    );

  it("reports 'ยังประเมินกำหนดไม่ได้' for every open vacancy while the rule is unconfirmed", async () => {
    expect(await statuses("2026-12-11")).toEqual({ unassessable: 9 });
    const labels = await db.query<{ status_th: string }>(
      `select distinct status_th from vacancy_due_status('2026-12-11') where status = 'unassessable'`);
    expect(labels).toEqual([{ status_th: "ยังประเมินกำหนดไม่ได้" }]);
  });

  it("computes due dates only after the owner confirms the rule", async () => {
    await db.query(`update due_rule set confirmed = true, start_date = '2026-10-01'`);
    try {
      // fixed date stays 2026-10-31; HROPS-completed and empty U stay unassessable; nothing is "closed"
      expect(await statuses("2026-12-11")).toEqual({ overdue: 1, on_track: 3, unassessable: 5 });
    } finally {
      await db.query(`update due_rule set confirmed = false, start_date = null`);
    }
  });
});

describe("direct database access with Supabase public roles", () => {
  it("RLS without policies returns nothing to anon/authenticated", async () => {
    await db.exec(`
      do $$ begin
        if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
      end $$;
      grant usage on schema public to anon;
      grant select, insert, update, delete on all tables in schema public to anon;
    `);
    const rows = await db.transaction(async (tx) => {
      await tx.query(`set local role anon`);
      const r = await tx.query<{ n: number }>(`select count(*)::int n from vacancy`);
      const u = await tx.query(`update progress set note = 'x' returning vacancy_id`);
      return { n: r[0].n, updated: u.length };
    });
    expect(rows).toEqual({ n: 0, updated: 0 });
  });
});
