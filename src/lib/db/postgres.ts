import postgres from "postgres";
import type { Db, Queryable, Row } from "./types";

/** Real Postgres / Supabase connection (server side only). */
export function createPostgresDb(url: string): Db {
  const sql = postgres(url, {
    max: 5,
    prepare: false, // required for the Supabase transaction pooler
    onnotice: () => {},
  });
  const wrap = (s: postgres.Sql | postgres.TransactionSql): Queryable => ({
    async query<T = Row>(text: string, params: unknown[] = []) {
      const rows = await s.unsafe(text, params as never[]);
      return rows as unknown as T[];
    },
    async exec(script: string) {
      await s.unsafe(script).simple();
    },
  });
  const base = wrap(sql);
  return {
    ...base,
    async transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
      return (await sql.begin((tx) => fn(wrap(tx)))) as T;
    },
    async close() {
      await sql.end();
    },
  };
}
