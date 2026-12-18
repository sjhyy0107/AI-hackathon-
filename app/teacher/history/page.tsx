import HistoryView from "@/components/HistoryView";
import TeacherGate from "@/components/TeacherGate";
import { teacherSignedIn } from "@/lib/teacher-session";

export const dynamic = "force-dynamic";

export default async function HistoryPage() {
  return <main className="container wide">{(await teacherSignedIn()) ? <HistoryView /> : <TeacherGate />}</main>;
}
