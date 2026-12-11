import Link from "next/link";
import { requirePageUser } from "@/lib/auth/page";
import { listVacancies, masterOptions, provincesInScope } from "@/lib/vacancy/service";
import { NoAccess } from "../no-access";
import { StaffHeader } from "../staff-header";

export const dynamic = "force-dynamic";

type SP = Promise<Record<string, string | undefined>>;

export default async function VacancyList({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const { db, user, identity } = await requirePageUser();
  if (!user) return <NoAccess email={identity.email} />;

  const provinceId = sp.province_id && /^\d+$/.test(sp.province_id) ? Number(sp.province_id) : undefined;
  const items = await listVacancies(db, user, {
    provinceId,
    stepGroup: sp.step_group || undefined,
    flagged: sp.flagged === "1",
    q: sp.q,
    limit: 1000,
  });
  const provinces = await provincesInScope(db, user);
  const { groups } = await masterOptions(db);
  const input = "rounded-lg border border-slate-300 bg-white px-2 py-1.5 dark:border-slate-700 dark:bg-slate-900";

  return (
    <main className="mx-auto max-w-5xl px-6 py-10">
      <StaffHeader email={user.email} role={user.role} />
      <h1 className="mt-6 text-xl font-semibold">รายการตำแหน่ง ({items.length})</h1>
      <form className="mt-4 flex flex-wrap gap-2 text-sm" method="get">
        <input name="q" defaultValue={sp.q} placeholder="ค้นหาเลขตำแหน่ง / ชื่อหน่วย" className={input} />
        <select name="province_id" defaultValue={sp.province_id ?? ""} className={input}>
          <option value="">ทุกจังหวัดในขอบเขต</option>
          {provinces.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.n})</option>)}
        </select>
        <select name="step_group" defaultValue={sp.step_group ?? ""} className={input}>
          <option value="">ทุกกลุ่มขั้นตอน</option>
          {groups.map((g) => <option key={g.code} value={g.code}>{g.label}</option>)}
          <option value="none">ไม่มีข้อมูล</option>
        </select>
        <label className="flex items-center gap-1">
          <input type="checkbox" name="flagged" value="1" defaultChecked={sp.flagged === "1"} /> เฉพาะรอตรวจ
        </label>
        <button className="rounded-lg bg-teal-700 px-3 py-1.5 text-white">กรอง</button>
      </form>
      <div className="mt-4 overflow-x-auto rounded-xl bg-white dark:bg-slate-900">
        <table className="w-full text-sm">
          <thead className="text-left text-slate-500">
            <tr>
              <th className="px-3 py-2">เลขตำแหน่ง</th><th>จังหวัด</th><th>ส่วนราชการ</th><th>สายงาน</th>
              <th>ขั้นตอน</th><th>กำหนดเสร็จ</th><th>ธง</th>
            </tr>
          </thead>
          <tbody>
            {items.map((v) => (
              <tr key={v.id} className="border-t border-slate-100 dark:border-slate-800">
                <td className="px-3 py-1.5">
                  <Link href={`/staff/vacancies/${v.id}`} className="text-teal-700 underline dark:text-teal-400">{v.position_no}</Link>
                </td>
                <td>{v.province ?? "ไม่ระบุ"}</td>
                <td>{v.unit_name ?? "—"}</td>
                <td>{v.job_line ?? "—"}</td>
                <td>{v.step ?? "—"}</td>
                <td>{v.due_status_th}</td>
                <td>{v.open_flags > 0 ? v.open_flags : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}
