import { z } from "zod";
import type { Db, Queryable } from "../db";
import type { AppUser } from "../auth/types";
import { progressWarnings, type DurationRef } from "./consistency";
import { scopePredicate } from "./scope";

/** Today's date in Thailand (YYYY-MM-DD). */
export function todayBangkok(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(now);
}

export class AccessError extends Error {
  constructor(public status: 403 | 404, message: string) {
    super(message);
  }
}
export class ValidationError extends Error {
  constructor(public issues: unknown) {
    super("validation failed");
  }
}
export class ConflictError extends Error {}

export interface VacancyListItem {
  id: string;
  position_no: string | null;
  province: string | null;
  unit_name: string | null;
  job_line: string | null;
  step: string | null;
  step_code: string | null;
  due_status: string;
  due_status_th: string;
  open_flags: number;
}

export interface ListFilters {
  provinceId?: number;
  /** step.code, or 'none' for no step */
  step?: string;
  flagged?: boolean;
  /** search position number or unit name */
  q?: string;
  limit?: number;
  offset?: number;
}

export async function listVacancies(
  db: Queryable,
  user: AppUser,
  f: ListFilters = {},
  asOf = todayBangkok(),
): Promise<VacancyListItem[]> {
  const scope = scopePredicate(user, 2);
  const params: unknown[] = [asOf, ...scope.params];
  const where = [scope.sql];
  if (f.provinceId !== undefined) {
    params.push(f.provinceId);
    where.push(`v.province_id = $${params.length}`);
  }
  if (f.step === "none") where.push(`p.step_id is null`);
  else if (f.step) {
    params.push(f.step);
    where.push(`s.code = $${params.length}`);
  }
  if (f.flagged) where.push(`exists (select 1 from review_flag rf join flag_type ft on ft.code = rf.flag_type
                                     where rf.vacancy_id = v.id and rf.status = 'open' and ft.severity = 'review')`);
  if (f.q && f.q.trim()) {
    params.push(`%${f.q.trim().replace(/[\\%_]/g, (m) => "\\" + m)}%`);
    where.push(`(v.position_no ilike $${params.length} or u.name ilike $${params.length})`);
  }
  params.push(Math.min(f.limit ?? 100, 1000), f.offset ?? 0);
  return db.query<VacancyListItem>(
    `select v.id, v.position_no, pr.name as province, u.name as unit_name, jl.name as job_line,
            s.label as step, s.code as step_code, d.status as due_status, d.status_th as due_status_th,
            (select count(*)::int from review_flag rf where rf.vacancy_id = v.id and rf.status = 'open') as open_flags
     from vacancy v
     join progress p on p.vacancy_id = v.id
     left join province pr on pr.id = v.province_id
     left join unit u on u.id = v.unit_id
     left join job_line jl on jl.id = v.job_line_id
     left join step s on s.id = p.step_id
     left join vacancy_due_status($1::date) d on d.vacancy_id = v.id
     where ${where.join(" and ")}
     order by pr.name nulls last, u.name nulls last, v.position_no
     limit $${params.length - 1} offset $${params.length}`,
    params,
  );
}

/** Returns 'ok' when the vacancy exists and is in the user's scope; throws AccessError otherwise. */
export async function assertVacancyAccess(db: Queryable, user: AppUser, vacancyId: string): Promise<void> {
  if (!z.string().uuid().safeParse(vacancyId).success) throw new AccessError(404, "not found");
  const scope = scopePredicate(user, 2);
  const rows = await db.query<{ allowed: boolean }>(
    `select (${scope.sql}) as allowed from vacancy v where v.id = $1`,
    [vacancyId, ...scope.params],
  );
  if (!rows.length) throw new AccessError(404, "not found");
  if (!rows[0].allowed) throw new AccessError(403, "forbidden");
}

export async function getVacancy(db: Queryable, user: AppUser, vacancyId: string, asOf = todayBangkok()) {
  await assertVacancyAccess(db, user, vacancyId);
  const [row] = await db.query(
    `select v.*, pr.name as province, u.name as unit_name, u.parent_org, u.prefix,
            jl.name as job_line, lr.code as letter_ref,
            p.step_id, s.label as step, s.code as step_code, p.duration_id, du.label as duration,
            du.code as duration_code, du.kind as duration_kind, du.fixed_due::text as duration_fixed_due,
            p.proposal_date::text, p.effective_date::text, p.note, p.raw_t, p.raw_u, p.raw_v, p.raw_w, p.raw_z,
            p.version, p.updated_at, d.due_date::text, d.status as due_status, d.status_th as due_status_th,
            sr.sheet_name, sr.sheet_row_no, sr.raw as source_raw
     from vacancy v
     join progress p on p.vacancy_id = v.id
     join source_row sr on sr.id = v.source_row_id
     left join province pr on pr.id = v.province_id
     left join unit u on u.id = v.unit_id
     left join job_line jl on jl.id = v.job_line_id
     left join letter_ref lr on lr.id = v.letter_ref_id
     left join step s on s.id = p.step_id
     left join duration du on du.id = p.duration_id
     left join vacancy_due_status($2::date) d on d.vacancy_id = v.id
     where v.id = $1`,
    [vacancyId, asOf],
  );
  const flags = await db.query(
    `select rf.id, rf.flag_type, ft.label_th, ft.severity, rf.detail, rf.status, rf.resolution_note
     from review_flag rf join flag_type ft on ft.code = rf.flag_type
     where rf.vacancy_id = $1 order by rf.created_at`,
    [vacancyId],
  );
  const history = await db.query(
    `select cl.field, cl.old_value, cl.new_value, cl.reason, cl.changed_at::text, au.email as changed_by
     from change_log cl left join app_user au on au.id = cl.changed_by
     where cl.vacancy_id = $1 order by cl.changed_at desc, cl.id desc limit 100`,
    [vacancyId],
  );
  const r = row as Record<string, unknown>;
  const warnings = progressWarnings(
    r.step_code ? { code: String(r.step_code), label: String(r.step) } : null,
    r.duration_code ? { code: String(r.duration_code), label: String(r.duration), kind: r.duration_kind as DurationRef["kind"] } : null,
  );
  return { ...row, flags, history, warnings };
}

/**
 * Count per step option (24 options in the confirmed order + "ไม่มีข้อมูล") within the user's scope,
 * or the whole data set when user is null. No grouping: grouping is not confirmed.
 */
export async function countByStep(db: Queryable, user: AppUser | null) {
  const scope = user ? scopePredicate(user, 1) : { sql: "true", params: [] };
  return db.query<{ code: string; label: string; n: number }>(
    `select coalesce(s.code, 'none') as code, coalesce(s.label, 'ไม่มีข้อมูล') as label, count(*)::int as n
     from vacancy v
     join progress p on p.vacancy_id = v.id
     left join step s on s.id = p.step_id
     where ${scope.sql}
     group by 1, 2, s.sort_order
     order by s.sort_order nulls last`,
    scope.params,
  );
}

// ---------------------------------------------------------------- progress update

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "ต้องเป็นวันที่รูปแบบ YYYY-MM-DD (ค.ศ.)")
  .refine((s) => !Number.isNaN(Date.parse(s + "T00:00:00Z")) && new Date(s + "T00:00:00Z").toISOString().startsWith(s), "วันที่ไม่ถูกต้อง");

export const progressPatchSchema = z
  .object({
    step_id: z.number().int().positive().nullable().optional(),
    duration_id: z.number().int().positive().nullable().optional(),
    proposal_date: isoDate.nullable().optional(),
    effective_date: isoDate.nullable().optional(),
    note: z.string().max(2000).nullable().optional(),
    /** optimistic lock: the progress.version the client last saw */
    version: z.number().int().positive(),
    reason: z.string().max(500).optional(),
  })
  .strict();

export type ProgressPatch = z.infer<typeof progressPatchSchema>;

const EDITABLE = ["step_id", "duration_id", "proposal_date", "effective_date", "note"] as const;

export async function updateProgress(db: Db, user: AppUser, vacancyId: string, body: unknown) {
  const parsed = progressPatchSchema.safeParse(body);
  if (!parsed.success) throw new ValidationError(parsed.error.issues);
  const patch = parsed.data;

  return db.transaction(async (tx) => {
    await assertVacancyAccess(tx, user, vacancyId);
    const [cur] = await tx.query<Record<string, unknown> & { version: number }>(
      `select step_id, duration_id, proposal_date::text, effective_date::text, note, version
       from progress where vacancy_id = $1 for update`,
      [vacancyId],
    );
    if (cur.version !== patch.version) throw new ConflictError("ข้อมูลถูกแก้ไขโดยผู้อื่นแล้ว กรุณาโหลดใหม่");

    const next: Record<string, unknown> = { ...cur };
    for (const k of EDITABLE) if (patch[k] !== undefined) next[k] = patch[k];

    if (next.proposal_date && next.effective_date && String(next.proposal_date) > String(next.effective_date)) {
      throw new ValidationError([{ path: ["proposal_date"], message: "วันที่เสนอประกาศ/คำสั่งต้องไม่หลังวันที่คำสั่งมีผล" }]);
    }
    let stepRef: { code: string; label: string } | null = null;
    let durationRef: DurationRef | null = null;
    if (next.step_id != null) {
      [stepRef] = await tx.query<{ code: string; label: string }>(`select code, label from step where id = $1`, [next.step_id]);
      if (!stepRef) throw new ValidationError([{ path: ["step_id"], message: "ไม่พบขั้นตอนนี้" }]);
    }
    if (next.duration_id != null) {
      [durationRef] = await tx.query<DurationRef>(`select code, label, kind from duration where id = $1`, [next.duration_id]);
      if (!durationRef) throw new ValidationError([{ path: ["duration_id"], message: "ไม่พบระยะเวลานี้" }]);
    }
    // warnings never block the save and never change any value
    const warnings = progressWarnings(stepRef, durationRef);

    const changed = EDITABLE.filter((k) => (cur[k] ?? null) !== (next[k] ?? null));
    if (!changed.length) return { changed: [], version: cur.version, warnings };

    const [{ version }] = await tx.query<{ version: number }>(
      `update progress
         set step_id = $2, duration_id = $3, proposal_date = $4::date, effective_date = $5::date, note = $6,
             version = version + 1, updated_by = $7, updated_at = now()
       where vacancy_id = $1
       returning version`,
      [vacancyId, next.step_id ?? null, next.duration_id ?? null, next.proposal_date ?? null,
        next.effective_date ?? null, next.note ?? null, user.id],
    );
    await tx.query(
      `insert into change_log (vacancy_id, field, old_value, new_value, changed_by, reason)
       select $1, x->>'field', x->>'old', x->>'new', $2, $3 from jsonb_array_elements($4::jsonb) as t(x)`,
      [vacancyId, user.id, patch.reason ?? null,
        JSON.stringify(changed.map((k) => ({
          field: k,
          old: cur[k] == null ? null : String(cur[k]),
          new: next[k] == null ? null : String(next[k]),
        })))],
    );
    return { changed, version, warnings };
  });
}

/** Provinces the user may see (for filter dropdowns). */
export async function provincesInScope(db: Queryable, user: AppUser) {
  const scope = scopePredicate(user, 1);
  return db.query<{ id: number; name: string; n: number }>(
    `select pr.id, pr.name, count(*)::int n from vacancy v join province pr on pr.id = v.province_id
     where ${scope.sql} group by pr.id, pr.name order by pr.name`,
    scope.params,
  );
}

export async function masterOptions(db: Queryable) {
  const steps = await db.query<{ id: number; code: string; label: string }>(
    `select id, code, label from step order by sort_order`);
  const durations = await db.query<{ id: number; code: string; label: string; kind: DurationRef["kind"]; months: number | null; fixed_due: string | null }>(
    `select id, code, label, kind, months, fixed_due::text from duration order by sort_order`);
  return { steps, durations };
}

export interface DueSummary {
  ruleConfirmed: boolean;
  total: number;
  /** items whose due date can be computed under the confirmed rule (0 while unconfirmed) */
  assessable: number;
  unassessable: number;
  /** null while the rule is unconfirmed — show "ยังไม่ยืนยันเกณฑ์", never 0 */
  overdue: number | null;
  onTrack: number | null;
}

export async function dueSummary(db: Queryable, user: AppUser | null, asOf = todayBangkok()): Promise<DueSummary> {
  const scope = user ? scopePredicate(user, 2) : { sql: "true", params: [] };
  const [rule] = await db.query<{ confirmed: boolean; start_date: string | null }>(
    `select confirmed, start_date::text from due_rule where id = 1`);
  const [r] = await db.query<{ total: number; unassessable: number; overdue: number; on_track: number }>(
    `select count(*)::int total,
            count(*) filter (where d.status = 'unassessable')::int unassessable,
            count(*) filter (where d.status = 'overdue')::int overdue,
            count(*) filter (where d.status = 'on_track')::int on_track
     from vacancy v join vacancy_due_status($1::date) d on d.vacancy_id = v.id
     where ${scope.sql}`,
    [asOf, ...scope.params],
  );
  const confirmed = !!rule?.confirmed && !!rule.start_date;
  return {
    ruleConfirmed: confirmed,
    total: r.total,
    assessable: r.total - r.unassessable,
    unassessable: r.unassessable,
    overdue: confirmed ? r.overdue : null,
    onTrack: confirmed ? r.on_track : null,
  };
}
