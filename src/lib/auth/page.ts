import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "../db";
import { supabaseServerClient } from "../supabase/server";
import { findActiveAppUser } from "./app-user";
import { isTestMode, TEST_COOKIE, testIdentityFromCookie } from "./test-mode";
import type { AuthIdentity } from "./types";

async function pageIdentity(): Promise<AuthIdentity | null> {
  if (isTestMode()) return testIdentityFromCookie((await cookies()).get(TEST_COOKIE)?.value);
  const supabase = await supabaseServerClient();
  if (!supabase) return null;
  const { data } = await supabase.auth.getUser();
  return data.user ? { userId: data.user.id, email: data.user.email ?? null } : null;
}

/** For server-rendered staff pages: redirects to /login without a session; null user = signed in but no access. */
export async function requirePageUser() {
  const identity = await pageIdentity();
  if (!identity) redirect("/login");
  const db = await getDb();
  const user = await findActiveAppUser(db, identity);
  return { db, user, identity };
}
