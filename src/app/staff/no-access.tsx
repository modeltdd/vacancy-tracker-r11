export function NoAccess({ message = "บัญชีนี้ยังไม่ได้รับสิทธิ์" }: { message?: string }) {
  return (
    <main className="mx-auto max-w-2xl px-6 py-16">
      <h1 className="text-xl font-semibold">{message}</h1>
      <p className="mt-2 text-slate-600 dark:text-slate-300">ติดต่อผู้ดูแลระบบ</p>
    </main>
  );
}
