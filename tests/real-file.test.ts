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
import { countByStepGroup } from "../src/lib/vacancy/service";
import { freshDb } from "./helpers/db";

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
      non_date_value: 309,
    });
    expect(result.vacanciesWithReviewFlag).toBe(15);
  });

  it("raw A–Z of 20 random rows equals the workbook", async () => {
    let seed = 2570;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    const sample = new Set<number>();
    while (sample.size < 20) sample.add(wb.rows[Math.floor(rnd() * wb.rows.length)].sheetRowNo);
    // also re-read the file independently so the comparison is not against the same in-memory object
    const fresh = await parseWorkbook(file!);
    for (const n of sample) {
      const [s] = await db.query<{ raw: unknown }>(`select raw from source_row where sheet_row_no = $1`, [n]);
      expect(s.raw).toEqual(fresh.rows.find((r) => r.sheetRowNo === n)!.raw);
    }
  });

  it("step groups", async () => {
    const g = Object.fromEntries((await countByStepGroup(db, null)).map((x) => [x.code, x.n]));
    expect(g).toEqual({ prep: 20, recruit: 343, listing: 59, order: 30, done: 40, failed: 1, none: 14 });
  });

  it("all Sheet5 dropdown options exist in the master tables", async () => {
    const steps = (await db.query<{ label: string }>(`select label from step`)).map((r) => r.label);
    const durations = (await db.query<{ label: string }>(`select label from duration`)).map((r) => r.label);
    expect(wb.sheet5.steps.sort()).toEqual(steps.sort());
    expect(wb.sheet5.durations.sort()).toEqual(durations.sort());
  });

  it("no overdue items while the due rule is unconfirmed", async () => {
    const rows = await db.query<{ status: string; n: number }>(
      `select status, count(*)::int n from vacancy_due_status('2026-11-26') group by 1 order by 1`);
    expect(Object.fromEntries(rows.map((r) => [r.status, r.n]))).toEqual({ closed: 41, unassessable: 466 });
  });

  it("source file checksum unchanged", async () => {
    expect(sha256(await readFile(file!))).toBe(shaBefore);
  });
});
