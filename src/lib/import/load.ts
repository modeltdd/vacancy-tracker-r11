import { createHash } from "node:crypto";
import type { Db, Queryable } from "../db";
import { optionKey, type DurationRef } from "../vacancy/consistency";
import { classifyRows, type ClassifiedRow, type MasterLabels } from "./classify";
import type { ParsedWorkbook } from "./workbook";

export interface ImportOptions {
  filename: string;
  fileBytes: Buffer;
  fiscalYear?: number;
  importedBy?: string;
}

export interface ImportResult {
  /** true when this exact file (same SHA-256) was already imported: nothing was written */
  skipped: boolean;
  batchId: string;
  sha256: string;
  sourceRows: number;
  byKind: Record<string, number>;
  vacancies: number;
  vacanciesWithReviewFlag: number;
  vacanciesClean: number;
  flagCounts: Record<string, number>;
  /** sheet rows that were stored but did not become vacancies */
  blankRows: number[];
  incompleteRows: number[];
}

export function sha256(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export async function loadMasterLabels(db: Queryable): Promise<MasterLabels> {
  const steps = await db.query<{ id: number; code: string; label: string }>(`select id, code, label from step`);
  const durations = await db.query<{ id: number; code: string; label: string; kind: DurationRef["kind"] }>(
    `select id, code, label, kind from duration`);
  return {
    steps: new Map(steps.map((s) => [optionKey(s.label), s])),
    durations: new Map(durations.map((d) => [optionKey(d.label), d])),
  };
}

const json = (v: unknown) => JSON.stringify(v);

async function upsertNames(tx: Queryable, table: string, col: string, names: string[]) {
  if (!names.length) return new Map<string, number>();
  await tx.query(
    `insert into ${table} (${col}) select distinct x from jsonb_array_elements_text($1::jsonb) as t(x)
     on conflict (${col}) do nothing`,
    [json(names)],
  );
  const rows = await tx.query<{ id: number; k: string }>(
    `select id, ${col} as k from ${table} where ${col} in (select jsonb_array_elements_text($1::jsonb))`,
    [json(names)],
  );
  return new Map(rows.map((r) => [r.k, r.id]));
}

async function upsertLabelled(tx: Queryable, table: string, items: { label: string; raw: string }[]) {
  const uniq = [...new Map(items.map((i) => [i.label, i])).values()];
  if (!uniq.length) return new Map<string, number>();
  await tx.query(
    `insert into ${table} (label, raw_text)
     select x->>'label', x->>'raw' from jsonb_array_elements($1::jsonb) as t(x)
     on conflict (label) do nothing`,
    [json(uniq)],
  );
  const rows = await tx.query<{ id: number; label: string }>(
    `select id, label from ${table} where label in (select jsonb_array_elements($1::jsonb)->>'label')`,
    [json(uniq)],
  );
  return new Map(rows.map((r) => [r.label, r.id]));
}

/**
 * Import one parsed workbook into an EMPTY data set, in a single transaction.
 * Every sheet row (2..last) is stored in source_row; nothing is deleted or merged.
 */
export async function importWorkbook(db: Db, wb: ParsedWorkbook, opts: ImportOptions): Promise<ImportResult> {
  const fileSha = sha256(opts.fileBytes);
  const fiscalYear = opts.fiscalYear ?? 2570;

  return db.transaction(async (tx) => {
    // Re-importing the same file is a no-op (no duplicate rows). A different file needs an explicit --reset.
    await tx.query(`lock table import_batch in exclusive mode`);
    const prev = await tx.query<{ id: string; stats: ImportResult }>(
      `select id, stats from import_batch where source_sha256 = $1 order by imported_at desc limit 1`, [fileSha]);
    if (prev.length) return { ...prev[0].stats, skipped: true, batchId: prev[0].id };
    const existing = await tx.query<{ n: number }>(`select count(*)::int as n from source_row`);
    if (existing[0].n > 0) {
      throw new Error("data from a different source file is already imported — run the import with --reset to replace it");
    }

    const master = await loadMasterLabels(tx);
    const rows: ClassifiedRow[] = classifyRows(wb.rows, master);
    const vac = rows.filter((r) => r.kind === "vacancy");

    const byKind: Record<string, number> = { vacancy: 0, incomplete: 0, blank: 0 };
    for (const r of rows) byKind[r.kind]++;

    const [batch] = await tx.query<{ id: string }>(
      `insert into import_batch (source_filename, source_sha256, source_size, sheet_name, fiscal_year,
                                 first_row_no, last_row_no, imported_by)
       values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
      [
        opts.filename, fileSha, opts.fileBytes.length, wb.sheetName, fiscalYear,
        rows[0]?.sheetRowNo ?? 2, rows.at(-1)?.sheetRowNo ?? 1, opts.importedBy ?? null,
      ],
    );

    // ---- source rows (raw A–Z, verbatim)
    const srcRows = await tx.query<{ id: string; sheet_row_no: number }>(
      `insert into source_row (batch_id, sheet_name, sheet_row_no, row_kind, raw)
       select $1, $2, (x->>'n')::int, x->>'k', x->'raw' from jsonb_array_elements($3::jsonb) as t(x)
       returning id, sheet_row_no`,
      [batch.id, wb.sheetName, json(rows.map((r) => ({ n: r.sheetRowNo, k: r.kind, raw: r.raw })))],
    );
    const srcId = new Map(srcRows.map((r) => [r.sheet_row_no, r.id]));

    // ---- master data
    const drafts = vac.map((r) => r.vacancy!);
    const provinceId = await upsertNames(tx, "province", "name",
      drafts.map((d) => d.province).filter((x): x is string => !!x));
    const jobLineId = await upsertNames(tx, "job_line", "name",
      drafts.map((d) => d.jobLine).filter((x): x is string => !!x));
    const causeId = await upsertLabelled(tx, "vacancy_cause",
      drafts.map((d) => d.cause).filter((x): x is { label: string; raw: string } => !!x));
    const condId = await upsertLabelled(tx, "system_condition",
      drafts.map((d) => d.condition).filter((x): x is { label: string; raw: string } => !!x));

    const letters = [...new Map(drafts.filter((d) => d.letterRef).map((d) => [d.letterRef!, d.letterRefRaw!])).entries()];
    if (letters.length) {
      await tx.query(
        `insert into letter_ref (code, raw_text)
         select x->>0, x->>1 from jsonb_array_elements($1::jsonb) as t(x) on conflict (code) do nothing`,
        [json(letters)],
      );
    }
    const letterId = new Map(
      (await tx.query<{ id: number; code: string }>(`select id, code from letter_ref`)).map((r) => [r.code, r.id]),
    );

    const units = [...new Map(drafts.filter((d) => d.unit).map((d) => [d.unitKey!, d])).values()].map((d) => ({
      key: d.unitKey,
      province_id: d.province ? provinceId.get(d.province) ?? null : null,
      parent_org: d.unit!.parentOrg,
      prefix: d.unit!.prefix,
      name: d.unit!.name,
    }));
    if (units.length) {
      await tx.query(
        `insert into unit (province_id, parent_org, prefix, name, natural_key)
         select (x->>'province_id')::int, x->>'parent_org', x->>'prefix', x->>'name', x->>'key'
         from jsonb_array_elements($1::jsonb) as t(x) on conflict (natural_key) do nothing`,
        [json(units)],
      );
    }
    const unitId = new Map(
      (await tx.query<{ id: number; natural_key: string }>(`select id, natural_key from unit`)).map((r) => [
        r.natural_key, r.id,
      ]),
    );

    // ---- vacancies
    const vacRows = vac.map((r) => {
      const d = r.vacancy!;
      return {
        source_row_id: srcId.get(r.sheetRowNo),
        row_label: d.rowLabel,
        position_no: d.positionNo,
        letter_ref_id: d.letterRef ? letterId.get(d.letterRef) ?? null : null,
        health_region: d.healthRegion,
        province_id: d.province ? provinceId.get(d.province) ?? null : null,
        unit_id: d.unitKey ? unitId.get(d.unitKey) ?? null : null,
        section: d.section,
        admin_title: d.adminTitle,
        job_line_id: d.jobLine ? jobLineId.get(d.jobLine) ?? null : null,
        expertise: d.expertise,
        pos_type: d.posType,
        pos_level: d.posLevel,
        vacancy_period: d.vacancyPeriod,
        level_group: d.levelGroup,
        entry_method: d.entryMethod,
        vacancy_cause_id: d.cause ? causeId.get(d.cause.label) ?? null : null,
        system_condition_id: d.condition ? condId.get(d.condition.label) ?? null : null,
      };
    });
    const inserted = await tx.query<{ id: string; source_row_id: string }>(
      `insert into vacancy (source_row_id, fiscal_year, row_label, position_no, letter_ref_id, health_region,
                            province_id, unit_id, section, admin_title, job_line_id, expertise, pos_type,
                            pos_level, vacancy_period, level_group, entry_method, vacancy_cause_id,
                            system_condition_id)
       select r.source_row_id, $2, r.row_label, r.position_no, r.letter_ref_id, r.health_region, r.province_id,
              r.unit_id, r.section, r.admin_title, r.job_line_id, r.expertise, r.pos_type, r.pos_level,
              r.vacancy_period, r.level_group, r.entry_method, r.vacancy_cause_id, r.system_condition_id
       from jsonb_to_recordset($1::jsonb) as r(
         source_row_id uuid, row_label text, position_no text, letter_ref_id int, health_region text,
         province_id int, unit_id int, section text, admin_title text, job_line_id int, expertise text,
         pos_type text, pos_level text, vacancy_period text, level_group text, entry_method text,
         vacancy_cause_id int, system_condition_id int)
       returning id, source_row_id`,
      [json(vacRows), fiscalYear],
    );
    const vacIdBySrc = new Map(inserted.map((r) => [r.source_row_id, r.id]));

    // ---- progress (1:1)
    const progRows = vac.map((r) => {
      const p = r.vacancy!.progress;
      return {
        vacancy_id: vacIdBySrc.get(srcId.get(r.sheetRowNo)!),
        step_id: p.stepId,
        duration_id: p.durationId,
        proposal_date: p.proposalDate,
        effective_date: p.effectiveDate,
        note: p.note,
        raw_t: p.rawT, raw_u: p.rawU, raw_v: p.rawV, raw_w: p.rawW, raw_z: p.rawZ,
      };
    });
    await tx.query(
      `insert into progress (vacancy_id, step_id, duration_id, proposal_date, effective_date, note,
                             raw_t, raw_u, raw_v, raw_w, raw_z)
       select r.vacancy_id, r.step_id, r.duration_id, r.proposal_date, r.effective_date, r.note,
              r.raw_t, r.raw_u, r.raw_v, r.raw_w, r.raw_z
       from jsonb_to_recordset($1::jsonb) as r(
         vacancy_id uuid, step_id int, duration_id int, proposal_date date, effective_date date, note text,
         raw_t text, raw_u text, raw_v text, raw_w text, raw_z text)`,
      [json(progRows)],
    );

    // ---- review flags
    const flagRows = rows.flatMap((r) =>
      r.flags.map((f) => ({
        source_row_id: srcId.get(r.sheetRowNo),
        vacancy_id: r.kind === "vacancy" ? vacIdBySrc.get(srcId.get(r.sheetRowNo)!) : null,
        flag_type: f.code,
        detail: { sheet_row_no: r.sheetRowNo, ...f.detail },
      })),
    );
    if (flagRows.length) {
      await tx.query(
        `insert into review_flag (source_row_id, vacancy_id, flag_type, detail)
         select r.source_row_id, r.vacancy_id, r.flag_type, r.detail
         from jsonb_to_recordset($1::jsonb) as r(source_row_id uuid, vacancy_id uuid, flag_type text, detail jsonb)`,
        [json(flagRows)],
      );
    }

    const flagCounts: Record<string, number> = {};
    for (const f of flagRows) flagCounts[f.flag_type] = (flagCounts[f.flag_type] ?? 0) + 1;

    const reviewCodes = new Set(
      (await tx.query<{ code: string }>(`select code from flag_type where severity = 'review'`)).map((r) => r.code),
    );
    const withReview = vac.filter((r) => r.flags.some((f) => reviewCodes.has(f.code))).length;

    const result: ImportResult = {
      skipped: false,
      batchId: batch.id,
      sha256: fileSha,
      sourceRows: rows.length,
      byKind,
      vacancies: inserted.length,
      vacanciesWithReviewFlag: withReview,
      vacanciesClean: inserted.length - withReview,
      flagCounts,
      blankRows: rows.filter((r) => r.kind === "blank").map((r) => r.sheetRowNo),
      incompleteRows: rows.filter((r) => r.kind === "incomplete").map((r) => r.sheetRowNo),
    };
    await tx.query(`update import_batch set stats = $2::jsonb where id = $1`, [batch.id, json(result)]);
    return result;
  });
}

/** Delete all imported data (keeps master lists, users and scopes). */
export async function resetImportedData(db: Db): Promise<void> {
  await db.exec(`
    delete from review_flag;
    delete from change_log;
    delete from progress;
    delete from vacancy;
    delete from source_row;
    delete from import_batch;
  `);
}
