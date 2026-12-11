import Link from "next/link";
import { redirect } from "next/navigation";
import { findActiveAppUser } from "@/lib/auth/app-user";
import { getDb } from "@/lib/db";
import { supabaseServerClient } from "@/lib/supabase/server";
import { countByStepGroup } from "@/lib/vacancy/service";

export const dynamic = "force-dynamic";

export default async function StaffHome() {
  const supabase = await supabaseServerClient();
  const { data } = supabase ? await supabase.auth.getUser() : { data: { user: null } };
  if (!data.user) redirect("/login");

  const db = await getDb();
  const user = await findActiveAppUser(db, { userId: data.user.id, email: data.user.email ?? null });
  if (!user) {
    return (
      <main className="mx-auto max-w-2xl px-6 py-16">
        <h1 className="text-xl font-semibold">บัญชีนี้ยังไม่ได้รับสิทธิ์</h1>
        <p className="mt-2 text-slate-600 dark:text-slate-300">ติดต่อผู้ดูแลระบบเพื่อเพิ่มบัญชีและขอบเขตหน่วยงาน</p>
      </main>
    );
  }

  const groups = await countByStepGroup(db, user);
  const total = groups.reduce((s, g) => s + g.n, 0);

  return (
    <main className="mx-auto max-w-3xl px-6 py-10">
      <div className="flex items-baseline justify-between">
        <h1 className="text-xl font-semibold">ภาพรวมในขอบเขตของคุณ</h1>
        <form action="/auth/signout" method="post">
          <button className="text-sm text-slate-600 underline dark:text-slate-300">ออกจากระบบ</button>
        </form>
      </div>
      <p className="mt-1 text-sm text-slate-500">
        {user.email} · {user.role === "admin" ? "ผู้ดูแลระบบ" : "เจ้าหน้าที่"} · {total} ตำแหน่ง
      </p>
      <ul className="mt-6 divide-y divide-slate-200 rounded-xl bg-white dark:divide-slate-800 dark:bg-slate-900">
        {groups.map((g) => (
          <li key={g.code} className="flex justify-between px-4 py-3">
            <span>{g.label}</span>
            <span className="font-semibold tabular-nums">{g.n}</span>
          </li>
        ))}
      </ul>
      {user.role === "admin" && (
        <Link href="/staff/quality" className="mt-6 inline-block text-teal-700 underline dark:text-teal-400">
          รายงานนำเข้าและคุณภาพข้อมูล / รายการรอตรวจ →
        </Link>
      )}
      <p className="mt-6 text-sm text-slate-500">หน้ารายการ/บันทึก จะทำในงานถัดไป (REGI-6)</p>
    </main>
  );
}
