/** npm run review:export -- <out.xlsx>   (contains real data — keep it outside the repo or in data/private/) */
import { writeFile } from "node:fs/promises";
import { openDb } from "../src/lib/db";
import { buildReviewFormXlsx, reviewFormRows } from "../src/lib/quality/review-form";

const out = process.argv[2];
if (!out) {
  console.error("usage: npm run review:export -- <out.xlsx>");
  process.exit(2);
}
const db = await openDb();
try {
  const rows = await reviewFormRows(db);
  await writeFile(out, await buildReviewFormXlsx(db));
  const by: Record<string, number> = {};
  for (const r of rows) by[r.issue] = (by[r.issue] ?? 0) + 1;
  console.log(`wrote ${out}: ${rows.length} rows`, by);
} finally {
  await db.close();
}
