import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createPgliteDb } from "../../src/lib/db/pglite";
import { migrate } from "../../src/lib/db/migrate";
import { importWorkbook } from "../../src/lib/import/load";
import { parseWorkbook } from "../../src/lib/import/workbook";
import { buildFixtureWorkbook } from "./fixture";

export async function freshDb() {
  const db = await createPgliteDb();
  await migrate(db);
  return db;
}

/** Fresh in-memory DB with the synthetic fixture imported. Fixture file is written to the OS temp dir. */
export async function dbWithFixture() {
  const db = await freshDb();
  const bytes = await buildFixtureWorkbook();
  const dir = await mkdtemp(path.join(os.tmpdir(), "vt-fixture-"));
  const file = path.join(dir, "fixture.xlsx");
  await writeFile(file, bytes);
  const wb = await parseWorkbook(file);
  const result = await importWorkbook(db, wb, { filename: "fixture.xlsx", fileBytes: bytes });
  return { db, file, bytes, wb, result };
}
