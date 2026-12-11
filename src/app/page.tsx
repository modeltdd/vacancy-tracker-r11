import Link from "next/link";

export default function Home() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-16">
      <h1 className="text-2xl font-semibold">ติดตามการใช้ตำแหน่งว่าง เขตสุขภาพที่ 11 · ปีงบ 2570</h1>
      <p className="mt-3 text-slate-600 dark:text-slate-300">
        Dashboard สาธารณะจะเปิดในงานถัดไป (REGI-7) · ระบบยังไม่เปิดใช้งานจริง
      </p>
      <Link
        href="/staff"
        className="mt-8 inline-block rounded-lg bg-teal-700 px-4 py-2 font-medium text-white hover:bg-teal-800"
      >
        เข้าสู่ระบบเจ้าหน้าที่
      </Link>
    </main>
  );
}
