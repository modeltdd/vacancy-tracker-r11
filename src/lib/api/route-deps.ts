import "server-only";
import { getDb } from "../db";
import { isTestMode, readCookie, TEST_COOKIE, testIdentityFromCookie } from "../auth/test-mode";
import type { IdentityResolver } from "../auth/types";
import { resolveSupabaseIdentity } from "../supabase/server";
import { makeHandlers } from "./handlers";

const resolveIdentity: IdentityResolver = async (req) =>
  isTestMode()
    ? testIdentityFromCookie(readCookie(req.headers.get("cookie"), TEST_COOKIE))
    : resolveSupabaseIdentity(req);

export const handlers = makeHandlers({ getDb, resolveIdentity });
