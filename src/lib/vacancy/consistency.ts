/**
 * Step (T) vs duration (U) consistency — WARNINGS ONLY.
 * The owner has not confirmed any rule that may change values or block saving, so these checks
 * never modify data and never reject a save. Choosing the HROPS-completed duration does not change
 * the step or close the vacancy.
 */
export interface StepRef { code: string; label: string }
export interface DurationRef { code: string; label: string; kind: "completed_status" | "fixed_date" | "months" }

export interface ConsistencyWarning {
  code: "duration_completed_step_not_completed";
  message: string;
}

export const STEP_HROPS_RECORDED = "hrops_recorded";

export function progressWarnings(step: StepRef | null, duration: DurationRef | null): ConsistencyWarning[] {
  const out: ConsistencyWarning[] = [];
  if (step && duration?.kind === "completed_status" && step.code !== STEP_HROPS_RECORDED) {
    out.push({
      code: "duration_completed_step_not_completed",
      message: `ช่องระยะเวลาระบุ “${duration.label}” แต่ช่องขั้นตอนเป็น “${step.label}” — โปรดตรวจสอบว่าค่าใดถูกต้อง (ระบบไม่เปลี่ยนค่าให้)`,
    });
  }
  return out;
}

/** Collapse runs of whitespace (incl. in-cell line breaks) for matching option labels; display text is kept. */
export function optionKey(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}
