import { handle, requireStudent } from "@/lib/api";
import { studentHome } from "@/lib/service";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return handle(async () => studentHome(requireStudent(req)));
}
