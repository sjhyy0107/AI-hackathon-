import TeacherGate from "@/components/TeacherGate";
import TeacherUnit, { type Tab } from "@/components/TeacherUnit";
import { teacherSignedIn } from "@/lib/teacher-session";

export const dynamic = "force-dynamic";

const TABS: Tab[] = ["scoring", "dashboard", "teams"];

export default async function TeacherUnitPage({
  params,
  searchParams,
}: {
  params: Promise<{ unitId: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const [{ unitId }, { tab }] = await Promise.all([params, searchParams]);
  if (!(await teacherSignedIn())) {
    return (
      <main className="container">
        <TeacherGate />
      </main>
    );
  }
  const initialTab = TABS.includes(tab as Tab) ? (tab as Tab) : "scoring";
  return (
    <main className="container wide">
      <TeacherUnit key={unitId} unitId={unitId} initialTab={initialTab} />
    </main>
  );
}
