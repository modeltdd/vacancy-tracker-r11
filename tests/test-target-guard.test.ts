import { describe, expect, it } from "vitest";
import type { Db } from "../src/lib/db";
import { createPgliteDb } from "../src/lib/db/pglite";
import { inspectTarget, refFromDatabaseUrl, refFromSupabaseUrl, testTargetProblems } from "../src/lib/db/test-target-guard";
import { importWorkbook } from "../src/lib/import/load";
import { parseWorkbook } from "../src/lib/import/workbook";
import { freshDb } from "./helpers/db";
import { buildFixtureWorkbook } from "./helpers/fixture";

const REF = "abcdefghijklmnopqrst";
const env = {
  SUPABASE_TARGET: "test",
  SUPABASE_TEST_PROJECT_REF: REF,
  NEXT_PUBLIC_SUPABASE_URL: `https://${REF}.supabase.co`,
  DATABASE_URL: `postgresql://postgres.${REF}:pw@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres`,
};

/** Full snapshot of schema + row counts, to prove the guard changes nothing. */
async function snapshot(db: Db) {
  const cols = await db.query(
    `select table_name, column_name, data_type from information_schema.columns where table_schema = 'public' order by 1, 2`);
  const cons = await db.query(
    `select conname, pg_get_constraintdef(oid) def from pg_constraint where connamespace = 'public'::regnamespace order by 1`);
  const tables = (await db.query<{ t: string }>(
    `select table_name t from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1`)).map((r) => r.t);
  const counts: Record<string, number> = {};
  for (const t of tables) counts[t] = (await db.query<{ n: number }>(`select count(*)::int n from "${t}"`))[0].n;
  return { cols, cons, counts };
}

async function importAs(db: Db, filename: string) {
  const bytes = await buildFixtureWorkbook();
  await importWorkbook(db, await parseWorkbook(bytes), { filename, fileBytes: bytes });
}

describe("project ref parsing", () => {
  it("reads the ref from the API URL and from pooler / direct DB URLs", () => {
    expect(refFromSupabaseUrl(`https://${REF}.supabase.co`)).toBe(REF);
    expect(refFromDatabaseUrl(env.DATABASE_URL)).toBe(REF);
    expect(refFromDatabaseUrl(`postgresql://postgres:pw@db.${REF}.supabase.co:5432/postgres`)).toBe(REF);
    expect(refFromDatabaseUrl("pglite:.data/x")).toBeNull();
  });
});

describe("test target guard", () => {
  it("refuses without explicit intent or when Auth and DB point to different projects", () => {
    expect(testTargetProblems({ ...env, SUPABASE_TARGET: "" }, null)).not.toEqual([]);
    expect(testTargetProblems({ ...env, SUPABASE_TEST_PROJECT_REF: "" }, null)).not.toEqual([]);
    expect(testTargetProblems({ ...env, NEXT_PUBLIC_SUPABASE_URL: "https://zzzzzzzzzzzzzzzzzzzz.supabase.co" }, null)).not.toEqual([]);
    expect(testTargetProblems({ ...env, DATABASE_URL: "postgresql://postgres.zzzzzzzzzzzzzzzzzzzz:pw@x.pooler.supabase.com:5432/postgres" }, null)).not.toEqual([]);
    expect(testTargetProblems(env, null)).toEqual([]);
  });

  it("passes an empty database and one holding only the synthetic sample", async () => {
    const empty = await createPgliteDb();
    expect(testTargetProblems(env, await inspectTarget(empty))).toEqual([]);
    await empty.close();
    const synth = await freshDb();
    await importAs(synth, "synthetic-sample.xlsx");
    expect(testTargetProblems(env, await inspectTarget(synth))).toEqual([]);
    await synth.close();
  });

  it("refuses a database with other imported data and changes NOTHING (schema or rows)", async () => {
    const db = await freshDb();
    await importAs(db, "source.xlsx"); // stands in for a database holding real data
    const before = await snapshot(db);
    const problems = testTargetProblems(env, await inspectTarget(db));
    expect(problems.join()).toMatch(/other than the synthetic sample/);
    expect(await snapshot(db)).toEqual(before);
    await db.close();
  });

  it("refuses a database that belongs to something else", async () => {
    const db = await createPgliteDb();
    await db.exec(`create table customers (id int)`);
    const before = await snapshot(db);
    expect(testTargetProblems(env, await inspectTarget(db)).join()).toMatch(/not this app's: customers/);
    expect(await snapshot(db)).toEqual(before);
    await db.close();
  });
});
