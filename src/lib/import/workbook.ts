import ExcelJS from "exceljs";

export const COLUMNS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("") as Col[];
export type Col =
  | "A" | "B" | "C" | "D" | "E" | "F" | "G" | "H" | "I" | "J" | "K" | "L" | "M"
  | "N" | "O" | "P" | "Q" | "R" | "S" | "T" | "U" | "V" | "W" | "X" | "Y" | "Z";

/** A source cell exactly as stored in the workbook (value + type, formula text if any). */
export interface RawCell {
  t: "string" | "number" | "boolean" | "date" | "formula" | "richtext" | "hyperlink" | "error";
  v: string | number | boolean | null;
  /** formula text; shared formulas are recorded as "shared:<master cell>" */
  f?: string;
  href?: string;
}

export type RawRow = Partial<Record<Col, RawCell>>;

export interface SheetRow {
  sheetRowNo: number;
  raw: RawRow;
}

export interface ParsedWorkbook {
  sheetName: string;
  headers: RawRow;
  rows: SheetRow[]; // every row from 2 to the last row ExcelJS reports, including blank ones
  sheet5: { steps: string[]; durations: string[] };
}

export const MAIN_SHEET_NAME = " เขต "; // note: the source sheet name has surrounding spaces

function toRaw(value: ExcelJS.CellValue): RawCell | undefined {
  if (value === null || value === undefined) return undefined;
  if (typeof value === "string") return { t: "string", v: value };
  if (typeof value === "number") return { t: "number", v: value };
  if (typeof value === "boolean") return { t: "boolean", v: value };
  if (value instanceof Date) return { t: "date", v: value.toISOString() };
  if (typeof value === "object") {
    if ("formula" in value || "sharedFormula" in value) {
      const fv = value as ExcelJS.CellFormulaValue & { sharedFormula?: string };
      const result = fv.result;
      let v: RawCell["v"] = null;
      if (result instanceof Date) v = result.toISOString();
      else if (result !== undefined && result !== null && typeof result === "object")
        v = "error" in result ? String((result as { error: string }).error) : null;
      else v = (result as string | number | boolean | undefined) ?? null;
      const f = fv.formula ? fv.formula : `shared:${fv.sharedFormula}`;
      return { t: "formula", v, f };
    }
    if ("richText" in value) {
      return { t: "richtext", v: value.richText.map((p) => p.text).join("") };
    }
    if ("hyperlink" in value) {
      const h = value as ExcelJS.CellHyperlinkValue;
      return { t: "hyperlink", v: typeof h.text === "string" ? h.text : String(h.text), href: h.hyperlink };
    }
    if ("error" in value) return { t: "error", v: String((value as ExcelJS.CellErrorValue).error) };
  }
  return { t: "string", v: String(value) };
}

export function readRow(row: ExcelJS.Row): RawRow {
  const out: RawRow = {};
  COLUMNS.forEach((col, i) => {
    const raw = toRaw(row.getCell(i + 1).value);
    if (raw) out[col] = raw;
  });
  return out;
}

/** Text of a raw cell (formula → cached result). Returns null for missing cells. */
export function cellText(cell: RawCell | undefined): string | null {
  if (!cell || cell.v === null || cell.v === undefined) return null;
  return String(cell.v);
}

/** Trimmed text, or null when empty/whitespace. */
export function cellValue(cell: RawCell | undefined): string | null {
  const t = cellText(cell);
  if (t === null) return null;
  const s = t.trim();
  return s === "" ? null : s;
}

export async function parseWorkbook(input: string | Buffer | ArrayBuffer): Promise<ParsedWorkbook> {
  const wb = new ExcelJS.Workbook();
  if (typeof input === "string") await wb.xlsx.readFile(input);
  else await wb.xlsx.load(input as ArrayBuffer);

  const ws = wb.getWorksheet(MAIN_SHEET_NAME) ?? wb.worksheets[0];
  if (!ws) throw new Error("workbook has no worksheets");

  const rows: SheetRow[] = [];
  for (let r = 2; r <= ws.rowCount; r++) rows.push({ sheetRowNo: r, raw: readRow(ws.getRow(r)) });

  const s5 = wb.getWorksheet("Sheet5");
  const steps: string[] = [];
  const durations: string[] = [];
  if (s5) {
    for (let r = 1; r <= s5.rowCount; r++) {
      const row = s5.getRow(r);
      const b = cellValue(toRaw(row.getCell(1).value)); // column A: steps
      const d = cellValue(toRaw(row.getCell(3).value)); // column C: durations
      if (b) steps.push(b);
      if (d) durations.push(d);
    }
  }

  return { sheetName: ws.name, headers: readRow(ws.getRow(1)), rows, sheet5: { steps, durations } };
}
