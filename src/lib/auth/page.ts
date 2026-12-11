import "server-only";
import { redirect } from "next/navigation";
import { getDb } from "../db";
import { supabaseServerClient } from "../supabase/server";
import { findActiveAppUser } from "./app-user";

/** For server-rendered staff pages: redirects to /login without a session; null user = signed in but no access. */
export async function requirePageUser() {
  const supabase = await supabaseServerClient();
  const { data } = supabase ? await supabase.auth.getUser() : { data: { user: null } };
  if (!data.user) redirect("/login");
  const db = await getDb();
  const user = await findActiveAppUser(db, { userId: data.user.id, email: data.user.email ?? null });
  return { db, user };
}
