/**
 * Integration tests against a SEPARATE Supabase TEST project (real Auth + real Postgres).
 * Skipped unless SUPABASE_TARGET=test. Run with:  npm run test:supabase  (reads .env.local)
 * Prerequisite: npm run supabase:test-setup
 * Uses only test accounts and the synthetic sample. Every edit made here is reverted at the end.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeHandlers } from "../src/lib/api/handlers";
import type { Db } from "../src/lib/db";
import { createPostgresDb } from "../src/lib/db/postgres";
import { resolveSupabaseIdentity } from "../src/lib/supabase/server";
import { PROV_A, PROV_B } from "./helpers/fixture";

const env = process.env;
const enabled = env.SUPABASE_TARGET === "test";

describe.skipIf(!enabled)("Supabase TEST project", () => {
  const url = env.NEXT_PUBLIC_SUPABASE_URL!;
  const anon = env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  const pw = env.TEST_USERS_PASSWORD!;
  const client = () => createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });

  let db: Db;
  let h: ReturnType<typeof makeHandlers>;
  const tok: Record<"admin" | "a" | "b", string> = { admin: "", a: "", b: "" };
  const sb: Record<string, SupabaseClient> = {};
  const reverts: (() => Promise<unknown>)[] = [];

  const req = (path: string, token?: string, init: RequestInit = {}) =>
    new Request(`http://localhost${path}`, {
      ...init,
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(init.headers ?? {}) },
    });
  const patch = (id: string, token: string | undefined, body: unknown) =>
    h.patchProgress(req(`/api/vacancies/${id}/progress`, token, {
      method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), id);
  const firstIn = async (province: string) =>
    (await db.query<{ id: string; version: number; note: string | null }>(
      `select v.id, p.version, p.note from vacancy v join progress p on p.vacancy_id = v.id
       join province pr on pr.id = v.province_id where pr.name = $1 order by v.position_no limit 1`, [province]))[0];

  beforeAll(async () => {
    db = createPostgresDb(env.DATABASE_URL!);
    h = makeHandlers({ getDb: async () => db, resolveIdentity: resolveSupabaseIdentity });
    for (const [k, e] of [["admin", "TEST_ADMIN_EMAIL"], ["a", "TEST_STAFF_A_EMAIL"], ["b", "TEST_STAFF_B_EMAIL"]] as const) {
      sb[k] = client();
      const { data, error } = await sb[k].auth.signInWithPassword({ email: env[e]!, password: pw });
      if (error) throw new Error(`${e}: ${error.message}`);
      tok[k] = data.session!.access_token;
    }
  });
  afterAll(async () => {
    for (const r of reverts.reverse()) await r();
    await db?.close();
  });

  describe("login / logout", () => {
    it("valid credentials sign in; wrong password is rejected", async () => {
      expect(tok.admin && tok.a && tok.b).toBeTruthy();
      const { error } = await client().auth.signInWithPassword({ email: env.TEST_STAFF_A_EMAIL!, password: pw + "x" });
      expect(error).not.toBeNull();
    });

    it("a signed-out session can no longer call the API", async () => {
      const c = client();
      const { data } = await c.auth.signInWithPassword({ email: env.TEST_STAFF_A_EMAIL!, password: pw });
      const t = data.session!.access_token;
      expect((await h.listVacancies(req("/api/vacancies", t))).status).toBe(200);
      await c.auth.signOut({ scope: "local" }); // only this session; other test sessions stay valid
      expect((await h.listVacancies(req("/api/vacancies", t))).status).toBe(401);
    });
  });

  describe("not signed in", () => {
    it("API → 401 (no token, forged token)", async () => {
      expect((await h.listVacancies(req("/api/vacancies"))).status).toBe(401);
      expect((await h.quality(req("/api/quality"))).status).toBe(401);
      const forged = tok.a.slice(0, -4) + "abcd";
      expect((await h.listVacancies(req("/api/vacancies", forged))).status).toBe(401);
      const v = await firstIn(PROV_A);
      expect((await patch(v.id, undefined, { version: v.version, note: "x" })).status).toBe(401);
    });

    it("tables are not readable or writable through Supabase's public API (RLS)", async () => {
      const anonRead = await client().from("vacancy").select("id").limit(5);
      expect(anonRead.data ?? []).toEqual([]);
      const userRead = await sb.a.from("progress").select("vacancy_id").limit(5);
      expect(userRead.data ?? []).toEqual([]);
      const write = await sb.a.from("app_user").update({ role: "admin" }).eq("email", env.TEST_STAFF_A_EMAIL!).select();
      expect(write.data ?? []).toEqual([]);
    });
  });

  describe("staff of different units", () => {
    it("each sees only their own province", async () => {
      const a = (await (await h.listVacancies(req("/api/vacancies", tok.a))).json()).items;
      const b = (await (await h.listVacancies(req("/api/vacancies", tok.b))).json()).items;
      expect(a.length).toBeGreaterThan(0);
      expect(b.length).toBeGreaterThan(0);
      expect(a.every((x: { province: string }) => x.province === PROV_A)).toBe(true);
      expect(b.every((x: { province: string }) => x.province === PROV_B)).toBe(true);
    });

    it("cannot read or edit across scope; nothing changes", async () => {
      const vb = await firstIn(PROV_B);
      expect((await h.getVacancy(req(`/api/vacancies/${vb.id}`, tok.a), vb.id)).status).toBe(403);
      expect((await patch(vb.id, tok.a, { version: vb.version, note: "ข้ามสิทธิ์" })).status).toBe(403);
      expect(await firstIn(PROV_B)).toEqual(vb);
      expect((await h.quality(req("/api/quality", tok.a))).status).toBe(403);
    });

    it("can edit inside scope, with change_log", async () => {
      const va = await firstIn(PROV_A);
      const res = await patch(va.id, tok.a, { version: va.version, note: "integration test", reason: "supabase it" });
      expect(res.status).toBe(200);
      reverts.push(async () => {
        const cur = await firstIn(PROV_A);
        await patch(va.id, tok.a, { version: cur.version, note: va.note, reason: "revert integration test" });
      });
      const [log] = await db.query<{ changed_by: string; new_value: string }>(
        `select changed_by::text, new_value from change_log where vacancy_id = $1 order by id desc limit 1`, [va.id]);
      const { data } = await sb.a.auth.getUser();
      expect(log).toEqual({ changed_by: data.user!.id, new_value: "integration test" });
    });
  });

  describe("admin", () => {
    it("sees every vacancy including unknown-unit rows, and the quality report", async () => {
      const all = (await (await h.listVacancies(req("/api/vacancies?limit=1000", tok.admin))).json()).items;
      const [{ n }] = await db.query<{ n: number }>(`select count(*)::int n from vacancy`);
      expect(all).toHaveLength(n);
      expect(all.some((x: { province: string | null }) => x.province === null)).toBe(true);
      expect((await h.quality(req("/api/quality", tok.admin))).status).toBe(200);
    });
  });
});
