import Link from "next/link";
import { requirePageUser } from "@/lib/auth/page";
import { qualityReport } from "@/lib/quality/report";
import { listVacancies } from "@/lib/vacancy/service";
import { NoAccess } from "../no-access";
import { StaffHeader } from "../staff-header";

export const dynamic = "force-dynamic";

const card = "rounded-xl bg-white p-4 dark:bg-slate-900";

export default async function QualityPage() {
  const { db, user } = await requirePageUser();
  if (!user || user.role !== "admin") return <NoAccess message="รายงานนี้สำหรับผู้ดูแลระบบ" />;
  const q = await qualityReport(db);
  const review = await listVacancies(db, user, { flagged: true, limit: 1000 });

  return (
    <main className="mx-auto max-w-4xl space-y-6 px-6 py-10">
      <div>
        <StaffHeader email={user.email} role={user.role} />
        <h1 className="mt-2 text-xl font-semibold">รายงานนำเข้าและคุณภาพข้อมูล</h1>
        {q.batch && (
          <p className="text-sm text-slate-500">
            {q.batch.source_filename} · ชีต “{q.batch.sheet_name}” แถว {q.batch.first_row_no}–{q.batch.last_row_no} ·
            sha256 {q.batch.source_sha256.slice(0, 12)}…
          </p>
        )}
      </div>

      <section className={card}>
        <h2 className="font-semibold">กระทบยอด</h2>
        <ul className="mt-2 space-y-1 text-sm">
          <li>แถวต้นทาง <b>{q.sourceRows.total}</b> = รายการตำแหน่ง {q.sourceRows.vacancy} + มีข้อมูลแต่ไม่มีเลขตำแหน่ง (ข้อยกเว้น) {q.sourceRows.incomplete} + แถวว่าง {q.sourceRows.blank}</li>
          <li>รายการตำแหน่ง <b>{q.vacancies.total}</b> รายการ = ไม่มีธงรอตรวจ {q.vacancies.clean} + รอตรวจ {q.vacancies.reviewItems} (นับรหัสรายการไม่ซ้ำ)</li>
          <li>แถวรอตรวจที่ไม่ได้เป็นตำแหน่ง: {q.reviewRowsWithoutVacancy}</li>
          <li>แถวว่าง (เก็บไว้ ไม่สร้างตำแหน่ง): {q.blankRows.join(", ") || "-"}</li>
          {q.incompleteRows.map((r) => (
            <li key={r.sheet_row_no}>
              ไม่มีเลขตำแหน่ง แถว {r.sheet_row_no}: {Object.entries(r.columns).map(([k, v]) => `${k}=${v}`).join(" · ")}
            </li>
          ))}
        </ul>
      </section>

      <section className={card}>
        <h2 className="font-semibold">ธง (แยกจำนวนธงออกจากจำนวนรายการ)</h2>
        <table className="mt-2 w-full text-sm">
          <thead className="text-left text-slate-500">
            <tr><th className="py-1">ธง</th><th>ระดับ</th><th className="text-right">จำนวนธง</th><th className="text-right">แถวไม่ซ้ำ</th><th className="text-right">รายการตำแหน่งไม่ซ้ำ</th></tr>
          </thead>
          <tbody>
            {q.flags.map((f) => (
              <tr key={f.code} className="border-t border-slate-100 dark:border-slate-800">
                <td className="py-1">{f.label_th}</td>
                <td>{f.severity === "review" ? "รอตรวจ" : "ข้อมูล"}</td>
                <td className="text-right tabular-nums">{f.flags}</td>
                <td className="text-right tabular-nums">{f.rows}</td>
                <td className="text-right tabular-nums">{f.vacancies}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-3 text-sm">
          V/W ผิดชนิด: <b>{q.nonDate.cells}</b> เซลล์ (V {q.nonDate.V} + W {q.nonDate.W}) ใน <b>{q.nonDate.rows}</b> แถวไม่ซ้ำ ·
          เป็นธงระดับข้อมูล ไม่นับรวมในรายการรอตรวจ
        </p>
      </section>

      <section className={card}>
        <div className="flex items-baseline justify-between">
          <h2 className="font-semibold">รายการรอตรวจ ({review.length})</h2>
          <a href="/api/review-form" className="text-sm text-teal-700 underline dark:text-teal-400">ดาวน์โหลดแบบตอบสำหรับเจ้าของข้อมูล (.xlsx)</a>
        </div>
        <ul className="mt-2 divide-y divide-slate-100 text-sm dark:divide-slate-800">
          {review.map((v) => (
            <li key={v.id} className="flex justify-between py-1.5">
              <Link href={`/staff/vacancies/${v.id}`} className="text-teal-700 underline dark:text-teal-400">
                {v.position_no} · {v.unit_name ?? "ไม่ทราบหน่วย"}
              </Link>
              <span className="text-slate-500">{v.open_flags} ธง</span>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
