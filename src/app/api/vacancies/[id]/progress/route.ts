import { handlers } from "@/lib/api/route-deps";

export const dynamic = "force-dynamic";

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return handlers.patchProgress(req, id);
}
