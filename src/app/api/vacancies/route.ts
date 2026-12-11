import { handlers } from "@/lib/api/route-deps";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  return handlers.listVacancies(req);
}
