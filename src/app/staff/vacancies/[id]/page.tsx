import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePageUser } from "@/lib/auth/page";
import { AccessError, getVacancy, masterOptions } from "@/lib/vacancy/service";
import { NoAccess } from "../../no-access";
import { StaffHeader } from "../../staff-header";
import { ProgressForm } from "./progress-form";
import { thaiDate } from "@/lib/thai-date";

export const dynamic = "force-dynamic";

type Flag = { id: string; flag_type: string; label_th: string; severity: string; detail: Record<string, unknown>; status: string };

export default async function VacancyDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { db, user, identity } = await requirePageUser();
  if (!user) return <NoAccess email={identity.email} />;
  let v: Awaited<ReturnType<typeof getVacancy>>;
  try {
    v = await getVacancy(db, user, id);
  } catch (e) {
    if (e instanceof AccessError && e.status === 403) return <NoAccess message="รายการนี้อยู่นอกขอบเขตของคุณ" />;
    if (e instanceof AccessError) notFound();
    throw e;
  }
  const row = v as Record<string, unknown>;
  const { steps, durations } = await masterOptions(db);
  const history = (row.history as { field: string; old_value: string | null; new_value: string | null; reason: string | null; changed_at: string; changed_by: string | null }[]) ?? [];
  const flags = (v.flags as Flag[]) ?? [];
  const review = flags.filter((f) => f.severity === "review");
  const warnings = (row.warnings as { message: string }[]) ?? [];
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
      <StaffHeader email={user.email} role={user.role} />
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
      {warnings.length > 0 && (
        <section role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
          <h2 className="font-semibold">คำเตือนความสอดคล้อง (ระบบไม่เปลี่ยนค่าให้)</h2>
          <ul className="mt-1 list-disc pl-5 text-sm">{warnings.map((w) => <li key={w.message}>{w.message}</li>)}</ul>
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
          {field("ระยะเวลา (U)", row.duration ? `${row.duration}${row.duration_kind === "fixed_date" ? ` (วันที่กำหนด ${row.duration_fixed_due})` : ""}` : null, row.raw_u)}
          {field("วันที่เสนอประกาศ/คำสั่ง (V)", thaiDate(row.proposal_date as string | null) || null, row.raw_v)}
          {field("วันที่คำสั่งมีผล (W)", thaiDate(row.effective_date as string | null) || null, row.raw_w)}
          {field("กำหนดเสร็จ", row.due_status_th)}
          {field("หมายเหตุ (Z)", row.note)}
        </dl>
      </section>

      <section className="rounded-xl bg-white p-4 dark:bg-slate-900">
        <h2 className="mb-3 font-semibold">แก้ไขความคืบหน้า</h2>
        <ProgressForm
          vacancyId={id}
          version={Number(row.version)}
          initial={{
            step_id: (row.step_id as number | null) ?? null,
            duration_id: (row.duration_id as number | null) ?? null,
            proposal_date: (row.proposal_date as string | null) ?? null,
            effective_date: (row.effective_date as string | null) ?? null,
            note: (row.note as string | null) ?? null,
          }}
          steps={steps}
          durations={durations}
        />
        <p className="mt-2 text-xs text-slate-500">ช่องเลือกวันที่ใช้ปฏิทินของเบราว์เซอร์ ระบบแสดงค่า พ.ศ. ใต้ช่อง และเก็บเป็น ค.ศ.</p>
      </section>

      <details className="rounded-xl bg-white p-4 dark:bg-slate-900">
        <summary className="cursor-pointer font-semibold">ค่าดิบจากไฟล์ต้นฉบับ (A–Z) · แถว {String(row.sheet_row_no)}</summary>
        <table className="mt-2 w-full text-sm">
          <tbody>
            {Object.entries((row.source_raw as Record<string, { t: string; v: unknown; f?: string }>) ?? {})
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([col, c]) => (
                <tr key={col} className="border-t border-slate-100 align-top dark:border-slate-800">
                  <td className="w-10 py-1 font-mono text-slate-500">{col}</td>
                  <td className="whitespace-pre-wrap">{c.v == null ? "(ว่าง)" : String(c.v)}</td>
                  <td className="text-xs text-slate-500">{c.t}{c.f ? ` · =${c.f}` : ""}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </details>

      <section className="rounded-xl bg-white p-4 dark:bg-slate-900">
        <h2 className="mb-2 font-semibold">ประวัติการแก้ไข ({history.length})</h2>
        {history.length === 0 ? (
          <p className="text-sm text-slate-500">ยังไม่มีการแก้ไข</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {history.map((h, i) => (
              <li key={i}>
                <span className="text-slate-500">{h.changed_at.slice(0, 19)} · {h.changed_by ?? "?"}</span> · {h.field}:{" "}
                {h.old_value ?? "(ว่าง)"} → {h.new_value ?? "(ว่าง)"}{h.reason ? ` · ${h.reason}` : ""}
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
