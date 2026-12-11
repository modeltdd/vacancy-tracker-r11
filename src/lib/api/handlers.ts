import type { Db } from "../db";
import { findActiveAppUser } from "../auth/app-user";
import type { AppUser, IdentityResolver } from "../auth/types";
import { qualityReport } from "../quality/report";
import { buildReviewFormXlsx } from "../quality/review-form";
import {
  AccessError,
  ConflictError,
  ValidationError,
  getVacancy,
  listVacancies,
  updateProgress,
} from "../vacancy/service";

export interface HandlerDeps {
  getDb: () => Promise<Db>;
  resolveIdentity: IdentityResolver;
}

const jsonResponse = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

type Authed = { ok: true; user: AppUser; db: Db } | { ok: false; res: Response };

/**
 * Server-side gate for every staff endpoint:
 *   401 – no valid session / token
 *   403 – signed in but not an active app_user
 */
async function authenticate(deps: HandlerDeps, req: Request): Promise<Authed> {
  const identity = await deps.resolveIdentity(req);
  if (!identity) return { ok: false, res: jsonResponse(401, { error: "unauthorized" }) };
  const db = await deps.getDb();
  const user = await findActiveAppUser(db, identity);
  if (!user) return { ok: false, res: jsonResponse(403, { error: "no_access" }) };
  return { ok: true, user, db };
}

function errorResponse(e: unknown): Response {
  if (e instanceof AccessError) return jsonResponse(e.status, { error: e.status === 403 ? "forbidden" : "not_found" });
  if (e instanceof ValidationError) return jsonResponse(422, { error: "validation", issues: e.issues });
  if (e instanceof ConflictError) return jsonResponse(409, { error: "conflict", message: e.message });
  console.error(e);
  return jsonResponse(500, { error: "internal" });
}

const intParam = (v: string | null) => (v && /^\d+$/.test(v) ? Number(v) : undefined);

export function makeHandlers(deps: HandlerDeps) {
  return {
    /** GET /api/vacancies */
    async listVacancies(req: Request): Promise<Response> {
      const a = await authenticate(deps, req);
      if (!a.ok) return a.res;
      try {
        const q = new URL(req.url).searchParams;
        const items = await listVacancies(a.db, a.user, {
          provinceId: intParam(q.get("province_id")),
          step: q.get("step") ?? undefined,
          flagged: q.get("flagged") === "1",
          limit: intParam(q.get("limit")),
          offset: intParam(q.get("offset")),
          q: q.get("q") ?? undefined,
        });
        return jsonResponse(200, { items });
      } catch (e) {
        return errorResponse(e);
      }
    },

    /** GET /api/vacancies/:id */
    async getVacancy(req: Request, id: string): Promise<Response> {
      const a = await authenticate(deps, req);
      if (!a.ok) return a.res;
      try {
        return jsonResponse(200, await getVacancy(a.db, a.user, id));
      } catch (e) {
        return errorResponse(e);
      }
    },

    /** GET /api/quality — import reconciliation + data quality (admin only: covers rows outside any scope) */
    async quality(req: Request): Promise<Response> {
      const a = await authenticate(deps, req);
      if (!a.ok) return a.res;
      if (a.user.role !== "admin") return jsonResponse(403, { error: "forbidden" });
      try {
        return jsonResponse(200, await qualityReport(a.db));
      } catch (e) {
        return errorResponse(e);
      }
    },

    /** GET /api/review-form — answer sheet (xlsx) for the data owner; admin only */
    async reviewForm(req: Request): Promise<Response> {
      const a = await authenticate(deps, req);
      if (!a.ok) return a.res;
      if (a.user.role !== "admin") return jsonResponse(403, { error: "forbidden" });
      try {
        const buf = await buildReviewFormXlsx(a.db);
        return new Response(new Uint8Array(buf), {
          status: 200,
          headers: {
            "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "content-disposition": `attachment; filename="review-form.xlsx"`,
            "cache-control": "no-store",
          },
        });
      } catch (e) {
        return errorResponse(e);
      }
    },

    /** PATCH /api/vacancies/:id/progress */
    async patchProgress(req: Request, id: string): Promise<Response> {
      const a = await authenticate(deps, req);
      if (!a.ok) return a.res;
      // JSON only: forces a CORS preflight for cross-site requests (CSRF defence for cookie sessions)
      if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) {
        return jsonResponse(415, { error: "unsupported_media_type" });
      }
      let body: unknown;
      try {
        body = await req.json();
      } catch {
        return jsonResponse(400, { error: "invalid_json" });
      }
      try {
        return jsonResponse(200, await updateProgress(a.db, a.user, id, body));
      } catch (e) {
        return errorResponse(e);
      }
    },
  };
}

export type Handlers = ReturnType<typeof makeHandlers>;
