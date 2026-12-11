import type { Queryable } from "../db";

export interface FlagSummary {
  code: string;
  label_th: string;
  severity: "review" | "info";
  /** number of flag records (a row can carry several flags of one type, e.g. V and W) */
  flags: number;
  /** distinct source rows carrying this flag */
  rows: number;
  /** distinct vacancy ids carrying this flag (0 for rows that are not vacancies) */
  vacancies: number;
}

export interface QualityReport {
  batch: {
    id: string;
    source_filename: string;
    source_sha256: string;
    sheet_name: string;
    first_row_no: number;
    last_row_no: number;
    imported_at: string;
  } | null;
  sourceRows: { total: number; vacancy: number; incomplete: number; blank: number };
  blankRows: number[];
  incompleteRows: { sheet_row_no: number; columns: Record<string, string> }[];
  vacancies: {
    total: number;
    /** distinct vacancy ids with at least one open review-severity flag */
    reviewItems: number;
    clean: number;
  };
  /** review items that are source rows without a vacancy (no position number) */
  reviewRowsWithoutVacancy: number;
  flags: FlagSummary[];
  nonDate: { V: number; W: number; cells: number; rows: number };
}

/** Import reconciliation + data quality. Counts items by unique id and keeps flag counts separate. */
export async function qualityReport(db: Queryable): Promise<QualityReport> {
  const [batch] = await db.query<NonNullable<QualityReport["batch"]>>(
    `select id, source_filename, source_sha256, sheet_name, first_row_no, last_row_no, imported_at::text
     from import_batch order by imported_at desc limit 1`,
  );
  const [kinds] = await db.query<QualityReport["sourceRows"]>(
    `select count(*)::int total,
            count(*) filter (where row_kind = 'vacancy')::int vacancy,
            count(*) filter (where row_kind = 'incomplete')::int incomplete,
            count(*) filter (where row_kind = 'blank')::int blank
     from source_row`,
  );
  const blankRows = (
    await db.query<{ n: number }>(`select sheet_row_no n from source_row where row_kind = 'blank' order by 1`)
  ).map((r) => r.n);
  const incompleteRows = await db.query<{ sheet_row_no: number; columns: Record<string, string> }>(
    `select sr.sheet_row_no, coalesce(rf.detail->'columns', '{}'::jsonb) as columns
     from source_row sr left join review_flag rf on rf.source_row_id = sr.id and rf.flag_type = 'no_position_no'
     where sr.row_kind = 'incomplete' order by 1`,
  );
  const [vac] = await db.query<{ total: number; review_items: number }>(
    `select count(*)::int total,
            count(*) filter (where exists (
              select 1 from review_flag rf join flag_type ft on ft.code = rf.flag_type
              where rf.vacancy_id = v.id and rf.status = 'open' and ft.severity = 'review'))::int review_items
     from vacancy v`,
  );
  const [noVac] = await db.query<{ n: number }>(
    `select count(distinct rf.source_row_id)::int n from review_flag rf join flag_type ft on ft.code = rf.flag_type
     where rf.vacancy_id is null and rf.status = 'open' and ft.severity = 'review'`,
  );
  const flags = await db.query<FlagSummary>(
    `select ft.code, ft.label_th, ft.severity,
            count(rf.id)::int flags,
            count(distinct rf.source_row_id)::int rows,
            count(distinct rf.vacancy_id)::int vacancies
     from flag_type ft left join review_flag rf on rf.flag_type = ft.code and rf.status = 'open'
     group by ft.code, ft.label_th, ft.severity
     order by ft.severity desc, count(rf.id) desc, ft.code`,
  );
  const [nd] = await db.query<QualityReport["nonDate"]>(
    `select count(*) filter (where detail->>'column' = 'V')::int "V",
            count(*) filter (where detail->>'column' = 'W')::int "W",
            count(*)::int cells,
            count(distinct source_row_id)::int "rows"
     from review_flag where flag_type = 'non_date_value' and status = 'open'`,
  );
  return {
    batch: batch ?? null,
    sourceRows: kinds,
    blankRows,
    incompleteRows,
    vacancies: { total: vac.total, reviewItems: vac.review_items, clean: vac.total - vac.review_items },
    reviewRowsWithoutVacancy: noVac.n,
    flags,
    nonDate: nd,
  };
}
