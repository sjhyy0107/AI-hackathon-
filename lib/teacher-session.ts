import { cookies } from "next/headers";
import { isTeacherToken, TEACHER_COOKIE } from "./auth";

/** 서버 컴포넌트(교사 페이지)에서 교사 로그인 여부 확인 */
export async function teacherSignedIn(): Promise<boolean> {
  return isTeacherToken((await cookies()).get(TEACHER_COOKIE)?.value);
}
