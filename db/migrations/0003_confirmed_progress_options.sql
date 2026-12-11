-- 0003_confirmed_progress_options.sql
-- Owner decision (REGI-5, 2026-12-11) for the progress form:
--   * Step (T): 24 status options in the order and wording of the source Sheet5 list, each with a
--     stable internal code separate from the display text. They are status options, NOT ordered
--     stages: no sequence rule and NO grouping until a grouping is confirmed.
--   * Duration (U): 6 options typed as completed_status / fixed_date (31 Oct 2569 = 2026-10-31, never
--     shifted to another year) / months (3, 6, 9, 12). No due date is computed from months until the
--     counting start date is confirmed.
--   * Choosing the HROPS-completed duration must not change the step or close the vacancy.
-- Additive for data: progress rows keep their step_id / duration_id (ids do not change).

-- ---------------------------------------------------------------- steps: stable code + Sheet5 order, no groups
drop function if exists vacancy_due_status(date);

alter table step add column code text;
update step s set code = x.code, sort_order = x.ord
from (values
  ('ไม่สามารถสรรหาบุคคลได้',                                         'cannot_recruit',                    1),
  ('สรรหาบุคคลและบันทึกในระบบ HROPS แล้ว',                             'hrops_recorded',                    2),
  ('ยังไม่เริ่มกระบวนการสรรหา',                                        'not_started',                       3),
  ('อยู่ระหว่างบันทึกคำสั่งในระบบ HROPS',                               'recording_order_hrops',             4),
  ('อยู่ระหว่างเสนอคำสั่งบรรจุ',                                        'proposing_appointment_order',       5),
  ('อยู่ระหว่างเสนอคำสั่งแต่งตั้ง',                                      'proposing_assignment_order',        6),
  ('อยู่ระหว่างเสนอคำสั่งเลื่อนระดับ',                                   'proposing_promotion_order',         7),
  ('อยู่ระหว่างเสนอคำสั่งย้าย',                                         'proposing_transfer_order',          8),
  ('อยู่ระหว่างเสนอคำสั่งรับโอน',                                       'proposing_inbound_transfer_order',  9),
  ('อยู่ระหว่างกระบวนการรับย้าย',                                       'receiving_transfer',               10),
  ('อยู่ระหว่างกระบวนการรับโอน',                                        'receiving_inbound_transfer',       11),
  ('อยู่ระหว่างกระบวนการสอบคัดเลือก',                                   'selection_exam',                   12),
  ('อยู่ระหว่างแต่งตั้งคณะกรรมการสอบคัดเลือก',                            'appointing_exam_committee',        13),
  ('อยู่ระหว่างเสนอคำสั่งแต่งตั้งคณะกรรมการสอบคัดเลือก',                    'proposing_committee_order',        14),
  ('อยู่ระหว่างเสนอประกาศสอบคัดเลือก',                                  'proposing_exam_announcement',      15),
  ('ขึ้นบัญชีสอบคัดเลือกแล้ว',                                          'exam_list_published',              16),
  ('อยู่ระหว่างยุบเพื่อกำหนดตำแหน่งสูงขึ้น (ผ่านแผนปี 68 แล้วเท่านั้น)',     'merge_higher_plan68',              17),
  ('อยู่ระหว่างยุบเพื่อกำหนดตำแหน่งเปลี่ยนสายงาน',                         'merge_change_line',                18),
  ('อยู่ระหว่างส่งหนังสือเรียกบรรจุผู้สอบแข่งขันไป สป.',                     'sending_call_to_ops',              19),
  ('อยู่ระหว่าง สป.เรียกบรรจุผู้สอบแข่งขัน',                               'ops_calling_candidates',           20),
  ('อยู่ระหว่างเสนอ สป. เพื่อปรับปรุงกำหนดตำแหน่ง/ตัดโอน',                   'proposing_ops_restructure',        21),
  ('อยู่ระหว่างยุบเพื่อกำหนดตำแหน่งสูงขึ้น (กำลังจัดทำแผนปี 69)',            'merge_higher_plan69',              22),
  ('อยู่ระหว่างส่งประเมินผลงาน/แก้ไขผลงาน',                               'work_assessment',                  23),
  ('อยู่ระหว่างกระบวนการคัดเลือก(เพื่อเลื่อน)',                             'promotion_selection',              24)
) as x(label, code, ord)
where s.label = x.label;

do $$ begin
  if exists (select 1 from step where code is null) or (select count(*) from step) <> 24 then
    raise exception 'step master does not match the 24 confirmed options';
  end if;
end $$;
alter table step alter column code set not null;
alter table step add constraint step_code_key unique (code);
alter table step add constraint step_sort_order_key unique (sort_order);

-- grouping is not confirmed: remove it entirely
alter table step drop column group_id;
drop table step_group;

-- ---------------------------------------------------------------- durations: stable code + confirmed kinds
alter table duration add column code text;
alter table duration drop constraint duration_kind_check;
update duration d set code = x.code, kind = x.kind, months = x.months, fixed_due = x.fixed_due, sort_order = x.ord
from (values
  ('สรรหาบุคคลและบันทึกในระบบ HROPS แล้ว', 'hrops_recorded', 'completed_status', null::int, null::date,  1),
  ('ภายใน 31 ตุลาคม 2569',                 'by_2569_10_31',  'fixed_date',       null,      '2026-10-31', 2),
  ('3 เดือน',                               'months_3',       'months',           3,         null,         3),
  ('6 เดือน',                               'months_6',       'months',           6,         null,         4),
  ('9 เดือน',                               'months_9',       'months',           9,         null,         5),
  ('1 ปี',                                  'months_12',      'months',           12,        null,         6)
) as x(label, code, kind, months, fixed_due, ord)
where d.label = x.label;

do $$ begin
  if exists (select 1 from duration where code is null) or (select count(*) from duration) <> 6 then
    raise exception 'duration master does not match the 6 confirmed options';
  end if;
end $$;
alter table duration alter column code set not null;
alter table duration add constraint duration_code_key unique (code);
alter table duration add constraint duration_kind_check check (
  (kind = 'completed_status' and months is null and fixed_due is null) or
  (kind = 'fixed_date' and months is null and fixed_due is not null) or
  (kind = 'months' and months in (3, 6, 9, 12) and fixed_due is null)
);

-- ---------------------------------------------------------------- due status without any closing rule
-- No vacancy is treated as closed (no confirmed rule for that). While due_rule is unconfirmed every
-- vacancy is 'unassessable'. After confirmation: fixed_date → its fixed date (unchanged year),
-- months → start_date + months; completed_status / no duration → 'unassessable'.
create function vacancy_due_status(as_of date)
returns table (vacancy_id uuid, due_date date, status text, status_th text)
language sql stable as $$
  with base as (
    select v.id as vacancy_id,
           case
             when not r.confirmed or r.start_date is null then null
             when d.kind = 'fixed_date' then d.fixed_due
             when d.kind = 'months' then (r.start_date + make_interval(months => d.months))::date
             else null
           end as due_date
    from vacancy v
    join progress p on p.vacancy_id = v.id
    left join duration d on d.id = p.duration_id
    cross join due_rule r
  )
  select vacancy_id,
         due_date,
         case when due_date is null then 'unassessable'
              when due_date < as_of then 'overdue'
              else 'on_track' end,
         case when due_date is null then 'ยังประเมินกำหนดไม่ได้'
              when due_date < as_of then 'เกินกำหนด'
              else 'ยังไม่ถึงกำหนด' end
  from base
$$;

-- review flag wording: conflicts are warnings for the person entering data, nothing is changed or blocked
update flag_type set label_th = 'ขั้นตอนกับระยะเวลาขัดกัน (เตือนให้ตรวจ)' where code = 'conflicting_status';
insert into flag_type (code, label_th, severity)
values ('dates_out_of_order', 'วันที่เสนอประกาศ/คำสั่งอยู่หลังวันที่คำสั่งมีผล', 'review');
