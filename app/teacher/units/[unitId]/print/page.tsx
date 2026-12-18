import PrintJourneys from "@/components/PrintJourneys";
import TeacherGate from "@/components/TeacherGate";
import { teacherSignedIn } from "@/lib/teacher-session";

export const dynamic = "force-dynamic";

export default async function PrintPage({ params }: { params: Promise<{ unitId: string }> }) {
  const { unitId } = await params;
  return <main className="container wide">{(await teacherSignedIn()) ? <PrintJourneys unitId={unitId} /> : <TeacherGate />}</main>;
}
