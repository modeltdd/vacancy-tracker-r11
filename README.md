# vacancy-tracker-r11

ระบบติดตามการใช้ตำแหน่งว่าง เขตสุขภาพที่ 11 ปีงบประมาณ 2570

- หน้าเจ้าหน้าที่ (ล็อกอิน): บันทึก/ติดตามขั้นตอนรายตำแหน่ง
- Dashboard สาธารณะ: สรุปตามจังหวัดและสายงาน (งานถัดไป)
- ส่งออก Excel คอลัมน์ A–Z ตามแบบเดิม (งานถัดไป)

**สถานะ:** โครงระบบ + ฐานข้อมูล + ล็อกอิน + นำเข้า Excel (REGI-5) · ยังไม่เปิดใช้งานจริง

Stack: Next.js 16 (App Router, TypeScript) · Tailwind 4 · PostgreSQL (Supabase) · Supabase Auth (email) · exceljs · Vitest + PGlite

## ข้อมูลจริงและ secrets

- **ห้าม** commit ไฟล์ Excel ข้อมูลจริง รหัสผ่าน หรือ API keys (repo นี้เป็น public)
- วางไฟล์ต้นฉบับไว้ที่ `data/raw/` ในเครื่องเท่านั้น (ถูก ignore)
- ก่อน commit ทุกครั้งให้รัน — สคริปต์นี้อ่านเนื้อไฟล์ทุกไฟล์ที่จะถูก commit จริง ไม่พึ่ง `.gitignore` อย่างเดียว:

  ```bash
  npm run check:secrets -- --source data/raw/source.xlsx
  ```

  ตรวจ: ชนิดไฟล์ต้องห้าม (.xlsx/.csv/.env/คีย์), รูปแบบ secret (JWT, Supabase secret key, Postgres URL ที่มีรหัสผ่าน, GitHub/AWS token), ค่าใน `.env.example` ต้องว่าง และ (เมื่อใส่ `--source`) เทียบว่าไม่มีเลขตำแหน่ง/ชื่อหน่วยงานจากไฟล์จริงอยู่ในไฟล์ใด

## รันในเครื่อง

ต้องมี Node.js 22 ขึ้นไป ไม่ต้องติดตั้ง Postgres — ใช้ฐานข้อมูลฝังตัว (PGlite) ได้

```bash
npm install
cp .env.example .env.local
# แก้ใน .env.local:  DATABASE_URL=pglite:./.data/pglite
npm run db:migrate                                   # สร้างตาราง + master data
npm run db:import -- data/raw/source.xlsx            # นำเข้าไฟล์ต้นฉบับ (อ่านอย่างเดียว)
npm run db:report                                    # รายงานยอด/ธง/กลุ่มขั้นตอนอีกครั้ง
npm run dev                                          # http://localhost:3000
```

- นำเข้าไฟล์เดิมซ้ำ (SHA-256 เดิม) = ไม่ทำอะไร ไม่เพิ่มข้อมูลซ้ำ · ไฟล์ใหม่ต้องใช้ `--reset` (ลบเฉพาะข้อมูลที่นำเข้า ไม่ลบผู้ใช้/master)
- รายงานนำเข้าและคุณภาพข้อมูล: `npm run db:report` หรือหน้า `/staff/quality` (admin) / `GET /api/quality`
- การล็อกอินต้องตั้งค่า Supabase (ด้านล่าง) ถ้ายังไม่ตั้ง หน้า `/staff` และทุก API ของเจ้าหน้าที่จะตอบ 401 / พาไปหน้า login เสมอ (fail closed)

### ทดสอบ

```bash
npm test                                             # ใช้ไฟล์ตัวอย่างสังเคราะห์ (ไม่มีข้อมูลจริง)
SOURCE_XLSX=data/raw/source.xlsx npm test            # + ตรวจรับกับไฟล์จริง
npm run typecheck && npm run build
```

## การนำเข้า (สิ่งที่สคริปต์ทำ)

1. คำนวณ SHA-256 ของไฟล์ก่อนและหลังนำเข้า ต้องเท่ากัน (ไฟล์ต้นฉบับไม่ถูกแก้)
2. เก็บ **ทุกแถว** ของชีต ` เขต ` (แถว 2 ถึงแถวสุดท้าย) ลง `source_row` พร้อมค่าดิบ A–Z (ชนิด ค่า สูตร) และเลขแถว
3. แบ่งประเภทแถว: `vacancy` (มีเลขตำแหน่ง B) · `incomplete` (มีข้อมูลใน A–W หรือ Z แต่ไม่มีเลขตำแหน่ง — เก็บเป็นข้อยกเว้น ไม่สร้างเลขตำแหน่ง) · `blank` (มีแค่สูตร X/Y — บันทึกในรายงานนำเข้า ไม่สร้างตำแหน่ง)
   - ขอบเขตของ "ค่าดิบ": ค่าในเซลล์ ชนิดข้อมูล และสูตร (ไม่รวมรูปแบบ/ฟอนต์) · การขึ้นบรรทัด CR LF ในไฟล์ถูกอ่านเป็น LF ตามมาตรฐาน XML เหมือนที่ Excel อ่าน
   - test ไฟล์จริงเทียบทุกเซลล์ของทุกแถวกับ XML ของชีตที่อ่านแยกเองโดยไม่ผ่าน exceljs
4. แถว `vacancy` → 1 รายการใน `vacancy` + `progress` ใช้รหัสภายใน (uuid) เลขตำแหน่ง **ไม่ unique** ไม่ลบ ไม่รวมแถว
5. U/V/W เก็บค่าดิบไว้ใน `raw_u/raw_v/raw_w` เสมอ; V/W ที่ไม่ใช่วันที่จริงจะปล่อยช่องวันที่ว่าง
6. ติดธงจากข้อมูลจริง (ไม่บังคับให้ตรงตัวเลขเป้า):

| ธง | ความหมาย | ระดับ |
|---|---|---|
| `unknown_unit` | ไม่มีจังหวัด/ต้นสังกัด/ส่วนราชการ | รอตรวจ |
| `duplicate_position_no` | เลขตำแหน่งซ้ำกับแถวอื่น | รอตรวจ |
| `conflicting_status` | T ยังดำเนินการ แต่ U บอกว่าสรรหาแล้ว · หรือวันที่ V หลัง W | รอตรวจ |
| `no_position_no` | แถวมีข้อมูลแต่ไม่มีเลขตำแหน่ง (ไม่สร้างรายการตำแหน่ง) | รอตรวจ |
| `nonnumeric_row_label` | ช่องลำดับ A ไม่ใช่ตัวเลข (เช่น "นอก") | รอตรวจ |
| `unknown_step` / `unknown_duration` | ค่าไม่อยู่ในรายการ Sheet5 | รอตรวจ |
| `non_date_value` | V/W มีค่าที่ไม่ใช่วันที่ (เก็บค่าดิบไว้) — 1 ธงต่อ 1 เซลล์ แสดงในหน้ารายละเอียดและรายงานคุณภาพ ไม่นับเป็นรอตรวจ | ข้อมูล |

รายงานแยก **จำนวนธง** ออกจาก **จำนวนรายการ** (แถวไม่ซ้ำ / รหัสตำแหน่งไม่ซ้ำ)

## กำหนดเสร็จ / เกินกำหนด

ยังไม่คำนวณ จนกว่าเจ้าของงานยืนยันวันเริ่มนับและกติกา (`due_rule.confirmed = false`)
ระหว่างนี้ทุกรายการที่ยังไม่ปิดจะแสดง **"ยังประเมินกำหนดไม่ได้"** · กลุ่มสำเร็จ/สรรหาไม่ได้แสดง "ปิดแล้ว"
เมื่อยืนยันแล้ว: `update due_rule set confirmed = true, start_date = '<YYYY-MM-DD>'` → กำหนดเสร็จ = `fixed_due` ของระยะเวลา หรือ `start_date + months`
(ฟังก์ชัน `vacancy_due_status(as_of date)`)

## สิทธิ์

| ผู้ใช้ | อ่าน | แก้ |
|---|---|---|
| ไม่ล็อกอิน | ไม่ได้ (401) | ไม่ได้ (401) |
| ล็อกอินแต่ไม่มีใน `app_user` หรือถูกปิด | 403 | 403 |
| `staff` | เฉพาะจังหวัด/หน่วยใน `user_scope` | เฉพาะในขอบเขตเดียวกัน (นอกขอบเขต 403) |
| `admin` | ทั้งหมด รวมรายการที่ไม่ทราบหน่วย | ทั้งหมด |

- ตรวจสิทธิ์ฝั่งเซิร์ฟเวอร์ทุกคำขอ (`src/lib/api/handlers.ts`, `src/lib/vacancy/scope.ts`) ตัวกรองจาก client ขยายขอบเขตไม่ได้
- ทุกตารางเปิด RLS โดยไม่มี policy: role `anon`/`authenticated` ของ Supabase (anon key) อ่าน/เขียนตารางตรงไม่ได้ แอปเข้าถึงฐานข้อมูลจากเซิร์ฟเวอร์ผ่าน `DATABASE_URL` เท่านั้น
- การแก้ทุกครั้งบันทึก `change_log` (ผู้แก้ เวลา ค่าเดิม → ค่าใหม่ เหตุผล) และใช้ `version` กันการเขียนทับกัน (409)

API ตอนนี้: `GET /api/vacancies` · `GET /api/vacancies/:id` · `PATCH /api/vacancies/:id/progress` · `GET /api/quality` (admin)

หน้า: `/staff` · `/staff/vacancies/:id` (รายละเอียด + ธงรอตรวจ + ธงคุณภาพข้อมูล) · `/staff/quality` (admin)

## ระบบทดสอบบนเครื่อง (โหมดทดสอบ)

```bash
npm run test-env                 # เปิด http://127.0.0.1:3100  · หยุด: Ctrl+C
```

- รันเบื้องหลังอยู่แล้ว หยุดด้วย `npm run test-env:stop` (ข้อมูลยังอยู่)
- ฐานข้อมูลฝังตัว `.data/test-env` (อยู่บนเครื่องนี้เท่านั้น) · ใช้ `data/raw/source.xlsx` ถ้ามี ไม่มีก็ใช้ข้อมูลตัวอย่างสังเคราะห์
- ล็อกอินด้วย **บัญชีจำลอง** (ไม่มีรหัสผ่าน) มีแถบ "โหมดทดสอบ" ทุกหน้า: ผู้ดูแลระบบ · เจ้าหน้าที่จังหวัดที่ 1 · เจ้าหน้าที่จังหวัดที่ 2 · บัญชีที่ไม่มีสิทธิ์
- โหมดทดสอบเปิดได้เฉพาะเมื่อ `APP_AUTH_MODE=test` **และ** ฐานข้อมูลเป็น `pglite:` **และ** ไม่ได้ตั้ง Supabase — ต่อฐานข้อมูลจริงหรือ Supabase เมื่อไรจะปิดเองเสมอ
- สคริปต์ไม่ reset/ลบข้อมูล: migration เพิ่มอย่างเดียว ไฟล์เดิมไม่นำเข้าซ้ำ บัญชีทดสอบเพิ่มเฉพาะที่ยังไม่มี
- เริ่มใหม่จากศูนย์: หยุดระบบแล้วลบโฟลเดอร์ `.data/test-env` เอง

## ทดสอบกับ Supabase (โปรเจกต์ทดสอบ แยกจากระบบจริง)

1. สร้างโปรเจกต์ใหม่ที่ supabase.com ชื่อสื่อว่าเป็นทดสอบ เช่น `vacancy-r11-test` (ห้ามใช้โปรเจกต์ที่จะเป็นระบบจริง)
2. Authentication → Sign In / Providers: เปิด Email · ปิด "Allow new users to sign up"
3. Authentication → Users → Add user ×3 (ติ๊ก Auto Confirm) ใช้อีเมลทดสอบ เช่น `it-admin@…`, `it-staff-a@…`, `it-staff-b@…` รหัสผ่านเดียวกันทั้ง 3
4. สร้าง `.env.local` จาก `.env.example` แล้วใส่ (เก็บในเครื่อง ห้ามส่งในคอมเมนต์/แชต):
   - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` — Project Settings → API
   - `DATABASE_URL` — ปุ่ม Connect → Session pooler (ใส่รหัสผ่านฐานข้อมูล)
   - `SUPABASE_TARGET=test`
   - `TEST_ADMIN_EMAIL`, `TEST_STAFF_A_EMAIL`, `TEST_STAFF_B_EMAIL`, `TEST_USERS_PASSWORD`
5. `npm run supabase:test-setup` — สร้างตาราง นำเข้า **ข้อมูลตัวอย่างสังเคราะห์** (ไม่ใช่ข้อมูลจริง) และผูกสิทธิ์บัญชีทดสอบ (A = จังหวัดทดสอบ ก, B = จังหวัดทดสอบ ข) · ไม่ reset/ลบ และจะหยุดถ้าพบข้อมูลอื่นในฐานข้อมูล
6. `npm run test:supabase` — ทดสอบล็อกอิน/ออก, ไม่ล็อกอิน (401 และ RLS), ต่างหน่วยข้ามสิทธิ์ไม่ได้ (403), ผู้ดูแลเห็นตามสิทธิ์ (แก้ไขที่ทดสอบจะคืนค่าเองตอนจบ)
7. ทดลองหน้าจอ: `npm run dev` → http://localhost:3000/login ล็อกอินด้วยบัญชีทดสอบ

## ตั้งค่า Supabase ระบบจริง (ทำเมื่อพร้อม — ห้ามวางรหัสผ่าน/คีย์ในคอมเมนต์หรือแชต)

1. สร้างโปรเจกต์ที่ supabase.com (แนะนำ region Singapore) ตั้งรหัสผ่านฐานข้อมูลแล้วเก็บไว้เอง
2. Authentication → Sign In / Providers: เปิด Email และ **ปิด "Allow new users to sign up"** (ให้ผู้ดูแลเป็นคนเพิ่มบัญชีเท่านั้น)
3. Authentication → Users → Add user (ใส่อีเมล/รหัสผ่าน, Auto confirm) สำหรับผู้ดูแลคนแรก แล้วคัดลอก User UID
4. ใส่ค่าใน `.env.local` บนเครื่องที่จะรัน (ไม่ commit):
   - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` จาก Project Settings → API
   - `DATABASE_URL` จากปุ่ม Connect (Session pooler) ใส่รหัสผ่านฐานข้อมูล
5. รัน `npm run db:migrate`, `npm run db:import -- data/raw/source.xlsx`
6. ลงทะเบียนผู้ใช้ในแอป:
   - `npm run db:add-user -- <User UID> <email> admin`
   - `npm run db:add-user -- <User UID> <email> staff --province "<ชื่อจังหวัด>"`

## โครงสร้าง

```
db/migrations/        0001_schema.sql (ตาราง, RLS, vacancy_due_status) · 0002_seed_master.sql (ขั้นตอน 24/6 กลุ่ม, ระยะเวลา 6, ชนิดธง)
src/lib/import/       อ่าน xlsx (ค่าดิบ) · จำแนก/ติดธง · โหลดเข้าฐานข้อมูล
src/lib/vacancy/      ขอบเขตสิทธิ์ · รายการ/รายละเอียด/แก้ความคืบหน้า + change_log
src/lib/api/          route handlers (ตรวจ 401/403/404/409/415/422)
src/app/              หน้า /, /login, /staff และ API routes
scripts/              migrate · import · report · add-user · check-commit-safety
tests/                synthetic fixture, สิทธิ์/API, นำเข้า, ไฟล์จริง (ข้ามถ้าไม่มี SOURCE_XLSX)
```
