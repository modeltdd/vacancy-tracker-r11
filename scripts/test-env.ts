/**
 * Local TEST environment: embedded database + simulated accounts (โหมดทดสอบ). Never touches Supabase.
 *
 *   npm run test-env                 # http://127.0.0.1:3100   (Ctrl+C to stop)
 *   PORT=3200 npm run test-env
 *   npm run test-env:stop            # stop one started in the background
 *
 * - database: .data/test-env (PGlite, on this machine only)
 * - data: data/raw/source.xlsx when present, otherwise the synthetic sample
 * - NEVER resets or deletes data: migrations are additive, the same file is not imported twice,
 *   and a database that already holds other data is used as is.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createPgliteDb } from "../src/lib/db/pglite";
import { migrate } from "../src/lib/db/migrate";
import { importWorkbook } from "../src/lib/import/load";
import { parseWorkbook } from "../src/lib/import/workbook";
import { TEST_ACCOUNTS } from "../src/lib/auth/test-mode";
import { buildFixtureWorkbook } from "../tests/helpers/fixture";

const DB_DIR = ".data/test-env";
const DIST = ".next-test";
const PID_FILE = ".data/test-env.pid.json";
const port = process.env.MULTICA_PORT ?? process.env.PORT ?? "3100";
const source = "data/raw/source.xlsx";

const db = await createPgliteDb(DB_DIR);
try {
  const applied = await migrate(db);
  if (applied.length) console.log(`migrations applied: ${applied.join(", ")}`);

  const useReal = existsSync(source);
  const bytes = useReal ? await readFile(source) : await buildFixtureWorkbook();
  const wb = await parseWorkbook(useReal ? source : bytes);
  try {
    const r = await importWorkbook(db, wb, { filename: useReal ? path.basename(source) : "synthetic-sample.xlsx", fileBytes: bytes, importedBy: "test-env" });
    console.log(r.skipped ? "data: already imported (unchanged)" : `data: imported ${r.vacancies} vacancies from ${useReal ? source : "synthetic sample"}`);
  } catch (e) {
    console.log(`data: keeping existing data as is (${(e as Error).message})`);
  }

  // test accounts: insert if missing; never delete
  const provinces = await db.query<{ id: number; name: string }>(`select id, name from province order by name limit 2`);
  for (const a of TEST_ACCOUNTS) {
    if (!a.role) continue;
    await db.query(
      `insert into app_user (id, email, display_name, role) values ($1, $2, $3, $4) on conflict (id) do nothing`,
      [a.id, a.email, a.label, a.role]);
    if (a.provinceSlot !== undefined && provinces[a.provinceSlot]) {
      await db.query(
        `insert into user_scope (user_id, province_id) select $1, $2
         where not exists (select 1 from user_scope where user_id = $1)`,
        [a.id, provinces[a.provinceSlot].id]);
    }
  }
  const scopes = await db.query<{ email: string; scope: string | null }>(
    `select u.email, string_agg(coalesce(p.name, 'unit ' || s.unit_id), ', ') scope
     from app_user u left join user_scope s on s.user_id = u.id left join province p on p.id = s.province_id
     where u.email like '%@test.invalid' group by u.email order by u.email`);
  console.log("test accounts:");
  for (const s of scopes) console.log(`  ${s.email}: ${s.scope ?? "ทั้งหมด (admin)"}`);
  console.log("  noaccess@test.invalid: ล็อกอินได้แต่ไม่มีสิทธิ์ (ทดสอบ 403)");
} finally {
  await db.close();
}

const env = {
  ...process.env,
  APP_AUTH_MODE: "test",
  DATABASE_URL: `pglite:${DB_DIR}`,
  NEXT_PUBLIC_SUPABASE_URL: "",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "",
  NEXT_DIST_DIR: DIST,
};
const next = path.join("node_modules", "next", "dist", "bin", "next");
console.log("building…");
const build = spawnSync(process.execPath, [next, "build"], { env, stdio: "inherit" });
if (build.status !== 0) process.exit(build.status ?? 1);

console.log(`\nโหมดทดสอบ: http://127.0.0.1:${port}  (Ctrl+C เพื่อหยุด)`);
const server = spawn(process.execPath, [next, "start", "-H", "127.0.0.1", "-p", port], { env, stdio: "inherit" });
// record exactly which processes belong to this test environment (used by npm run test-env:stop)
writeFileSync(PID_FILE, JSON.stringify({ launcher: process.pid, server: server.pid, port, startedAt: new Date().toISOString() }));
const stop = () => server.kill();
server.on("exit", () => rmSync(PID_FILE, { force: true }));
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
server.on("exit", (code) => process.exit(code ?? 0));
