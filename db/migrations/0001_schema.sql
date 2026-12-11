-- 0001_schema.sql
-- Core schema for the vacancy tracker (health region 11, fiscal year 2570).
--
-- Principles (from the REGI-3 design v2 and the Codex review):
--   * Every source spreadsheet row is kept verbatim in source_row (A–Z raw cells + sheet row number).
--   * vacancy uses an internal uuid; position_no is NOT unique (one number appears twice in the source).
--   * Nothing is deleted or merged on import; unclear rows get review_flag entries instead.
--   * Due-date rules are NOT assumed: due_rule stays unconfirmed until the owner confirms it.

-- ---------------------------------------------------------------- import / provenance
create table import_batch (
  id              uuid primary key default gen_random_uuid(),
  source_filename text        not null,
  source_sha256   text        not null,
  source_size     bigint      not null,
  sheet_name      text        not null,
  fiscal_year     int         not null,
  first_row_no    int         not null,
  last_row_no     int         not null,
  stats           jsonb       not null default '{}'::jsonb,
  imported_by     text,
  imported_at     timestamptz not null default now()
);

-- row_kind:
--   vacancy    – row has a position number (column B); becomes exactly one vacancy
--   incomplete – row has some data in A–W but no position number; kept + flagged, no vacancy
--   blank      – row has nothing in A–W (e.g. only a copied formula in X/Y); kept for audit
create table source_row (
  id            uuid primary key default gen_random_uuid(),
  batch_id      uuid not null references import_batch(id) on delete cascade,
  sheet_name    text not null,
  sheet_row_no  int  not null,
  row_kind      text not null check (row_kind in ('vacancy', 'incomplete', 'blank')),
  raw           jsonb not null,           -- {"A": {"t": "number", "v": 1}, ..., "X": {"t": "formula", "f": "...", "v": 3}}
  unique (batch_id, sheet_name, sheet_row_no)
);

-- ---------------------------------------------------------------- master data
create table province (
  id   serial primary key,
  name text not null unique
);

-- A unit is identified by the exact source texts of E/F/G/H (kept verbatim so export can reproduce them).
create table unit (
  id          serial primary key,
  province_id int  references province(id),
  parent_org  text,            -- F สังกัดหน่วยงาน
  prefix      text,            -- G คำนำหน้าส่วน
  name        text not null,   -- H ชื่อส่วนราชการ
  natural_key text not null unique
);

create table letter_ref (
  id       serial primary key,
  code     text not null unique,     -- normalised, e.g. 'ว 7289'
  raw_text text not null             -- first raw spelling seen, e.g. ' ว 7289'
);

create table job_line (
  id   serial primary key,
  name text not null unique
);

create table vacancy_cause (
  id       serial primary key,
  label    text not null unique,     -- whitespace-collapsed
  raw_text text not null
);

create table system_condition (
  id       serial primary key,
  label    text not null unique,
  raw_text text not null
);

create table step_group (
  id         int primary key,
  code       text not null unique,
  label      text not null,
  sort_order int  not null,
  is_closed  boolean not null default false   -- closed groups never count as overdue
);

create table step (
  id         int primary key,
  group_id   int  not null references step_group(id),
  label      text not null unique,
  sort_order int  not null
);

create table duration (
  id         int primary key,
  label      text not null unique,
  kind       text not null check (kind in ('months', 'fixed_date', 'status')),
  months     int,
  fixed_due  date,
  sort_order int not null
);

create table flag_type (
  code     text primary key,
  label_th text not null,
  severity text not null check (severity in ('review', 'info'))
);

-- ---------------------------------------------------------------- users & access scope
-- app_user.id equals the Supabase Auth user id (auth.users.id). No FK so the schema also runs on plain Postgres.
create table app_user (
  id           uuid primary key,
  email        text not null unique,
  display_name text,
  role         text not null check (role in ('admin', 'staff')),
  active       boolean not null default true,
  created_at   timestamptz not null default now()
);

-- Staff only see/edit vacancies inside their scope (province or single unit). Admin sees everything.
-- Rows with no province (unknown unit) are visible to admin only.
create table user_scope (
  id          serial primary key,
  user_id     uuid not null references app_user(id) on delete cascade,
  province_id int references province(id),
  unit_id     int references unit(id),
  check ((province_id is null) <> (unit_id is null))
);

-- ---------------------------------------------------------------- vacancy & progress
create table vacancy (
  id                  uuid primary key default gen_random_uuid(),
  source_row_id       uuid not null unique references source_row(id),
  fiscal_year         int  not null,
  row_label           text,            -- A ลำดับ, raw text (e.g. 'นอก')
  position_no         text,            -- B, NOT unique
  letter_ref_id       int references letter_ref(id),
  health_region       text,            -- D
  province_id         int references province(id),
  unit_id             int references unit(id),
  section             text,            -- I กลุ่ม/กลุ่มงาน
  admin_title         text,            -- J ตำแหน่งบริหาร
  job_line_id         int references job_line(id),
  expertise           text,            -- L
  pos_type            text,            -- M
  pos_level           text,            -- N
  vacancy_period      text,            -- O (only before/after 1 Oct 2567 — not a real date)
  level_group         text,            -- P
  entry_method        text,            -- Q
  vacancy_cause_id    int references vacancy_cause(id),
  system_condition_id int references system_condition(id),
  created_at          timestamptz not null default now()
);
create index vacancy_position_no_idx on vacancy(position_no);
create index vacancy_province_idx on vacancy(province_id);
create index vacancy_unit_idx on vacancy(unit_id);

create table progress (
  vacancy_id     uuid primary key references vacancy(id) on delete cascade,
  step_id        int  references step(id),
  duration_id    int  references duration(id),
  proposal_date  date,               -- V as a real date (empty when the source was not a date)
  effective_date date,               -- W as a real date
  note           text,               -- Z
  raw_t          text,
  raw_u          text,
  raw_v          text,
  raw_w          text,
  raw_z          text,
  version        int not null default 1,
  updated_by     uuid references app_user(id),
  updated_at     timestamptz not null default now(),
  constraint progress_dates_order check (
    proposal_date is null or effective_date is null or proposal_date <= effective_date
  )
);

create table change_log (
  id          bigserial primary key,
  vacancy_id  uuid not null references vacancy(id) on delete cascade,
  field       text not null,
  old_value   text,
  new_value   text,
  changed_by  uuid references app_user(id),
  changed_at  timestamptz not null default now(),
  reason      text
);
create index change_log_vacancy_idx on change_log(vacancy_id, changed_at desc);

create table review_flag (
  id              uuid primary key default gen_random_uuid(),
  source_row_id   uuid not null references source_row(id) on delete cascade,
  vacancy_id      uuid references vacancy(id) on delete cascade,
  flag_type       text not null references flag_type(code),
  detail          jsonb not null default '{}'::jsonb,
  status          text not null default 'open' check (status in ('open', 'resolved')),
  resolved_by     uuid references app_user(id),
  resolved_at     timestamptz,
  resolution_note text,
  created_at      timestamptz not null default now(),
  check (status = 'open' or (resolved_at is not null and resolution_note is not null))
);
create index review_flag_vacancy_idx on review_flag(vacancy_id);

-- ---------------------------------------------------------------- due-date rule (unconfirmed by default)
-- Singleton row. Until the owner confirms the counting start date and rule, every open
-- vacancy is reported as "ยังประเมินกำหนดไม่ได้" (cannot be assessed yet).
create table due_rule (
  id           int primary key default 1 check (id = 1),
  confirmed    boolean not null default false,
  start_date   date,
  note         text,
  confirmed_by uuid references app_user(id),
  confirmed_at timestamptz,
  check (not confirmed or start_date is not null)
);
insert into due_rule (id, confirmed, note)
values (1, false, 'รอเจ้าของงานยืนยันวันเริ่มนับและกติกาวันครบกำหนด');

-- status per vacancy as of a given date
--   closed       – step group is closed (success / cannot recruit)
--   unassessable – rule unconfirmed, no step, or duration has no computable due date
--   overdue / on_track
create function vacancy_due_status(as_of date)
returns table (vacancy_id uuid, due_date date, status text, status_th text)
language sql stable as $$
  with base as (
    select v.id as vacancy_id,
           sg.is_closed,
           case
             when not r.confirmed or r.start_date is null then null
             when d.kind = 'fixed_date' then d.fixed_due
             when d.kind = 'months' then (r.start_date + make_interval(months => d.months))::date
             else null
           end as due_date
    from vacancy v
    join progress p on p.vacancy_id = v.id
    left join step s on s.id = p.step_id
    left join step_group sg on sg.id = s.group_id
    left join duration d on d.id = p.duration_id
    cross join due_rule r
  )
  select vacancy_id,
         due_date,
         case
           when is_closed then 'closed'
           when is_closed is null or due_date is null then 'unassessable'
           when due_date < as_of then 'overdue'
           else 'on_track'
         end,
         case
           when is_closed then 'ปิดแล้ว'
           when is_closed is null or due_date is null then 'ยังประเมินกำหนดไม่ได้'
           when due_date < as_of then 'เกินกำหนด'
           else 'ยังไม่ถึงกำหนด'
         end
  from base
$$;

-- ---------------------------------------------------------------- lock down direct API access
-- The app talks to Postgres from the server only (DATABASE_URL, table owner → bypasses RLS).
-- Enabling RLS with no policies means Supabase's anon/authenticated roles (PostgREST, public
-- anon key) can read or write nothing directly.
alter table import_batch     enable row level security;
alter table source_row       enable row level security;
alter table province         enable row level security;
alter table unit             enable row level security;
alter table letter_ref       enable row level security;
alter table job_line         enable row level security;
alter table vacancy_cause    enable row level security;
alter table system_condition enable row level security;
alter table step_group       enable row level security;
alter table step             enable row level security;
alter table duration         enable row level security;
alter table flag_type        enable row level security;
alter table app_user         enable row level security;
alter table user_scope       enable row level security;
alter table vacancy          enable row level security;
alter table progress         enable row level security;
alter table change_log       enable row level security;
alter table review_flag      enable row level security;
alter table due_rule         enable row level security;
