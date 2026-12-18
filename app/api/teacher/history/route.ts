import { handle, requireTeacher } from "@/lib/api";
import { teacherHistory } from "@/lib/service";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return handle(async () => {
    requireTeacher(req);
    return teacherHistory();
  });
}
