import { openDb } from "../src/lib/db";
import { printExceptionReport } from "./report-lib";

const asOf = process.argv[2];
const db = await openDb();
try {
  await printExceptionReport(db, asOf);
} finally {
  await db.close();
}
