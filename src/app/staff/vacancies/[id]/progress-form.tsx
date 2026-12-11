"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

interface Props {
  vacancyId: string;
  version: number;
  initial: { step_id: number | null; duration_id: number | null; proposal_date: string | null; effective_date: string | null; note: string | null };
  steps: { id: number; label: string; group_label: string }[];
  durations: { id: number; label: string }[];
}

export function ProgressForm({ vacancyId, version, initial, steps, durations }: Props) {
  const router = useRouter();
  const [form, setForm] = useState({
    step_id: initial.step_id?.toString() ?? "",
    duration_id: initial.duration_id?.toString() ?? "",
    proposal_date: initial.proposal_date ?? "",
    effective_date: initial.effective_date ?? "",
    note: initial.note ?? "",
    reason: "",
  });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const groups = [...new Set(steps.map((s) => s.group_label))];
  const input = "mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 dark:border-slate-700 dark:bg-slate-900";
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm({ ...form, [k]: e.target.value });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const res = await fetch(`/api/vacancies/${vacancyId}/progress`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        version,
        step_id: form.step_id ? Number(form.step_id) : null,
        duration_id: form.duration_id ? Number(form.duration_id) : null,
        proposal_date: form.proposal_date || null,
        effective_date: form.effective_date || null,
        note: form.note || null,
        ...(form.reason ? { reason: form.reason } : {}),
      }),
    });
    setBusy(false);
    const body = await res.json().catch(() => ({}));
    if (res.ok) {
      setMsg({ ok: true, text: body.changed?.length ? `บันทึกแล้ว: ${body.changed.join(", ")}` : "ไม่มีการเปลี่ยนแปลง" });
      router.refresh();
    } else if (res.status === 422) {
      setMsg({ ok: false, text: (body.issues ?? []).map((i: { message: string }) => i.message).join(" · ") || "ข้อมูลไม่ถูกต้อง" });
    } else if (res.status === 409) {
      setMsg({ ok: false, text: "ข้อมูลถูกแก้ไขโดยผู้อื่นแล้ว กรุณาโหลดหน้าใหม่" });
    } else {
      setMsg({ ok: false, text: `บันทึกไม่ได้ (HTTP ${res.status})` });
    }
  }

  return (
    <form onSubmit={save} className="space-y-3 text-sm">
      <label className="block">ขั้นตอน (T)
        <select value={form.step_id} onChange={set("step_id")} className={input}>
          <option value="">— ไม่ระบุ —</option>
          {groups.map((g) => (
            <optgroup key={g} label={g}>
              {steps.filter((s) => s.group_label === g).map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </optgroup>
          ))}
        </select>
      </label>
      <label className="block">ระยะเวลาที่คาดว่าแล้วเสร็จ (U)
        <select value={form.duration_id} onChange={set("duration_id")} className={input}>
          <option value="">— ไม่ระบุ —</option>
          {durations.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
        </select>
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">วันที่เสนอประกาศ/คำสั่ง (V)
          <input type="date" value={form.proposal_date} onChange={set("proposal_date")} className={input} />
        </label>
        <label className="block">วันที่คำสั่งมีผล (W)
          <input type="date" value={form.effective_date} onChange={set("effective_date")} className={input} />
        </label>
      </div>
      <label className="block">หมายเหตุ (Z)
        <textarea value={form.note} onChange={set("note")} rows={2} className={input} />
      </label>
      <label className="block">เหตุผลการแก้ไข (บันทึกในประวัติ)
        <input value={form.reason} onChange={set("reason")} className={input} />
      </label>
      <button disabled={busy} className="rounded-lg bg-teal-700 px-4 py-2 font-medium text-white disabled:opacity-60">
        {busy ? "กำลังบันทึก…" : "บันทึก"}
      </button>
      {msg && <p className={msg.ok ? "text-green-700 dark:text-green-400" : "text-red-700 dark:text-red-400"}>{msg.text}</p>}
    </form>
  );
}
