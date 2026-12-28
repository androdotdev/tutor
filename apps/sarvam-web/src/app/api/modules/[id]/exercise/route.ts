import { findModule } from "../../../../../lib/course";
import { json } from "../../../../../lib/http";

export const runtime = "nodejs";

/** Ships the starter stub + tests to the browser-side runner (no code runs on the server). */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const mod = findModule(decodeURIComponent(id));
  if (!mod) return new Response("module not found", { status: 404 });
  return json({ id: mod.id, exercise: mod.exercise, tests: mod.tests });
}
