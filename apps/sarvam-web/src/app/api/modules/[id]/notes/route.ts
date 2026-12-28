import { findModule } from "../../../../../lib/course";
import { json } from "../../../../../lib/http";

export const runtime = "nodejs";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const mod = findModule(decodeURIComponent(id));
  if (!mod) return new Response("module not found", { status: 404 });
  return json({ id: mod.id, title: mod.title, markdown: mod.readme });
}
