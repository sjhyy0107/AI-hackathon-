import { NextResponse } from "next/server";
import { isTeacher, studentIdFrom } from "./auth";
import { ServiceError } from "./service";

/** API 라우트 공통 처리: ServiceError → 상태 코드, 그 밖의 오류 → 500 */
export async function handle<T>(fn: () => Promise<T>): Promise<NextResponse> {
  try {
    return NextResponse.json(await fn(), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof ServiceError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error("[ellis]", e);
    return NextResponse.json({ error: "서버 오류가 발생했어요. 잠시 후 다시 시도해 주세요." }, { status: 500 });
  }
}

export async function body(req: Request): Promise<Record<string, unknown>> {
  try {
    const data = await req.json();
    return data && typeof data === "object" ? (data as Record<string, unknown>) : {};
  } catch {
    throw new ServiceError(400, "요청 형식이 올바르지 않아요.");
  }
}

export function requireStudent(req: Request): string {
  const id = studentIdFrom(req.headers.get("cookie"));
  if (!id) throw new ServiceError(401, "먼저 로그인해 주세요.");
  return id;
}

export function requireTeacher(req: Request): void {
  if (!isTeacher(req.headers.get("cookie"))) throw new ServiceError(401, "교사 암호로 로그인해 주세요.");
}
