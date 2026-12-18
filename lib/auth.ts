import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * 간단한 세션: HMAC으로 서명한 쿠키.
 * - 학생: 반/번호/이름이 명단과 일치하면 로그인
 * - 교사: TEACHER_PASSCODE가 설정되어 있으면 암호 필요, 없으면(데모 모드) 누구나 교사 화면 사용 가능
 */

export type Session = { role: "student"; studentId: string } | { role: "teacher" };

/** 학생/교사 쿠키를 분리해서, 시연 때 한 브라우저에서 두 화면을 함께 열 수 있게 합니다 */
export const STUDENT_COOKIE = "ellis_student";
export const TEACHER_COOKIE = "ellis_teacher";
const DEMO_SECRET = "ellis-demo-secret-change-me";
const MAX_AGE_SEC = 60 * 60 * 24 * 14;

function secret(): string {
  return process.env.SESSION_SECRET || DEMO_SECRET;
}

export function usingDemoSecret(): boolean {
  return !process.env.SESSION_SECRET;
}

export function teacherPasscodeRequired(): boolean {
  return Boolean(process.env.TEACHER_PASSCODE);
}

export function checkTeacherPasscode(input: string): boolean {
  const code = process.env.TEACHER_PASSCODE;
  if (!code) return true;
  const a = Buffer.from(input ?? "");
  const b = Buffer.from(code);
  return a.length === b.length && timingSafeEqual(a, b);
}

function sign(payload: string): string {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

export function encodeSession(s: Session): string {
  const payload = Buffer.from(JSON.stringify({ ...s, exp: Date.now() + MAX_AGE_SEC * 1000 })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

export function decodeSession(token: string | undefined | null): Session | null {
  if (!token) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = sign(payload);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Session & { exp?: number };
    if (!data.exp || data.exp < Date.now()) return null;
    if (data.role === "teacher") return { role: "teacher" };
    if (data.role === "student" && typeof data.studentId === "string") return { role: "student", studentId: data.studentId };
    return null;
  } catch {
    return null;
  }
}

export function readCookie(header: string | null, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return undefined;
}

export function sessionCookie(role: Session["role"], value: string | null) {
  return {
    name: role === "teacher" ? TEACHER_COOKIE : STUDENT_COOKIE,
    value: value ?? "",
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production" && Boolean(process.env.VERCEL),
    path: "/",
    maxAge: value ? MAX_AGE_SEC : 0,
  };
}

export function studentIdFrom(cookieHeader: string | null): string | null {
  const s = decodeSession(readCookie(cookieHeader, STUDENT_COOKIE));
  return s?.role === "student" ? s.studentId : null;
}

export function isTeacherToken(token: string | undefined | null): boolean {
  if (!teacherPasscodeRequired()) return true;
  return decodeSession(token)?.role === "teacher";
}

export function isTeacher(cookieHeader: string | null): boolean {
  return isTeacherToken(readCookie(cookieHeader, TEACHER_COOKIE));
}

export const MAX_AGE = MAX_AGE_SEC;
