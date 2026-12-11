/**
 * Usage: npm run db:import -- <path-to-xlsx> [--reset] [--by <name>]
 *
 * Reads the source workbook READ-ONLY, verifies its SHA-256 is unchanged after the import,
 * stores every sheet row in source_row and prints the reconciliation report.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { openDb } from "../src/lib/db";
import { migrate } from "../src/lib/db/migrate";
import { importWorkbook, resetImportedData, sha256 } from "../src/lib/import/load";
import { parseWorkbook } from "../src/lib/import/workbook";
import { printExceptionReport } from "./report-lib";

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--") && args[args.indexOf(a) - 1] !== "--by");
const reset = args.includes("--reset");
const by = args.includes("--by") ? args[args.indexOf("--by") + 1] : process.env.USERNAME ?? process.env.USER;
if (!file) {
  console.error("usage: npm run db:import -- <path-to-xlsx> [--reset]");
  process.exit(2);
}

const before = await readFile(file);
const shaBefore = sha256(before);
const wb = await parseWorkbook(file);

const db = await openDb();
try {
  await migrate(db);
  if (reset) await resetImportedData(db);
  const result = await importWorkbook(db, wb, { filename: path.basename(file), fileBytes: before, importedBy: by });
  const shaAfter = sha256(await readFile(file));
  console.log(`source sha256 before: ${shaBefore}`);
  console.log(`source sha256 after : ${shaAfter} ${shaBefore === shaAfter ? "(unchanged)" : "(CHANGED!)"}`);
  if (shaBefore !== shaAfter) process.exitCode = 1;
  if (result.skipped) console.log(`ไฟล์นี้ (sha256 เดิม) นำเข้าแล้วใน batch ${result.batchId} — ไม่เพิ่มข้อมูลซ้ำ`);
  console.log(JSON.stringify(result, null, 2));
  await printExceptionReport(db);
} finally {
  await db.close();
}
