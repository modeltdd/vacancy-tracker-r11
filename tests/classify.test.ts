import { describe, expect, it } from "vitest";
import { normaliseLabel, parseDateCell, rowKind } from "../src/lib/import/classify";

describe("parseDateCell", () => {
  it("accepts real dates and strict date strings (BE → CE)", () => {
    expect(parseDateCell({ t: "date", v: "2026-10-05T00:00:00.000Z" })).toBe("2026-10-05");
    expect(parseDateCell({ t: "string", v: "15/10/2569" })).toBe("2026-10-15");
    expect(parseDateCell({ t: "string", v: "15/10/2026" })).toBe("2026-10-15");
    expect(parseDateCell({ t: "string", v: "2026-10-15" })).toBe("2026-10-15");
    expect(parseDateCell({ t: "string", v: "31 ตุลาคม 2569" })).toBe("2026-10-31");
  });
  it("does not guess: durations, statuses and deadlines stay non-dates", () => {
    for (const v of ["3 เดือน", "สรรหาบุคคลและบันทึกในระบบ HROPS แล้ว", "ภายใน 31 ตุลาคม 2569", "31/02/2569", ""]) {
      expect(parseDateCell({ t: "string", v })).toBeNull();
    }
  });
});

describe("rowKind / normaliseLabel", () => {
  it("classifies rows by position number and data presence", () => {
    expect(rowKind({ B: { t: "number", v: 1 } })).toBe("vacancy");
    expect(rowKind({ C: { t: "string", v: " ว 1" } })).toBe("incomplete");
    expect(rowKind({ Y: { t: "formula", v: "x", f: "IF(…)" }, J: { t: "string", v: " " } })).toBe("blank");
  });
  it("removes in-cell line breaks", () => {
    expect(normaliseLabel("ไม่เลื่อนเงินเดือน(\nเต็มขั้น)")).toBe("ไม่เลื่อนเงินเดือน(เต็มขั้น)");
    expect(normaliseLabel("กฎกระทรวง ปี \n2560")).toBe("กฎกระทรวง ปี 2560");
  });
});
