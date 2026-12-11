import { isTestMode, TEST_ACCOUNTS } from "@/lib/auth/test-mode";
import { SupabaseLoginForm } from "./supabase-login-form";

export const dynamic = "force-dynamic";

export default function LoginPage() {
  const test = isTestMode();
  return (
    <main className="mx-auto max-w-sm px-6 py-16">
      <h1 className="text-xl font-semibold">เข้าสู่ระบบเจ้าหน้าที่</h1>
      {test ? (
        <div className="mt-6 space-y-3">
          <p className="rounded-lg bg-amber-100 p-3 text-sm text-amber-900 dark:bg-amber-900 dark:text-amber-100">
            โหมดทดสอบ: เลือกบัญชีจำลองเพื่อลองใช้งาน ไม่มีรหัสผ่าน ใช้ได้เฉพาะบนเครื่องนี้
          </p>
          {TEST_ACCOUNTS.map((a) => (
            <form key={a.key} action="/auth/test-login" method="post">
              <input type="hidden" name="account" value={a.key} />
              <button className="w-full rounded-lg border border-slate-300 bg-white px-4 py-2 text-left hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800">
                {a.label}
                <span className="block text-xs text-slate-500">{a.email}</span>
              </button>
            </form>
          ))}
        </div>
      ) : (
        <SupabaseLoginForm />
      )}
    </main>
  );
}
