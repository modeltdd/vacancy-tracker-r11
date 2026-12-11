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

let shared: Promise<Db> | null = null;

/** Process-wide connection for the Next.js server. */
export function getDb(): Promise<Db> {
  if (!shared) shared = openDb();
  return shared;
}
