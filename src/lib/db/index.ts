import type { Db } from "./types";

export type { Db, Queryable, Row } from "./types";

/**
 * DATABASE_URL forms:
 *   postgres://...           real Postgres / Supabase
 *   pglite:./.data/pglite    embedded Postgres on disk (local dev without a server)
 */
export async function openDb(url = process.env.DATABASE_URL): Promise<Db> {
  if (!url) throw new Error("DATABASE_URL is not set (see .env.example)");
  if (url.startsWith("pglite:")) {
    const { createPgliteDb } = await import("./pglite");
    const dir = url.slice("pglite:".length);
    return createPgliteDb(dir || undefined);
  }
  const { createPostgresDb } = await import("./postgres");
  return createPostgresDb(url);
}

/**
 * Process-wide connection for the Next.js server. Kept on globalThis because Next bundles pages and
 * route handlers separately (each bundle has its own module scope); an embedded PGlite database must
 * be opened exactly once per process or pages and APIs would see different copies of the data.
 */
const g = globalThis as typeof globalThis & { __vacancyTrackerDb?: Promise<Db> };

export function getDb(): Promise<Db> {
  if (!g.__vacancyTrackerDb) g.__vacancyTrackerDb = openDb();
  return g.__vacancyTrackerDb;
}
