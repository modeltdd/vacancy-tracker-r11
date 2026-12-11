import type { Db } from "../src/lib/db";
import { countByStepGroup, todayBangkok } from "../src/lib/vacancy/service";

/** Prints reconciliation + exception list to stdout (stays on this machine; contains real data). */
export async function printExceptionReport(db: Db, asOf = todayBangkok()) {
  const [batch] = await db.query<{ id: string; source_filename: string; source_sha256: string }>(
    `select id, source_filename, source_sha256 from import_batch order by imported_at desc limit 1`,
  );
  if (!batch) return console.log("no import batch yet");

  const kinds = await db.query<{ row_kind: string; n: number }>(
    `select row_kind, count(*)::int n from source_row where batch_id = $1 group by 1 order by 1`, [batch.id]);
  const [{ vacancies, flagged, clean }] = await db.query<{ vacancies: number; flagged: number; clean: number }>(
    `with f as (
       select distinct rf.vacancy_id from review_flag rf join flag_type ft on ft.code = rf.flag_type
       where ft.severity = 'review' and rf.vacancy_id is not null)
     select count(*)::int vacancies,
            count(*) filter (where v.id in (select vacancy_id from f))::int flagged,
            count(*) filter (where v.id not in (select vacancy_id from f))::int clean
     from vacancy v`);
  const flags = await db.query<{ flag_type: string; label_th: string; severity: string; rows: number }>(
    `select rf.flag_type, ft.label_th, ft.severity, count(distinct rf.source_row_id)::int rows
     from review_flag rf join flag_type ft on ft.code = rf.flag_type group by 1, 2, 3 order by 3 desc, 4 desc`);
  const due = await db.query<{ status_th: string; n: number }>(
    `select status_th, count(*)::int n from vacancy_due_status($1::date) group by 1 order by 1`, [asOf]);

  console.log(`\n=== รายงานนำเข้า: ${batch.source_filename} (sha256 ${batch.source_sha256.slice(0, 12)}…)`);
  console.log("แถวต้นทางตามประเภท:", Object.fromEntries(kinds.map((k) => [k.row_kind, k.n])));
  console.log(`ตำแหน่ง (vacancy) ${vacancies} = ปกติ ${clean} + ติดธงรอตรวจ ${flagged}`);
  console.log("\nธง (นับแถวต้นทาง):");
  for (const f of flags) console.log(`  [${f.severity}] ${f.label_th} (${f.flag_type}): ${f.rows}`);
  console.log("\nกลุ่มขั้นตอน:");
  for (const g of await countByStepGroup(db, null)) console.log(`  ${g.label}: ${g.n}`);
  console.log(`\nสถานะกำหนดเสร็จ ณ ${asOf}:`);
  for (const d of due) console.log(`  ${d.status_th}: ${d.n}`);

  const detail = await db.query<{ flag_type: string; sheet_row_no: number; position_no: string | null; detail: unknown }>(
    `select rf.flag_type, sr.sheet_row_no, v.position_no, rf.detail
     from review_flag rf join flag_type ft on ft.code = rf.flag_type
     join source_row sr on sr.id = rf.source_row_id left join vacancy v on v.id = rf.vacancy_id
     where ft.severity = 'review' order by rf.flag_type, sr.sheet_row_no`);
  console.log("\nรายการรอตรวจ (severity=review):");
  for (const d of detail) console.log(`  ${d.flag_type}\tแถว ${d.sheet_row_no}\t${d.position_no ?? "-"}\t${JSON.stringify(d.detail)}`);
}
