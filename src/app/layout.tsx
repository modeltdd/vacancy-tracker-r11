import type { Metadata } from "next";
import { Sarabun } from "next/font/google";
import { isTestMode } from "@/lib/auth/test-mode";
import "./globals.css";

const sarabun = Sarabun({
  subsets: ["thai", "latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sarabun",
  display: "swap",
});

export const metadata: Metadata = {
  title: "ติดตามการใช้ตำแหน่งว่าง เขตสุขภาพที่ 11 ปีงบ 2570",
  description: "ระบบติดตามการใช้ตำแหน่งว่าง เขตสุขภาพที่ 11",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="th" className={sarabun.variable}>
      <body className="min-h-screen bg-slate-50 font-sans text-slate-800 antialiased dark:bg-slate-950 dark:text-slate-100">
        {isTestMode() && (
          <div role="status" className="sticky top-0 z-50 bg-amber-400 px-4 py-1.5 text-center text-sm font-semibold text-amber-950">
            โหมดทดสอบ · บัญชีจำลอง ไม่ใช่ระบบจริง · ข้อมูลอยู่บนเครื่องนี้เท่านั้น
          </div>
        )}
        {children}
      </body>
    </html>
  );
}
