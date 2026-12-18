import { body, handle, requireTeacher } from "@/lib/api";
import { teacherUnit, teacherUnitAction } from "@/lib/service";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Ctx = { params: Promise<{ unitId: string }> };

export async function GET(req: Request, ctx: Ctx) {
  return handle(async () => {
    requireTeacher(req);
    const { unitId } = await ctx.params;
    return teacherUnit(unitId);
  });
}

export async function POST(req: Request, ctx: Ctx) {
  return handle(async () => {
    requireTeacher(req);
    const { unitId } = await ctx.params;
    return teacherUnitAction(unitId, await body(req));
  });
}
