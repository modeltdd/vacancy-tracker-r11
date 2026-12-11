# vacancy-tracker-r11

ระบบติดตามการใช้ตำแหน่งว่าง เขตสุขภาพที่ 11 ปีงบประมาณ 2570

- หน้าเจ้าหน้าที่ (ล็อกอิน): บันทึก/ติดตามขั้นตอนรายตำแหน่ง
- Dashboard สาธารณะ: สรุปตามจังหวัดและสายงาน
- ส่งออก Excel คอลัมน์ A–Z ตามแบบเดิม

Stack (planned): Next.js (App Router, TypeScript) + Tailwind + PostgreSQL (Supabase), deploy on Vercel.

## Data and secrets

- **ห้าม** commit ไฟล์ Excel ข้อมูลจริง รหัสผ่าน หรือ API keys — `.gitignore` บล็อก `*.xlsx`, `*.csv`, `.env*` ไว้แล้ว
- ใช้ `.env.example` เป็นแม่แบบ แล้วสร้าง `.env.local` ในเครื่อง

## Status

Repository bootstrap. Application scaffold, schema and import come next.
