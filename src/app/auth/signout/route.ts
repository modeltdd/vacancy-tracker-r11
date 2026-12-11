import { NextResponse } from "next/server";
import { isTestMode, TEST_COOKIE } from "@/lib/auth/test-mode";
import { supabaseServerClient } from "@/lib/supabase/server";

export async function POST(req: Request) {
  const res = NextResponse.redirect(new URL("/login", req.url), { status: 303 });
  if (isTestMode()) {
    res.cookies.delete(TEST_COOKIE);
    return res;
  }
  const supabase = await supabaseServerClient();
  await supabase?.auth.signOut();
  return res;
}
