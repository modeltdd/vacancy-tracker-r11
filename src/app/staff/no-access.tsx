export function NoAccess({ message = "บัญชีนี้ยังไม่ได้รับสิทธิ์", email }: { message?: string; email?: string | null }) {
  return (
    <main className="mx-auto max-w-2xl px-6 py-16">
      <h1 className="text-xl font-semibold">{message}</h1>
      <p className="mt-2 text-slate-600 dark:text-slate-300">
        {email ? `${email} · ` : ""}ติดต่อผู้ดูแลระบบ
      </p>
      <form action="/auth/signout" method="post" className="mt-4">
        <button className="text-sm underline">ออกจากระบบ</button>
      </form>
    </main>
  );
}
