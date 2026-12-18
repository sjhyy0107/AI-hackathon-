import StudentUnit from "@/components/StudentUnit";

export const dynamic = "force-dynamic";

export default async function StudentUnitPage({ params }: { params: Promise<{ unitId: string }> }) {
  const { unitId } = await params;
  return (
    <main className="container">
      <StudentUnit unitId={unitId} />
    </main>
  );
}
