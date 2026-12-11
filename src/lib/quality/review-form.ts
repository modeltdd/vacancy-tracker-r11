import ExcelJS from "exceljs";
import type { Queryable } from "../db";

/**
 * Answer sheet for the data owner: one row per field that needs confirmation.
 * The original value is always shown as imported; nothing in the system is changed by this export.
 */
export interface ReviewFormRow {
  ref: string; // review_flag id (do not edit — used to record answers later)
  issue: string;
  sheetRow: string;
  positionNo: string;
  field: string;
  original: string;
}

const COL_TH: Record<string, string> = {
  A: "A ลำดับ", B: "B เลขที่ตำแหน่ง", E: "E จังหวัด", F: "F สังกัดหน่วยงาน", G: "G คำนำหน้าส่วน", H: "H ชื่อส่วนราชการ",
  T: "T ขั้นตอนการดำเนินการ", U: "U ระยะเวลาที่คาดว่าแล้วเสร็จ", V: "V วันที่เสนอประกาศ/คำสั่ง", W: "W วันที่คำสั่งมีผล",
};

const ORDER = [
  "no_position_no", "duplicate_position_no", "nonnumeric_row_label", "unknown_unit", "conflicting_status",
  "dates_out_of_order", "unknown_step", "unknown_duration", "non_date_value",
];

export async function reviewFormRows(db: Queryable): Promise<ReviewFormRow[]> {
  const flags = await db.query<{
    id: string; flag_type: string; label_th: string; detail: Record<string, unknown>;
    sheet_name: string; sheet_row_no: number; position_no: string | null; raw: Record<string, { v: unknown }>;
  }>(
    `select rf.id, rf.flag_type, ft.label_th, rf.detail, sr.sheet_name, sr.sheet_row_no, v.position_no, sr.raw
     from review_flag rf join flag_type ft on ft.code = rf.flag_type
     join source_row sr on sr.id = rf.source_row_id left join vacancy v on v.id = rf.vacancy_id
     where rf.status = 'open'`,
  );
  const txt = (raw: Record<string, { v: unknown }>, c: string) =>
    raw[c]?.v == null || String(raw[c].v).trim() === "" ? "(ว่าง)" : String(raw[c].v);
  const rows = flags.map((f) => {
    const base = { ref: f.id, issue: f.label_th, sheetRow: `${f.sheet_name.trim()} / ${f.sheet_row_no}`, positionNo: f.position_no ?? "(ไม่มี)" };
    const d = f.detail;
    switch (f.flag_type) {
      case "no_position_no": {
        const cols = (d.columns ?? {}) as Record<string, string>;
        return { ...base, field: COL_TH.B, original: `(ว่าง) · ข้อมูลที่มี: ${Object.entries(cols).map(([k, v]) => `${k}=${v}`).join(", ")}` };
      }
      case "duplicate_position_no":
        return { ...base, field: COL_TH.B, original: `${d.position_no} (ซ้ำในแถว ${(d.sheet_rows as number[]).join(", ")})` };
      case "nonnumeric_row_label":
        return { ...base, field: COL_TH.A, original: String(d.value) };
      case "unknown_unit":
        return { ...base, field: `${COL_TH.E} / ${COL_TH.F} / ${COL_TH.H}`, original: ["E", "F", "H"].map((c) => `${c}=${txt(f.raw, c)}`).join(", ") };
      case "conflicting_status":
        return { ...base, field: `${COL_TH.T} / ${COL_TH.U}`, original: `T=${d.T} · U=${d.U}` };
      case "dates_out_of_order":
        return { ...base, field: `${COL_TH.V} / ${COL_TH.W}`, original: `V=${d.V} · W=${d.W}` };
      case "non_date_value":
        return { ...base, field: COL_TH[String(d.column)] ?? String(d.column), original: String(d.value) };
      default:
        return { ...base, field: "-", original: JSON.stringify(d) };
    }
  });
  const rank = (r: { ref: string }) => ORDER.indexOf(flags.find((f) => f.id === r.ref)!.flag_type);
  const rowNo = (r: { ref: string }) => flags.find((f) => f.id === r.ref)!.sheet_row_no;
  return rows.sort((a, b) => rank(a) - rank(b) || rowNo(a) - rowNo(b) || a.field.localeCompare(b.field));
}

export const REVIEW_FORM_HEADERS = [
  "ลำดับ", "ประเภทปัญหา", "ชีต/แถว", "เลขตำแหน่ง", "ช่องที่มีปัญหา", "ค่าเดิม",
  "ค่าที่ถูกต้อง", "ผู้ยืนยัน", "วันที่ยืนยัน", "รหัสอ้างอิง (ห้ามแก้)",
];

export async function buildReviewFormXlsx(db: Queryable): Promise<Buffer> {
  const rows = await reviewFormRows(db);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("ข้อมูลรอตรวจ", { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = [
    { width: 7 }, { width: 34 }, { width: 14 }, { width: 13 }, { width: 34 }, { width: 50 },
    { width: 30 }, { width: 20 }, { width: 14 }, { width: 38 },
  ];
  ws.addRow(REVIEW_FORM_HEADERS).font = { bold: true };
  rows.forEach((r, i) =>
    ws.addRow([i + 1, r.issue, r.sheetRow, r.positionNo, r.field, r.original, "", "", "", r.ref]));
  for (const c of [7, 8, 9]) ws.getColumn(c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFF7D6" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE2E8F0" } };
  const note = wb.addWorksheet("วิธีกรอก");
  [
    "กรอกเฉพาะช่องสีเหลือง: ค่าที่ถูกต้อง / ผู้ยืนยัน / วันที่ยืนยัน",
    "ค่าเดิมคือค่าจากไฟล์ต้นฉบับ ระบบเก็บไว้ตลอด ไม่ถูกเขียนทับ",
    "ถ้าค่าเดิมถูกแล้ว ให้กรอก \"ถูกต้องตามเดิม\"",
    "ถ้าแถวนั้นไม่ใช่ตำแหน่ง/ให้ตัดออก ให้กรอก \"ไม่ใช่ตำแหน่ง\" (ระบบจะไม่ลบ แต่บันทึกเป็นข้อยกเว้น)",
    "วันที่ให้กรอกเป็น วัน/เดือน/ปี พ.ศ. เช่น 15/10/2569",
    "ห้ามแก้คอลัมน์ รหัสอ้างอิง — ใช้จับคู่คำตอบกลับเข้าระบบพร้อมเก็บประวัติ",
  ].forEach((t) => note.addRow([t]));
  note.getColumn(1).width = 100;
  return Buffer.from(await wb.xlsx.writeBuffer());
}
