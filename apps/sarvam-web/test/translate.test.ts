import { expect, test } from "bun:test";
import { translateNotes } from "../src/lib/translate";

const source = `# Title

Use \`const app = express();\` to create one.

\`\`\`js
const app = express();
\`\`\`

- First item
- Second item with https://example.com/docs.
`;

test("lesson translation preserves code, URLs and line breaks while batching under Mayura's limit", async () => {
  const calls: Array<{ url: string; headers: Headers; body: Record<string, string> }> = [];
  const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as Record<string, string>;
    calls.push({ url: String(input), headers: new Headers(init?.headers), body });
    return Response.json({ translated_text: body.input.replace(/[A-Za-z]+/g, (word) => word.toUpperCase()) });
  }) as typeof fetch;

  const {markdown: result} = await translateNotes(source, "Hindi", "test-key", fakeFetch);

  expect(result).toContain("# TITLE");
  expect(result).toContain("USE `const app = express();` TO CREATE ONE.");
  expect(result).toContain("```js\nconst app = express();\n```");
  expect(result).toContain("- FIRST ITEM\n- SECOND ITEM WITH https://example.com/docs.");
  expect(calls.length).toBeGreaterThan(0);
  for (const call of calls) {
    expect(call.url).toBe("https://api.sarvam.ai/translate");
    expect(call.headers.get("api-subscription-key")).toBe("test-key");
    expect(call.body.model).toBe("mayura:v1");
    expect(call.body.source_language_code).toBe("en-IN");
    expect(call.body.target_language_code).toBe("hi-IN");
    expect(call.body.mode).toBe("modern-colloquial");
    expect(call.body.output_script).toBe("fully-native");
    expect(call.body.input.length).toBeLessThanOrEqual(1000);
  }
});

test("Hinglish uses Mayura code-mixed Roman output", async () => {
  const bodies: Array<Record<string, string>> = [];
  const fakeFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as Record<string, string>;
    bodies.push(body);
    return Response.json({ translated_text: body.input });
  }) as typeof fetch;

  await translateNotes(source, "Hinglish", "test-key", fakeFetch);
  expect(bodies[0].target_language_code).toBe("hi-IN");
  expect(bodies[0].mode).toBe("code-mixed");
  expect(bodies[0].output_script).toBe("roman");
});

test("limits parallel calls and falls back only for the damaged section", async () => {
  let active = 0, peak = 0, calls = 0;
  const fetcher = (async (_url, init) => {
    const {input} = JSON.parse(String(init?.body));
    calls++;
    peak = Math.max(peak, ++active);
    await Bun.sleep(2);
    active--;
    return Response.json({translated_text: input.includes("bad") ? "missing tokens" : input.toUpperCase()});
  }) as typeof fetch;
  const lesson = ["good", "bad", "last"].map(word => word + " " + "a".repeat(620) + " `express()`").join("\n");
  const result = await translateNotes(lesson, "Hindi", "test", fetcher);
  expect(calls).toBe(3);
  expect(peak).toBe(2);
  expect(result.partial).toBe(true);
  expect(result.markdown.split("\n").map(line=>line.split(" ")[0])).toEqual(["GOOD","bad","LAST"]);
  expect(result.markdown.match(/express\(\)/g)).toHaveLength(3);
});
