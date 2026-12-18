import { body, handle, requireTeacher } from "@/lib/api";
import { teacherAction, teacherOverview } from "@/lib/service";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return handle(async () => {
    requireTeacher(req);
    return teacherOverview();
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    requireTeacher(req);
    return teacherAction(await body(req));
  });
}
