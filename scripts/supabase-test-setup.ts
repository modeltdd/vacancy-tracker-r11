/**
 * Prepare a SEPARATE Supabase TEST project for the integration tests. Reads .env.local.
 *
 *   npm run supabase:test-setup
 *
 * Safety (checked with READ-ONLY queries BEFORE any migration or write):
 *   - SUPABASE_TARGET=test and SUPABASE_TEST_PROJECT_REF must match the project in both
 *     NEXT_PUBLIC_SUPABASE_URL and DATABASE_URL
 *   - the database must be empty or hold only this app's tables with the synthetic sample;
 *     otherwise the script stops and changes nothing (schema or data)
 *   - never resets or deletes anything: migrations are additive; data is imported only into an empty
 *     database and only the synthetic sample (no real data); existing users/scopes are kept
 *   - aborts if the database already holds data other than the synthetic sample
 */
import { createClient } from "@supabase/supabase-js";
import { openDb } from "../src/lib/db";
import { migrate } from "../src/lib/db/migrate";
import { importWorkbook } from "../src/lib/import/load";
import { parseWorkbook } from "../src/lib/import/workbook";
import { inspectTarget, SYNTHETIC_FILENAME, testTargetProblems } from "../src/lib/db/test-target-guard";
import { buildFixtureWorkbook, PROV_A, PROV_B } from "../tests/helpers/fixture";

const need = (k: string) => {
  const v = process.env[k];
  if (!v) throw new Error(`missing ${k} in .env.local (see README → ทดสอบกับ Supabase)`);
  return v;
};
const url = need("NEXT_PUBLIC_SUPABASE_URL");
const anon = need("NEXT_PUBLIC_SUPABASE_ANON_KEY");
if (need("DATABASE_URL").startsWith("pglite:")) throw new Error("DATABASE_URL must point to the Supabase test database");
const password = need("TEST_USERS_PASSWORD");
const accounts = [
  { env: "TEST_ADMIN_EMAIL", role: "admin", province: null },
  { env: "TEST_STAFF_A_EMAIL", role: "staff", province: PROV_A },
  { env: "TEST_STAFF_B_EMAIL", role: "staff", province: PROV_B },
] as const;

const pre = testTargetProblems(process.env, null);
if (pre.length) {
  console.error(`refusing to run (nothing changed):\n  - ${pre.join("\n  - ")}`);
  process.exit(2);
}
const db = await openDb();
try {
  const problems = testTargetProblems(process.env, await inspectTarget(db));
  if (problems.length) {
    console.error(`refusing to run (nothing changed):\n  - ${problems.join("\n  - ")}`);
    process.exitCode = 2;
    throw new Error("unsafe target");
  }
  const applied = await migrate(db);
  console.log(applied.length ? `migrations applied: ${applied.join(", ")}` : "schema up to date");

  const batches = await db.query<{ source_filename: string }>(`select source_filename from import_batch`);
  if (!batches.length) {
    const bytes = await buildFixtureWorkbook();
    const r = await importWorkbook(db, await parseWorkbook(bytes), { filename: SYNTHETIC_FILENAME, fileBytes: bytes, importedBy: "supabase-test-setup" });
    console.log(`imported synthetic sample: ${r.vacancies} vacancies`);
  } else {
    console.log("synthetic sample already present (unchanged)");
  }

  for (const a of accounts) {
    const email = need(a.env);
    const sb = createClient(url, anon, { auth: { persistSession: false } });
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error || !data.user) throw new Error(`cannot sign in ${a.env}: ${error?.message} — create the user in Supabase (Auto Confirm) first`);
    await db.query(
      `insert into app_user (id, email, display_name, role) values ($1, $2, $3, $4)
       on conflict (id) do update set email = excluded.email, role = excluded.role, active = true`,
      [data.user.id, email, `ทดสอบ ${a.role}`, a.role]);
    if (a.province) {
      await db.query(
        `insert into user_scope (user_id, province_id)
         select $1, p.id from province p where p.name = $2
         and not exists (select 1 from user_scope s where s.user_id = $1 and s.province_id = p.id)`,
        [data.user.id, a.province]);
    }
    await sb.auth.signOut();
    console.log(`ok: ${a.env} → ${a.role}${a.province ? ` (${a.province})` : ""}`);
  }
} finally {
  await db.close();
}
