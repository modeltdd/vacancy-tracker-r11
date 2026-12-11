import Link from "next/link";
import { requirePageUser } from "@/lib/auth/page";
import { countByStep, dueSummary } from "@/lib/vacancy/service";
import { NoAccess } from "./no-access";
import { StaffHeader } from "./staff-header";

export const dynamic = "force-dynamic";

export default async function StaffHome() {
  const { db, user, identity } = await requirePageUser();
  if (!user) return <NoAccess email={identity.email} />;

  const groups = await countByStep(db, user);
  const total = groups.reduce((s, g) => s + g.n, 0);
  const due = await dueSummary(db, user);
  const tile = "rounded-xl bg-white p-4 dark:bg-slate-900";

  return (
    <main className="mx-auto max-w-3xl px-6 py-10">
      <StaffHeader email={user.email} role={user.role} />
      <h1 className="mt-6 text-xl font-semibold">ภาพรวมในขอบเขตของคุณ · รายการตำแหน่ง {total} รายการ</h1>
      <p className="mt-1 text-xs text-slate-500">นับเป็น “รายการ” จากแถวในไฟล์ต้นฉบับ ยังไม่ใช่จำนวนตำแหน่งไม่ซ้ำ (มีเลขตำแหน่งที่รอยืนยันความหมาย)</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <div className={tile}>
          <div className="text-sm text-slate-500">เกินกำหนด</div>
          {due.ruleConfirmed ? (
            <div className="text-2xl font-bold tabular-nums">{due.overdue}</div>
          ) : (
            <div className="text-lg font-semibold text-amber-700 dark:text-amber-400">ยังไม่ยืนยันเกณฑ์</div>
          )}
        </div>
        <div className={tile}>
          <div className="text-sm text-slate-500">ประเมินกำหนดได้</div>
          <div className="text-2xl font-bold tabular-nums">{due.assessable}</div>
        </div>
        <div className={tile}>
          <div className="text-sm text-slate-500">ยังประเมินกำหนดไม่ได้</div>
          <div className="text-2xl font-bold tabular-nums">{due.unassessable}</div>
        </div>
      </div>
      <p className="mt-1 text-sm text-slate-500">จำนวนตามตัวเลือกขั้นตอน 24 รายการ (ยังไม่จัดกลุ่ม จนกว่าจะยืนยัน)</p>
      <ul className="mt-4 divide-y divide-slate-200 rounded-xl bg-white dark:divide-slate-800 dark:bg-slate-900">
        {groups.filter((g) => g.n > 0).map((g) => (
          <li key={g.code}>
            <Link href={`/staff/vacancies?step=${g.code}`} className="flex justify-between px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800">
              <span>{g.label}</span>
              <span className="font-semibold tabular-nums">{g.n}</span>
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
