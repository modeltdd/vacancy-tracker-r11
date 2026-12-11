import { cellText, cellValue, type Col, type RawRow, type SheetRow } from "./workbook";

import { optionKey, progressWarnings, type DurationRef, type StepRef } from "../vacancy/consistency";

export type RowKind = "vacancy" | "incomplete" | "blank";

export type FlagCode =
  | "unknown_unit"
  | "duplicate_position_no"
  | "conflicting_status"
  | "no_position_no"
  | "nonnumeric_row_label"
  | "unknown_step"
  | "unknown_duration"
  | "dates_out_of_order"
  | "non_date_value";

export interface Flag {
  code: FlagCode;
  detail: Record<string, unknown>;
}

export interface MasterLabels {
  /** step label → is it the "success" step */
  /** keyed by optionKey(label) */
  steps: Map<string, StepRef & { id: number }>;
  durations: Map<string, DurationRef & { id: number }>;
}

export interface VacancyDraft {
  rowLabel: string | null;
  positionNo: string;
  letterRef: string | null;
  letterRefRaw: string | null;
  healthRegion: string | null;
  province: string | null;
  unit: { parentOrg: string | null; prefix: string | null; name: string } | null;
  unitKey: string | null;
  section: string | null;
  adminTitle: string | null;
  jobLine: string | null;
  expertise: string | null;
  posType: string | null;
  posLevel: string | null;
  vacancyPeriod: string | null;
  levelGroup: string | null;
  entryMethod: string | null;
  cause: { label: string; raw: string } | null;
  condition: { label: string; raw: string } | null;
  progress: {
    stepId: number | null;
    durationId: number | null;
    proposalDate: string | null;
    effectiveDate: string | null;
    note: string | null;
    rawT: string | null;
    rawU: string | null;
    rawV: string | null;
    rawW: string | null;
    rawZ: string | null;
  };
}

export interface ClassifiedRow extends SheetRow {
  kind: RowKind;
  vacancy: VacancyDraft | null;
  flags: Flag[];
}

/**
 * Columns that carry entered data. X/Y are formulas copied down the sheet (COUNTA / IF), so a row
 * that only has X/Y is "blank". Z (หมายเหตุ) is entered data: a row with only a note is "incomplete".
 */
export const DATA_COLS: Col[] = "ABCDEFGHIJKLMNOPQRSTUVWZ".split("") as Col[];

export function rowKind(raw: RawRow): RowKind {
  if (cellValue(raw.B) !== null) return "vacancy";
  return DATA_COLS.some((c) => cellValue(raw[c]) !== null) ? "incomplete" : "blank";
}

/** Remove in-cell line breaks and collapse runs of spaces (Thai text wraps mid-word in the source). */
export function normaliseLabel(s: string): string {
  return s.replace(/\r?\n/g, "").replace(/\s+/g, " ").trim();
}

const THAI_MONTHS = [
  "มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน",
  "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม",
];

function isoDate(y: number, m: number, d: number): string | null {
  if (y > 2400) y -= 543; // Buddhist era
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
}

/**
 * Strict date parsing for V/W. Accepts real date cells, d/m/yyyy, yyyy-mm-dd and "d <Thai month> yyyy".
 * Anything else (e.g. "3 เดือน", "ภายใน 31 ตุลาคม 2569") is NOT a date and is kept only as raw text.
 */
export function parseDateCell(cell: RawRow[Col]): string | null {
  if (!cell) return null;
  if (cell.t === "date" && typeof cell.v === "string") return cell.v.slice(0, 10);
  const s = cellValue(cell);
  if (!s) return null;
  let m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (m) return isoDate(+m[3], +m[2], +m[1]);
  m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) return isoDate(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})\s+(\S+)\s+(\d{4})$/.exec(s);
  if (m) {
    const month = THAI_MONTHS.indexOf(m[2]) + 1;
    if (month > 0) return isoDate(+m[3], month, +m[1]);
  }
  return null;
}

export function classifyRows(rows: SheetRow[], master: MasterLabels): ClassifiedRow[] {
  const out: ClassifiedRow[] = rows.map((r) => ({ ...r, kind: rowKind(r.raw), vacancy: null, flags: [] }));

  // duplicate position numbers among vacancy rows
  const byNo = new Map<string, number[]>();
  for (const r of out) {
    if (r.kind !== "vacancy") continue;
    const no = cellValue(r.raw.B)!;
    byNo.set(no, [...(byNo.get(no) ?? []), r.sheetRowNo]);
  }

  for (const r of out) {
    const raw = r.raw;
    if (r.kind === "incomplete") {
      const present: Record<string, string> = {};
      for (const c of DATA_COLS) {
        const v = cellValue(raw[c]);
        if (v !== null) present[c] = v;
      }
      r.flags.push({ code: "no_position_no", detail: { columns: present } });
      continue;
    }
    if (r.kind !== "vacancy") continue;

    const v = (c: Col) => cellValue(raw[c]);
    const positionNo = v("B")!;

    const province = v("E");
    const parentOrg = v("F");
    const prefix = v("G");
    const unitName = v("H");
    const unit = unitName ? { parentOrg, prefix, name: unitName } : null;
    const unitKey = unit ? [province ?? "", parentOrg ?? "", prefix ?? "", unitName].join("␟") : null;

    const rawT = cellText(raw.T);
    const rawU = cellText(raw.U);
    const rawV = cellText(raw.V);
    const rawW = cellText(raw.W);
    const rawZ = cellText(raw.Z);
    const stepLabel = v("T");
    const durationLabel = v("U");
    // match options ignoring repeated whitespace; raw text is kept verbatim in raw_t / raw_u
    const step = stepLabel ? master.steps.get(optionKey(stepLabel)) : undefined;
    const duration = durationLabel ? master.durations.get(optionKey(durationLabel)) : undefined;
    let proposalDate = parseDateCell(raw.V);
    let effectiveDate = parseDateCell(raw.W);
    // V after W cannot both be right; keep neither as a date (raw text stays) and flag it.
    const datesOutOfOrder = !!(proposalDate && effectiveDate && proposalDate > effectiveDate);
    if (datesOutOfOrder) {
      r.flags.push({ code: "dates_out_of_order", detail: { V: rawV, W: rawW } });
      proposalDate = null;
      effectiveDate = null;
    }

    const causeRaw = cellText(raw.R);
    const condRaw = cellText(raw.S);
    const letterRaw = cellText(raw.C);

    r.vacancy = {
      rowLabel: cellText(raw.A),
      positionNo,
      letterRef: letterRaw ? normaliseLabel(letterRaw) : null,
      letterRefRaw: letterRaw,
      healthRegion: v("D"),
      province,
      unit,
      unitKey,
      section: v("I"),
      adminTitle: v("J"),
      jobLine: v("K"),
      expertise: v("L"),
      posType: v("M"),
      posLevel: v("N"),
      vacancyPeriod: v("O"),
      levelGroup: v("P"),
      entryMethod: v("Q"),
      cause: causeRaw && causeRaw.trim() ? { label: normaliseLabel(causeRaw), raw: causeRaw } : null,
      condition: condRaw && condRaw.trim() ? { label: normaliseLabel(condRaw), raw: condRaw } : null,
      progress: {
        stepId: step?.id ?? null,
        durationId: duration?.id ?? null,
        proposalDate,
        effectiveDate: effectiveDate,
        note: v("Z"),
        rawT, rawU, rawV, rawW, rawZ,
      },
    };

    // ---- flags (nothing is dropped; these only feed the review list)
    if (!province && !parentOrg && !unitName) {
      r.flags.push({ code: "unknown_unit", detail: {} });
    }
    const dupRows = byNo.get(positionNo)!;
    if (dupRows.length > 1) {
      r.flags.push({ code: "duplicate_position_no", detail: { position_no: positionNo, sheet_rows: dupRows } });
    }
    const a = v("A");
    if (a !== null && !(raw.A?.t === "number")) {
      r.flags.push({ code: "nonnumeric_row_label", detail: { value: a } });
    }
    if (stepLabel && !step) r.flags.push({ code: "unknown_step", detail: { value: stepLabel } });
    if (durationLabel && !duration) {
      r.flags.push({ code: "unknown_duration", detail: { value: durationLabel } });
    }
    // T vs U meaning conflicts: flagged for review only; values are kept as they are
    for (const w of progressWarnings(step ?? null, duration ?? null)) {
      r.flags.push({ code: "conflicting_status", detail: { T: stepLabel, U: durationLabel, rule: w.code } });
    }
    // one flag per CELL (V and W counted separately); unique rows are derived in the report
    if (v("V") !== null && proposalDate === null && !datesOutOfOrder) {
      r.flags.push({ code: "non_date_value", detail: { column: "V", value: rawV } });
    }
    if (v("W") !== null && effectiveDate === null && !datesOutOfOrder) {
      r.flags.push({ code: "non_date_value", detail: { column: "W", value: rawW } });
    }
  }
  return out;
}
