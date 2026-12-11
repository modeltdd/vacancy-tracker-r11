import "server-only";
import { getDb } from "../db";
import { resolveSupabaseIdentity } from "../supabase/server";
import { makeHandlers } from "./handlers";

export const handlers = makeHandlers({ getDb, resolveIdentity: resolveSupabaseIdentity });
