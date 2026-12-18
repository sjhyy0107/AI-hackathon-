import { body, handle, requireStudent } from "@/lib/api";
import { studentAction, studentUnit } from "@/lib/service";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Ctx = { params: Promise<{ unitId: string }> };

export async function GET(req: Request, ctx: Ctx) {
  return handle(async () => {
    const studentId = requireStudent(req);
    const { unitId } = await ctx.params;
    return studentUnit(studentId, unitId);
  });
}

export async function POST(req: Request, ctx: Ctx) {
  return handle(async () => {
    const studentId = requireStudent(req);
    const { unitId } = await ctx.params;
    return studentAction(studentId, unitId, await body(req));
  });
}
