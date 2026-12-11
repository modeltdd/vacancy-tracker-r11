-- 0004_lock_fixed_due_2569.sql
-- The fixed-date option is confirmed as 31 October 2569 (= 2026-10-31). Pin it so the date (and its
-- label) can never be shifted to another year by an update, a script or a later migration by mistake.
alter table duration add constraint duration_by_2569_10_31_fixed check (
  code <> 'by_2569_10_31'
  or (kind = 'fixed_date' and fixed_due = date '2026-10-31' and label = 'ภายใน 31 ตุลาคม 2569')
);
-- only this option may be a fixed date
alter table duration add constraint duration_fixed_date_only_2569 check (
  kind <> 'fixed_date' or code = 'by_2569_10_31'
);
