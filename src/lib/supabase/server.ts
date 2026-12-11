import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import type { AuthIdentity, IdentityResolver } from "../auth/types";
import { supabaseEnv } from "./env";

/** Supabase client bound to the request cookies (server components / route handlers). */
export async function supabaseServerClient() {
  const env = supabaseEnv();
  if (!env) return null;
  const store = await cookies();
  return createServerClient(env.url, env.anonKey, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) store.set(name, value, options);
        } catch {
          // called from a server component: cookies are read-only there; proxy.ts refreshes them
        }
      },
    },
  });
}

/**
 * Identity from either `Authorization: Bearer <access token>` or the Supabase session cookie.
 * Uses auth.getUser(), which validates the token with Supabase Auth (not just decoding the JWT).
 * Returns null when Supabase is not configured: the app then has no way to sign in (fail closed).
 */
export const resolveSupabaseIdentity: IdentityResolver = async (req) => {
  const env = supabaseEnv();
  if (!env) return null;
  const bearer = req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  const { data, error } = bearer
    ? await createClient(env.url, env.anonKey, { auth: { persistSession: false } }).auth.getUser(bearer)
    : await (await supabaseServerClient())!.auth.getUser();
  if (error || !data.user) return null;
  const identity: AuthIdentity = { userId: data.user.id, email: data.user.email ?? null };
  return identity;
};
