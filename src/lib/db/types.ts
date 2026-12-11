export type Row = Record<string, unknown>;

export interface Queryable {
  query<T = Row>(text: string, params?: unknown[]): Promise<T[]>;
  /** Execute a multi-statement SQL script (no parameters). */
  exec(sql: string): Promise<void>;
}

export interface Db extends Queryable {
  /** Run fn inside a single transaction; rolls back if fn throws. */
  transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}
