// bun packages/cli/scripts/update-models.ts [local models.dev api.json]
import { parseCatalog } from "../src/catalog";
const raw = process.argv[2] ? await Bun.file(process.argv[2]).json() :
  await (await fetch("https://models.dev/api.json")).json();
const entries = Object.entries(parseCatalog(raw)).sort(([a], [b]) => a.localeCompare(b));
if (!entries.length) throw new Error("Empty models.dev snapshot");
await Bun.write(new URL("../src/models.generated.json", import.meta.url),
  "{\n" + entries.map(([id, entry]) => "  " + JSON.stringify(id) + ": " + JSON.stringify(entry)).join(",\n") + "\n}\n");
