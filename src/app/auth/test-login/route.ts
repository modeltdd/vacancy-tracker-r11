import { NextResponse } from "next/server";
import { isTestMode, TEST_ACCOUNTS, TEST_COOKIE } from "@/lib/auth/test-mode";

/** Test mode only: pick a simulated account. 404 whenever test mode is off. */
export async function POST(req: Request) {
  if (!isTestMode()) return new NextResponse("not found", { status: 404 });
  const form = await req.formData();
  const acc = TEST_ACCOUNTS.find((a) => a.key === form.get("account"));
  if (!acc) return new NextResponse("unknown account", { status: 400 });
  const res = NextResponse.redirect(new URL("/staff", req.url), { status: 303 });
  res.cookies.set(TEST_COOKIE, acc.id, { httpOnly: true, sameSite: "lax", path: "/" });
  return res;
}
