import type { Queryable } from "./types";

/**
 * Safety gate for scripts that WRITE to a Supabase TEST project (supabase:test-setup).
 * Runs read-only queries only; the caller must not migrate or write anything unless it passes.
 *
 * Passes only when:
 *   - SUPABASE_TARGET=test (stated intent), and
 *   - SUPABASE_TEST_PROJECT_REF is set and equals the project ref in BOTH NEXT_PUBLIC_SUPABASE_URL
 *     and DATABASE_URL (so the Auth project and the database are the same, named test project), and
 *   - the database is empty, or holds only this app's tables with nothing but the synthetic sample.
 */
export const APP_TABLES = [
  "app_user", "change_log", "due_rule", "duration", "flag_type", "import_batch", "job_line", "letter_ref",
  "progress", "province", "review_flag", "schema_migrations", "source_row", "step", "step_group",
  "system_condition", "unit", "user_scope", "vacancy", "vacancy_cause",
];
export const SYNTHETIC_FILENAME = "synthetic-sample.xlsx";

export function refFromSupabaseUrl(url: string | undefined): string | null {
  return /^https:\/\/([a-z0-9]{10,})\.supabase\.co\/?$/i.exec(url ?? "")?.[1]?.toLowerCase() ?? null;
}

/** Pooler user "postgres.<ref>" or direct host "db.<ref>.supabase.co". */
export function refFromDatabaseUrl(url: string | undefined): string | null {
  const s = url ?? "";
  const pooler = /^postgres(?:ql)?:\/\/postgres\.([a-z0-9]{10,})[:@]/i.exec(s)?.[1];
  const direct = /@db\.([a-z0-9]{10,})\.supabase\.co[:/]/i.exec(s)?.[1];
  return (pooler ?? direct)?.toLowerCase() ?? null;
}

export interface TargetInspection {
  publicTables: string[];
  batches: string[] | null; // null when import_batch does not exist
  vacancies: number | null;
}

export async function inspectTarget(db: Queryable): Promise<TargetInspection> {
  const publicTables = (await db.query<{ t: string }>(
    `select table_name t from information_schema.tables where table_schema = 'public' order by 1`)).map((r) => r.t);
  const batches = publicTables.includes("import_batch")
    ? (await db.query<{ f: string }>(`select source_filename f from import_batch`)).map((r) => r.f)
    : null;
  const vacancies = publicTables.includes("vacancy")
    ? (await db.query<{ n: number }>(`select count(*)::int n from vacancy`))[0].n
    : null;
  return { publicTables, batches, vacancies };
}

export function testTargetProblems(env: Record<string, string | undefined>, t: TargetInspection | null): string[] {
  const p: string[] = [];
  if (env.SUPABASE_TARGET !== "test") p.push("SUPABASE_TARGET is not 'test'");
  const want = (env.SUPABASE_TEST_PROJECT_REF ?? "").trim().toLowerCase();
  if (!want) p.push("SUPABASE_TEST_PROJECT_REF is not set (the ref of the TEST project)");
  const fromUrl = refFromSupabaseUrl(env.NEXT_PUBLIC_SUPABASE_URL);
  const fromDb = refFromDatabaseUrl(env.DATABASE_URL);
  if (want && fromUrl !== want) p.push(`NEXT_PUBLIC_SUPABASE_URL is not project ${want}`);
  if (want && fromDb !== want) p.push(`DATABASE_URL is not project ${want}`);
  if (t) {
    const foreign = t.publicTables.filter((x) => !APP_TABLES.includes(x));
    if (foreign.length) p.push(`database has tables that are not this app's: ${foreign.join(", ")}`);
    if (t.batches?.some((f) => f !== SYNTHETIC_FILENAME)) p.push("database holds imported data other than the synthetic sample");
    if (t.vacancies && (!t.batches || t.batches.length === 0)) p.push("database has vacancies without a known import batch");
  }
  return p;
}
