import type { Metadata, Viewport } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "Ellis · AI 보조교사",
  description: "기후변화 대응 편지 쓰기 — 수준별 단계 힌트로 고쳐 쓰는 AI 보조교사 Ellis",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body>
        <header className="topbar">
          <div className="topbar-inner">
            <Link href="/" className="brand">
              <span className="avatar" style={{ width: "2rem", height: "2rem", fontSize: "0.95rem" }}>
                E
              </span>
              Ellis <small>AI 보조교사</small>
            </Link>
            <nav>
              <Link href="/student">학생</Link>
              <Link href="/teacher">교사</Link>
            </nav>
          </div>
        </header>
        {children}
      </body>
    </html>
  );
}
