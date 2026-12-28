import { modules } from "../../../lib/course";

export function GET() {
  return Response.json(modules.map(({ id, title }) => ({ id, title })));
}
