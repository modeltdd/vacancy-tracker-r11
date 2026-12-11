import Link from "next/link";
import { requirePageUser } from "@/lib/auth/page";
import { countByStep } from "@/lib/vacancy/service";
import { NoAccess } from "./no-access";
import { StaffHeader } from "./staff-header";

export const dynamic = "force-dynamic";

export default async function StaffHome() {
  const { db, user, identity } = await requirePageUser();
  if (!user) return <NoAccess email={identity.email} />;

  const groups = await countByStep(db, user);
  const total = groups.reduce((s, g) => s + g.n, 0);

  return (
    <main className="mx-auto max-w-3xl px-6 py-10">
      <StaffHeader email={user.email} role={user.role} />
      <h1 className="mt-6 text-xl font-semibold">ภาพรวมในขอบเขตของคุณ · {total} ตำแหน่ง</h1>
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
