import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePageUser } from "@/lib/auth/page";
import { AccessError, getVacancy } from "@/lib/vacancy/service";
import { NoAccess } from "../../no-access";

export const dynamic = "force-dynamic";

type Flag = { id: string; flag_type: string; label_th: string; severity: string; detail: Record<string, unknown>; status: string };

export default async function VacancyDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { db, user } = await requirePageUser();
  if (!user) return <NoAccess />;
  let v: Awaited<ReturnType<typeof getVacancy>>;
  try {
    v = await getVacancy(db, user, id);
  } catch (e) {
    if (e instanceof AccessError && e.status === 403) return <NoAccess message="รายการนี้อยู่นอกขอบเขตของคุณ" />;
    if (e instanceof AccessError) notFound();
    throw e;
  }
  const row = v as Record<string, unknown>;
  const flags = (v.flags as Flag[]) ?? [];
  const review = flags.filter((f) => f.severity === "review");
  const info = flags.filter((f) => f.severity === "info");
  const field = (label: string, value: unknown, raw?: unknown) => (
    <div className="grid grid-cols-3 gap-2 border-t border-slate-100 py-1.5 text-sm dark:border-slate-800">
      <dt className="text-slate-500">{label}</dt>
      <dd>{value == null || value === "" ? "—" : String(value)}</dd>
      <dd className="text-slate-500">{raw !== undefined ? `ค่าดิบ: ${raw == null ? "(ว่าง)" : String(raw)}` : ""}</dd>
    </div>
  );

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-6 py-10">
      <Link href="/staff" className="text-sm text-teal-700 underline dark:text-teal-400">← ภาพรวม</Link>
      <h1 className="text-xl font-semibold">ตำแหน่งเลขที่ {String(row.position_no ?? "—")}</h1>
      <p className="text-sm text-slate-500">ที่มา: ชีต “{String(row.sheet_name)}” แถว {String(row.sheet_row_no)}</p>

      {review.length > 0 && (
        <section className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
          <h2 className="font-semibold">รอตรวจ</h2>
          <ul className="mt-1 list-disc pl-5 text-sm">
            {review.map((f) => <li key={f.id}>{f.label_th} {f.status === "resolved" ? "(ปิดแล้ว)" : ""}</li>)}
          </ul>
        </section>
      )}
      {info.length > 0 && (
        <section className="rounded-xl border border-sky-300 bg-sky-50 p-4 text-sky-900 dark:border-sky-700 dark:bg-sky-950 dark:text-sky-100">
          <h2 className="font-semibold">คุณภาพข้อมูล (ไม่นับเป็นรายการรอตรวจ)</h2>
          <ul className="mt-1 list-disc pl-5 text-sm">
            {info.map((f) => (
              <li key={f.id}>
                {f.label_th}{f.detail.column ? ` · ช่อง ${String(f.detail.column)} = “${String(f.detail.value)}”` : ""}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="rounded-xl bg-white p-4 dark:bg-slate-900">
        <h2 className="mb-1 font-semibold">ข้อมูลตำแหน่ง</h2>
        <dl>
          {field("จังหวัด", row.province)}
          {field("ส่วนราชการ", row.unit_name)}
          {field("สายงาน", row.job_line)}
          {field("หนังสือ", row.letter_ref)}
        </dl>
      </section>

      <section className="rounded-xl bg-white p-4 dark:bg-slate-900">
        <h2 className="mb-1 font-semibold">ความคืบหน้า</h2>
        <dl>
          {field("ขั้นตอน (T)", row.step, row.raw_t)}
          {field("ระยะเวลา (U)", row.duration, row.raw_u)}
          {field("วันที่เสนอประกาศ/คำสั่ง (V)", row.proposal_date, row.raw_v)}
          {field("วันที่คำสั่งมีผล (W)", row.effective_date, row.raw_w)}
          {field("กำหนดเสร็จ", row.due_status_th)}
          {field("หมายเหตุ (Z)", row.note)}
        </dl>
        <p className="mt-3 text-xs text-slate-500">การแก้ไขผ่านหน้าจอจะทำใน REGI-6 (ตอนนี้แก้ได้ผ่าน API)</p>
      </section>
    </main>
  );
}
