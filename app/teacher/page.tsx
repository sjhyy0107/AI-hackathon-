import FeedbackDesign from "@/components/FeedbackDesign";
import TeacherGate from "@/components/TeacherGate";
import TeacherHome from "@/components/TeacherHome";
import { teacherSignedIn } from "@/lib/teacher-session";

export const dynamic = "force-dynamic";

export default async function TeacherPage() {
  const ok = await teacherSignedIn();
  return <main className="container">{ok ? <TeacherHome design={<FeedbackDesign />} /> : <TeacherGate />}</main>;
}
