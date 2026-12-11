import type { Db } from "../src/lib/db";
import { qualityReport } from "../src/lib/quality/report";
import { countByStep, dueSummary, todayBangkok } from "../src/lib/vacancy/service";

/** Prints reconciliation + data quality to stdout (stays on this machine; contains real data). */
export async function printExceptionReport(db: Db, asOf = todayBangkok()) {
  const q = await qualityReport(db);
  if (!q.batch) return console.log("no import batch yet");
  const b = q.batch;
  console.log(`\n=== รายงานนำเข้า: ${b.source_filename} ชีต "${b.sheet_name}" แถว ${b.first_row_no}–${b.last_row_no}`);
  console.log(`sha256 ${b.source_sha256}`);
  console.log(`\nแถวต้นทาง ${q.sourceRows.total} = รายการตำแหน่ง ${q.sourceRows.vacancy} + ข้อยกเว้นไม่มีเลขตำแหน่ง ${q.sourceRows.incomplete} + แถวว่าง ${q.sourceRows.blank}`);
  console.log(`  แถวว่าง (เก็บไว้ ไม่สร้างตำแหน่ง): ${q.blankRows.join(", ") || "-"}`);
  for (const r of q.incompleteRows) console.log(`  ไม่มีเลขตำแหน่ง แถว ${r.sheet_row_no}: ${JSON.stringify(r.columns)}`);
  console.log(`\nรายการตำแหน่ง ${q.vacancies.total} รายการ = ไม่มีธงรอตรวจ ${q.vacancies.clean} + รอตรวจ ${q.vacancies.reviewItems} (นับรหัสรายการไม่ซ้ำ)`);
  console.log(`แถวรอตรวจที่ไม่ใช่ตำแหน่ง: ${q.reviewRowsWithoutVacancy}`);
  console.log(`\nธง                                   ระดับ   จำนวนธง  แถวไม่ซ้ำ  รายการไม่ซ้ำ`);
  for (const f of q.flags) {
    console.log(`  ${f.code.padEnd(24)} ${f.severity.padEnd(7)} ${String(f.flags).padStart(7)} ${String(f.rows).padStart(10)} ${String(f.vacancies).padStart(13)}   ${f.label_th}`);
  }
  console.log(`\nV/W ผิดชนิด: เซลล์ ${q.nonDate.cells} (V ${q.nonDate.V} + W ${q.nonDate.W}) ใน ${q.nonDate.rows} แถวไม่ซ้ำ`);
  console.log("\nขั้นตอน (24 ตัวเลือกตามลำดับที่ยืนยัน · ยังไม่จัดกลุ่ม):");
  for (const g of await countByStep(db, null)) console.log(`  ${g.label}: ${g.n}`);
  const ds = await dueSummary(db, null, asOf);
  console.log(`\nเกินกำหนด: ${ds.ruleConfirmed ? ds.overdue : "ยังไม่ยืนยันเกณฑ์"} · ประเมินได้ ${ds.assessable} · ประเมินไม่ได้ ${ds.unassessable}`);
  const due = await db.query<{ status_th: string; n: number }>(
    `select status_th, count(*)::int n from vacancy_due_status($1::date) group by 1 order by 1`, [asOf]);
  console.log(`\nสถานะกำหนดเสร็จ ณ ${asOf}:`);
  for (const d of due) console.log(`  ${d.status_th}: ${d.n}`);
}
