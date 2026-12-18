import { NextResponse } from "next/server";
import { body, handle } from "@/lib/api";
import { checkTeacherPasscode, encodeSession, isTeacher, sessionCookie, studentIdFrom } from "@/lib/auth";
import { appInfo, loginStudent, quickLoginList, ServiceError, studentBrief } from "@/lib/service";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return handle(async () => {
    const cookie = req.headers.get("cookie");
    return {
      info: appInfo(),
      student: await studentBrief(studentIdFrom(cookie)),
      teacher: isTeacher(cookie),
      quick: await quickLoginList(),
    };
  });
}

export async function POST(req: Request) {
  const res = await handle(async () => {
    const b = await body(req);
    if (b.role === "teacher") {
      if (!checkTeacherPasscode(String(b.passcode ?? ""))) throw new ServiceError(401, "교사 암호가 맞지 않아요.");
      return { role: "teacher" as const, token: encodeSession({ role: "teacher" }) };
    }
    const s = await loginStudent(b);
    return {
      role: "student" as const,
      token: encodeSession({ role: "student", studentId: s.id }),
      student: { id: s.id, classId: s.classId, number: s.number, name: s.name },
    };
  });
  if (!res.ok) return res;
  const data = (await res.json()) as { role: "teacher" | "student"; token: string; student?: unknown };
  const out = NextResponse.json({ ok: true, role: data.role, student: data.student ?? null });
  out.cookies.set(sessionCookie(data.role, data.token));
  return out;
}

export async function DELETE(req: Request) {
  const role = new URL(req.url).searchParams.get("role") === "teacher" ? "teacher" : "student";
  const out = NextResponse.json({ ok: true });
  out.cookies.set(sessionCookie(role, null));
  return out;
}
