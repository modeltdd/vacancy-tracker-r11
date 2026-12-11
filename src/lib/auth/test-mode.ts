import type { AuthIdentity } from "./types";

/**
 * LOCAL TEST MODE — simulated accounts for trying the app on one machine without Supabase.
 *
 * Enabled only when ALL of these hold (otherwise it is off and the app uses Supabase Auth):
 *   - APP_AUTH_MODE=test
 *   - DATABASE_URL is an embedded local database (pglite:…), never a real Postgres/Supabase
 *   - NEXT_PUBLIC_SUPABASE_URL is not set
 * Every page shows a "โหมดทดสอบ" banner while it is on.
 */
export function isTestMode(env: Record<string, string | undefined> = process.env): boolean {
  return (
    env.APP_AUTH_MODE === "test" &&
    (env.DATABASE_URL ?? "").startsWith("pglite:") &&
    !env.NEXT_PUBLIC_SUPABASE_URL
  );
}

export const TEST_COOKIE = "vt_test_user";

export interface TestAccount {
  key: string;
  id: string;
  email: string;
  label: string;
  role: "admin" | "staff" | null; // null = signed in but not registered in app_user
  /** index into the provinces chosen at setup (staff only) */
  provinceSlot?: 0 | 1;
}

export const TEST_ACCOUNTS: TestAccount[] = [
  { key: "admin", id: "7e570000-0000-4000-8000-00000000ad01", email: "admin@test.invalid", label: "ผู้ดูแลระบบ (ทดสอบ)", role: "admin" },
  { key: "staff1", id: "7e570000-0000-4000-8000-000000005701", email: "staff1@test.invalid", label: "เจ้าหน้าที่จังหวัดที่ 1 (ทดสอบ)", role: "staff", provinceSlot: 0 },
  { key: "staff2", id: "7e570000-0000-4000-8000-000000005702", email: "staff2@test.invalid", label: "เจ้าหน้าที่จังหวัดที่ 2 (ทดสอบ)", role: "staff", provinceSlot: 1 },
  { key: "noaccess", id: "7e570000-0000-4000-8000-0000000000aa", email: "noaccess@test.invalid", label: "บัญชีที่ยังไม่ได้รับสิทธิ์ (ทดสอบ)", role: null },
];

/** Identity from the test-mode cookie value; null for anything that is not a known test account. */
export function testIdentityFromCookie(value: string | undefined | null): AuthIdentity | null {
  const acc = TEST_ACCOUNTS.find((a) => a.id === value);
  return acc ? { userId: acc.id, email: acc.email } : null;
}

export function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}
