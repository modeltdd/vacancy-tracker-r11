import { describe, expect, it } from "vitest";
import { isTestMode, readCookie, TEST_ACCOUNTS, testIdentityFromCookie } from "../src/lib/auth/test-mode";

describe("test mode guard", () => {
  const on = { APP_AUTH_MODE: "test", DATABASE_URL: "pglite:.data/test-env" };
  it("is on only with APP_AUTH_MODE=test + embedded DB + no Supabase URL", () => {
    expect(isTestMode(on)).toBe(true);
    expect(isTestMode({ ...on, NEXT_PUBLIC_SUPABASE_URL: "" })).toBe(true);
  });
  it("is off for anything that could be a real system", () => {
    expect(isTestMode({})).toBe(false);
    expect(isTestMode({ ...on, APP_AUTH_MODE: "TEST" })).toBe(false);
    expect(isTestMode({ ...on, DATABASE_URL: "postgres://u:p@db.example.supabase.co/postgres" })).toBe(false);
    expect(isTestMode({ ...on, NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co" })).toBe(false);
  });
  it("accepts only known simulated account ids", () => {
    expect(testIdentityFromCookie(TEST_ACCOUNTS[0].id)).toEqual({ userId: TEST_ACCOUNTS[0].id, email: TEST_ACCOUNTS[0].email });
    expect(testIdentityFromCookie("00000000-0000-4000-8000-000000000001")).toBeNull();
    expect(testIdentityFromCookie(undefined)).toBeNull();
    expect(TEST_ACCOUNTS.every((a) => a.email.endsWith("@test.invalid"))).toBe(true);
  });
  it("parses cookies", () => {
    expect(readCookie("a=1; vt_test_user=abc; b=2", "vt_test_user")).toBe("abc");
    expect(readCookie(null, "x")).toBeNull();
  });
});
