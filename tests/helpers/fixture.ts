/**
 * Synthetic workbook with the same layout as the source file (sheet " เขต " A–Z + Sheet5).
 * ALL values are fake (position numbers 9xxxxx, "จังหวัดทดสอบ…", "หน่วยทดสอบ…").
 * Never copy real rows into this file.
 */
import ExcelJS from "exceljs";

export const STEPS = [
  "ไม่สามารถสรรหาบุคคลได้",
  "สรรหาบุคคลและบันทึกในระบบ HROPS แล้ว",
  "ยังไม่เริ่มกระบวนการสรรหา",
  "อยู่ระหว่างบันทึกคำสั่งในระบบ HROPS",
  "อยู่ระหว่างกระบวนการสอบคัดเลือก",
  "ขึ้นบัญชีสอบคัดเลือกแล้ว",
];
export const DURATIONS = [
  "สรรหาบุคคลและบันทึกในระบบ HROPS แล้ว",
  "ภายใน 31 ตุลาคม 2569",
  "3 เดือน",
  "6 เดือน",
  "9 เดือน",
  "1 ปี",
];

const HEADERS = [
  "ลำดับ", "ตำแหน่ง\nเลขที่", "หนังสือ", "เขต\nสุขภาพ", "จังหวัด", "สังกัดหน่วยงาน", "คำนำ\nหน้าส่วน\n",
  "ชื่อส่วนราชการ", "กลุ่ม/กลุ่มงาน", "ตำแหน่ง\nบริหาร", "ตำแหน่งสายงาน", "สาขาความ\nเชี่ยวชาญ", "ประเภท\nตำแหน่ง",
  "ระดับ\nตำแหน่ง", "สถานะ\nตำแหน่ง\nว่าง", "แยกระดับ", "การเข้าสู่ตำแหน่ง", "สาเหตุ", "สถานะ\nเงื่อนไข\nตำแหน่งในระบบ",
  "1.ระบุขั้นตอนการดำเนินการ (โปรดเลือก)", "2.ระยะเวลาที่คาดว่าแล้วเสร็จ", "3.วันที่เสนอประกาศ/คำสั่ง", "4.วันที่มีคำสั่งมีผล",
  null, "การบันทึกข้อมูล", "หมายเหตุ",
];

export const PROV_A = "จังหวัดทดสอบ ก";
export const PROV_B = "จังหวัดทดสอบ ข";

type R = Partial<Record<string, ExcelJS.CellValue>>;

function full(i: number, no: number, prov: string, unit: string, extra: R = {}): R {
  return {
    A: i, B: no, C: "ว 9001", D: 11, E: prov, F: `สสจ.${prov}`, G: "รพท.", H: unit,
    I: "กลุ่มงานทดสอบ", J: "", K: "สายงานทดสอบ", L: "", M: "วิชาการ", N: "ปฏิบัติการ/\nชำนาญการ",
    O: "ว่างหลัง 1 ตุลาคม 2567", P: "ในกรอบระดับ", Q: "คัดเลือก", R: "สาเหตุ\nทดสอบ", S: "เงื่อนไขทดสอบ",
    T: "อยู่ระหว่างกระบวนการสอบคัดเลือก", U: "3 เดือน", ...extra,
  };
}

/** Expected classification of the fixture rows (sheet rows 2..13). */
export const FIXTURE_ROWS: R[] = [
  /* 2 */ full(1, 900001, PROV_A, "หน่วยทดสอบ ก1", { W: "3 เดือน" }),                        // non-date W
  /* 3 */ full(2, 900002, PROV_A, "หน่วยทดสอบ ก1", { T: STEPS[1], U: STEPS[1], V: STEPS[1], W: STEPS[1] }), // done
  /* 4 */ full(3, 900003, PROV_A, "หน่วยทดสอบ ก2", { U: STEPS[1] }),                         // conflict T vs U
  /* 5 */ full(4, 900004, PROV_B, "หน่วยทดสอบ ข1", { U: "ภายใน 31 ตุลาคม 2569", T: STEPS[3] }), // fixed due
  /* 6 */ full(5, 900005, PROV_B, "หน่วยทดสอบ ข1", { V: new Date(Date.UTC(2026, 9, 5)), W: "15/10/2569" }), // real dates
  /* 7 */ full(6, 900006, PROV_B, "หน่วยทดสอบ ข1", { V: "20/11/2569", W: "1/11/2569" }),     // V after W
  /* 8 */ { A: "นอก", B: 900007, C: " ว 9002", D: 11, K: "สายงานทดสอบ" },                 // unknown unit + label + dup
  /* 9 */ { B: 900008, C: " ว 9002", D: 11, K: "สายงานทดสอบ" },                           // unknown unit
  /*10 */ { B: 900007, C: " ว 9002", D: 11, K: "สายงานทดสอบ" },                           // unknown unit + dup
  /*11 */ { C: " ว 9002", D: 11, K: "สายงานทดสอบ" },                                      // incomplete (no B)
  /*12 */ { Z: "หมายเหตุทดสอบ" },                                                         // incomplete (only Z note)
  /*13 */ {},                                                                             // blank (formula only)
];

export async function buildFixtureWorkbook(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(" เขต ");
  ws.addRow(HEADERS);
  FIXTURE_ROWS.forEach((r, idx) => {
    const rowNo = idx + 2;
    const row = ws.getRow(rowNo);
    for (const [col, v] of Object.entries(r)) row.getCell(col).value = v ?? null;
    if (Object.keys(r).length) {
      row.getCell("X").value = { formula: `COUNTA(T${rowNo}:W${rowNo})`, result: 0 } as ExcelJS.CellFormulaValue;
    }
    row.getCell("Y").value = {
      formula: `IF(X${rowNo}>0,"บันทึกข้อมูลแล้ว","ยังไม่บันทึกข้อมูล")`,
      result: "ยังไม่บันทึกข้อมูล",
    } as ExcelJS.CellFormulaValue;
    row.commit();
  });
  const s5 = wb.addWorksheet("Sheet5");
  STEPS.forEach((s, i) => (s5.getCell(`A${i + 2}`).value = s));
  DURATIONS.forEach((d, i) => (s5.getCell(`C${i + 2}`).value = d));
  return Buffer.from(await wb.xlsx.writeBuffer());
}
