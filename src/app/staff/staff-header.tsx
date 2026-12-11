import Link from "next/link";

export function StaffHeader({ email, role }: { email: string; role: string }) {
  const link = "text-teal-700 underline dark:text-teal-400";
  return (
    <nav className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
      <Link href="/staff" className={link}>ภาพรวม</Link>
      <Link href="/staff/vacancies" className={link}>รายการตำแหน่ง</Link>
      {role === "admin" && <Link href="/staff/quality" className={link}>รายงานนำเข้า/คุณภาพข้อมูล</Link>}
      <span className="ml-auto text-slate-500">{email} · {role === "admin" ? "ผู้ดูแลระบบ" : "เจ้าหน้าที่"}</span>
      <form action="/auth/signout" method="post">
        <button className="text-slate-600 underline dark:text-slate-300">ออกจากระบบ</button>
      </form>
    </nav>
  );
}
