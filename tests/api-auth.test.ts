import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../src/lib/db";
import { makeHandlers } from "../src/lib/api/handlers";
import type { AuthIdentity } from "../src/lib/auth/types";
import { dbWithFixture } from "./helpers/db";
import { PROV_A, PROV_B } from "./helpers/fixture";

/**
 * Exercises the real route handlers against Postgres (PGlite) with a fake identity provider.
 * The fake maps "Bearer <token>" to a user id — it stands in for Supabase Auth's token check.
 */
const USERS = {
  admin: "00000000-0000-4000-8000-00000000000a",
  staffA: "00000000-0000-4000-8000-0000000000a1", // scope: province ก
  staffB: "00000000-0000-4000-8000-0000000000b1", // scope: province ข
  unitA2: "00000000-0000-4000-8000-0000000000a2", // scope: single unit ก2
  inactive: "00000000-0000-4000-8000-0000000000ff",
  stranger: "00000000-0000-4000-8000-000000000999", // valid login, not registered in app_user
};

let db: Db;
let h: ReturnType<typeof makeHandlers>;
const ids: Record<string, string> = {};

const req = (path: string, token?: keyof typeof USERS, init: RequestInit = {}) =>
  new Request(`http://localhost${path}`, {
    ...init,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(init.headers ?? {}) },
  });

const patch = (id: string, token: keyof typeof USERS | undefined, body: unknown) =>
  h.patchProgress(
    req(`/api/vacancies/${id}/progress`, token, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    id,
  );

beforeAll(async () => {
  ({ db } = await dbWithFixture());
  const prov = async (name: string) =>
    (await db.query<{ id: number }>(`select id from province where name = $1`, [name]))[0].id;
  await db.query(
    `insert into app_user (id, email, role, active) values
       ($1, 'admin@example.test', 'admin', true), ($2, 'a@example.test', 'staff', true),
       ($3, 'b@example.test', 'staff', true), ($4, 'a2@example.test', 'staff', true),
       ($5, 'old@example.test', 'admin', false)`,
    [USERS.admin, USERS.staffA, USERS.staffB, USERS.unitA2, USERS.inactive],
  );
  const unitA2 = (await db.query<{ id: number }>(`select id from unit where name = 'หน่วยทดสอบ ก2'`))[0].id;
  await db.query(`insert into user_scope (user_id, province_id) values ($1, $2), ($3, $4), ($5, $6)`, [
    USERS.staffA, await prov(PROV_A), USERS.staffB, await prov(PROV_B), USERS.inactive, await prov(PROV_A),
  ]);
  await db.query(`insert into user_scope (user_id, unit_id) values ($1, $2)`, [USERS.unitA2, unitA2]);

  for (const no of ["900001", "900003", "900004", "900007"]) {
    ids[no] = (await db.query<{ id: string }>(`select id from vacancy where position_no = $1 limit 1`, [no]))[0].id;
  }

  h = makeHandlers({
    getDb: async () => db,
    resolveIdentity: async (r): Promise<AuthIdentity | null> => {
      const t = r.headers.get("authorization")?.replace(/^Bearer /, "") as keyof typeof USERS | undefined;
      return t && USERS[t] ? { userId: USERS[t], email: null } : null;
    },
  });
});
afterAll(() => db.close());

const versionOf = async (id: string) =>
  (await db.query<{ version: number }>(`select version from progress where vacancy_id = $1`, [id]))[0].version;
const logCount = async (id: string) =>
  (await db.query<{ n: number }>(`select count(*)::int n from change_log where vacancy_id = $1`, [id]))[0].n;

describe("not signed in → 401 on every staff endpoint", () => {
  it("read and write", async () => {
    expect((await h.listVacancies(req("/api/vacancies"))).status).toBe(401);
    expect((await h.getVacancy(req(`/api/vacancies/${ids["900001"]}`), ids["900001"])).status).toBe(401);
    const res = await patch(ids["900001"], undefined, { version: 1, note: "x" });
    expect(res.status).toBe(401);
    expect(await logCount(ids["900001"])).toBe(0);
  });
  it("an invalid token is treated as not signed in", async () => {
    const r = new Request("http://localhost/api/vacancies", { headers: { authorization: "Bearer forged" } });
    expect((await h.listVacancies(r)).status).toBe(401);
  });
});

describe("signed in but without app access → 403", () => {
  it("unregistered and deactivated accounts", async () => {
    expect((await h.listVacancies(req("/api/vacancies", "stranger"))).status).toBe(403);
    expect((await h.listVacancies(req("/api/vacancies", "inactive"))).status).toBe(403);
    expect((await patch(ids["900001"], "inactive", { version: 1, note: "x" })).status).toBe(403);
  });
});

describe("staff of another agency cannot read or edit across scope", () => {
  it("list only returns vacancies in the caller's province", async () => {
    const a = (await (await h.listVacancies(req("/api/vacancies", "staffA"))).json()).items;
    const b = (await (await h.listVacancies(req("/api/vacancies", "staffB"))).json()).items;
    expect(a.map((x: { position_no: string }) => x.position_no).sort()).toEqual(["900001", "900002", "900003"]);
    expect(b.map((x: { position_no: string }) => x.position_no).sort()).toEqual(["900004", "900005", "900006"]);
    expect(a.every((x: { province: string }) => x.province === PROV_A)).toBe(true);
  });

  it("filters cannot widen the scope", async () => {
    const provB = (await db.query<{ id: number }>(`select id from province where name = $1`, [PROV_B]))[0].id;
    const res = await h.listVacancies(req(`/api/vacancies?province_id=${provB}`, "staffA"));
    expect((await res.json()).items).toEqual([]);
  });

  it("reading another province's vacancy → 403", async () => {
    const res = await h.getVacancy(req(`/api/vacancies/${ids["900004"]}`, "staffA"), ids["900004"]);
    expect(res.status).toBe(403);
  });

  it("editing another province's vacancy → 403 and nothing changes", async () => {
    const before = await versionOf(ids["900004"]);
    const res = await patch(ids["900004"], "staffA", { version: before, note: "แก้ข้ามจังหวัด" });
    expect(res.status).toBe(403);
    expect(await versionOf(ids["900004"])).toBe(before);
    expect(await logCount(ids["900004"])).toBe(0);
  });

  it("unit-scoped staff sees only that unit", async () => {
    const items = (await (await h.listVacancies(req("/api/vacancies", "unitA2"))).json()).items;
    expect(items.map((x: { position_no: string }) => x.position_no)).toEqual(["900003"]);
    expect((await patch(ids["900001"], "unitA2", { version: 1, note: "x" })).status).toBe(403);
  });

  it("rows with unknown unit are admin-only", async () => {
    expect((await h.getVacancy(req(`/api/vacancies/${ids["900007"]}`, "staffA"), ids["900007"])).status).toBe(403);
    expect((await h.getVacancy(req(`/api/vacancies/${ids["900007"]}`, "admin"), ids["900007"])).status).toBe(200);
    const all = (await (await h.listVacancies(req("/api/vacancies", "admin"))).json()).items;
    expect(all).toHaveLength(9);
  });

  it("unknown id → 404, malformed id → 404", async () => {
    const missing = "11111111-1111-4111-8111-111111111111";
    expect((await h.getVacancy(req(`/api/vacancies/${missing}`, "admin"), missing)).status).toBe(404);
    expect((await h.getVacancy(req(`/api/vacancies/abc`, "admin"), "abc")).status).toBe(404);
  });
});

describe("editing within scope", () => {
  it("updates progress, bumps version and writes change_log (who / when / old → new)", async () => {
    const id = ids["900001"];
    const res = await patch(id, "staffA", {
      version: 1, step_id: 14, proposal_date: "2026-11-01", effective_date: "2026-12-01", reason: "ทดสอบ",
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ changed: ["step_id", "proposal_date", "effective_date"], version: 2, warnings: [] });
    const log = await db.query(
      `select field, old_value, new_value, changed_by, reason from change_log where vacancy_id = $1 order by field`, [id]);
    expect(log).toEqual([
      { field: "effective_date", old_value: null, new_value: "2026-12-01", changed_by: USERS.staffA, reason: "ทดสอบ" },
      { field: "proposal_date", old_value: null, new_value: "2026-11-01", changed_by: USERS.staffA, reason: "ทดสอบ" },
      { field: "step_id", old_value: "10", new_value: "14", changed_by: USERS.staffA, reason: "ทดสอบ" },
    ]);
    const [raw] = await db.query(`select raw_w from progress where vacancy_id = $1`, [id]);
    expect(raw).toEqual({ raw_w: "3 เดือน" }); // raw source value untouched
  });

  it("rejects proposal date after effective date (422)", async () => {
    const id = ids["900003"];
    const res = await patch(id, "staffA", { version: 1, proposal_date: "2026-12-02", effective_date: "2026-12-01" });
    expect(res.status).toBe(422);
    expect(await versionOf(id)).toBe(1);
  });

  it("rejects stale versions (409), unknown fields and bad dates (422), non-JSON (415)", async () => {
    const id = ids["900001"];
    expect((await patch(id, "staffA", { version: 1, note: "old" })).status).toBe(409);
    expect((await patch(id, "staffA", { version: 2, position_no: "1" })).status).toBe(422);
    expect((await patch(id, "staffA", { version: 2, proposal_date: "2569-13-40" })).status).toBe(422);
    expect((await patch(id, "staffA", { version: 2, step_id: 999 })).status).toBe(422);
    const form = await h.patchProgress(
      req(`/api/vacancies/${id}/progress`, "staffA", { method: "PATCH", body: "note=x",
        headers: { "content-type": "application/x-www-form-urlencoded" } }), id);
    expect(form.status).toBe(415);
  });
});

describe("data quality endpoint and info flags", () => {
  it("quality report: 401 without login, 403 for staff, 200 for admin", async () => {
    expect((await h.quality(req("/api/quality"))).status).toBe(401);
    expect((await h.quality(req("/api/quality", "staffA"))).status).toBe(403);
    const res = await h.quality(req("/api/quality", "admin"));
    expect(res.status).toBe(200);
    const q = await res.json();
    expect(q.vacancies).toEqual({ total: 9, reviewItems: 5, clean: 4 });
  });

  it("vacancy detail includes non-date V/W flags (info) next to review flags", async () => {
    const res = await h.getVacancy(req(`/api/vacancies/${ids["900001"]}`, "staffA"), ids["900001"]);
    const v = await res.json();
    expect(v.flags).toEqual([
      expect.objectContaining({ flag_type: "non_date_value", severity: "info", detail: expect.objectContaining({ column: "W", value: "3 เดือน" }) }),
    ]);
  });
});

describe("progress form rules (owner decision 2026-12-11)", () => {
  it("U = HROPS-completed with another T: saved, warning returned, T unchanged, nothing closed", async () => {
    const id = ids["900004"]; // province ข, T = recording order in HROPS
    const [before] = await db.query<{ step_id: number; version: number }>(`select step_id, version from progress where vacancy_id = $1`, [id]);
    const res = await patch(id, "staffB", { version: before.version, duration_id: 1 });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.changed).toEqual(["duration_id"]);
    expect(body.warnings.map((w: { code: string }) => w.code)).toEqual(["duration_completed_step_not_completed"]);
    const [after] = await db.query<{ step_id: number }>(`select step_id from progress where vacancy_id = $1`, [id]);
    expect(after.step_id).toBe(before.step_id);
    const [due] = await db.query<{ status: string }>(`select status from vacancy_due_status('2026-12-11') where vacancy_id = $1`, [id]);
    expect(due.status).toBe("unassessable");
    const detail = await (await h.getVacancy(req(`/api/vacancies/${id}`, "staffB"), id)).json();
    expect(detail.warnings).toHaveLength(1);
    expect(detail.duration_kind).toBe("completed_status");
  });
});

describe("list filters", () => {
  it("filters by step option code, by 'none' and by search text", async () => {
    const exam = (await (await h.listVacancies(req("/api/vacancies?step=selection_exam", "admin"))).json()).items;
    // 900001 was moved to another step by the "editing within scope" test above
    expect(exam.map((x: { position_no: string }) => x.position_no).sort()).toEqual(["900003", "900005", "900006"]);
    const none = (await (await h.listVacancies(req("/api/vacancies?step=none", "admin"))).json()).items;
    expect(none).toHaveLength(3);
    const q = (await (await h.listVacancies(req("/api/vacancies?q=90000", "staffA"))).json()).items;
    expect(q).toHaveLength(3);
  });
});

describe("review form download", () => {
  it("401 without login, 403 for staff, xlsx for admin", async () => {
    expect((await h.reviewForm(req("/api/review-form"))).status).toBe(401);
    expect((await h.reviewForm(req("/api/review-form", "staffA"))).status).toBe(403);
    const res = await h.reviewForm(req("/api/review-form", "admin"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("spreadsheetml");
  });
});
