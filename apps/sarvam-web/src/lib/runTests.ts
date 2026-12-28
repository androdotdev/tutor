/**
 * Browser-side `bun:test`-compatible runner.
 *
 * The learner's exercise never reaches the server: we build a Blob Web Worker
 * with a small describe/test/expect shim, rewrite the test module's imports to
 * point at the learner's in-browser code, and capture the output verbatim for
 * the tutor to interpret.
 */
export const WORKER_SOURCE = `
let lines = [];
let pass = 0;
let fail = 0;
const queue = [];
const stack = [];

function fmt(v) {
  if (typeof v === "function") return "[Function]";
  try { return JSON.stringify(v) ?? String(v); } catch { return String(v); }
}
function assert(ok, message) {
  if (!ok) throw new Error(message);
}
function expect(actual) {
  const api = (negate) => ({
    toBe(expected) {
      assert(Object.is(actual, expected) !== negate,
        "expected " + fmt(actual) + (negate ? " not" : "") + " to be " + fmt(expected));
    },
    toEqual(expected) {
      const ok = JSON.stringify(actual) === JSON.stringify(expected);
      assert(ok !== negate, "expected " + fmt(actual) + (negate ? " not" : "") + " to equal " + fmt(expected));
    },
    toBeTruthy() { assert(Boolean(actual) !== negate, "expected " + fmt(actual) + (negate ? " not" : "") + " to be truthy"); },
    toBeFalsy() { assert(!actual !== negate, "expected " + fmt(actual) + (negate ? " not" : "") + " to be falsy"); },
    toBeNull() { assert((actual === null) !== negate, "expected " + fmt(actual) + (negate ? " not" : "") + " to be null"); },
    toBeUndefined() { assert((actual === undefined) !== negate, "expected undefined mismatch"); },
    toBeDefined() { assert((actual !== undefined) !== negate, "expected defined mismatch"); },
    toContain(item) {
      const ok = typeof actual === "string" ? actual.includes(item) : Array.isArray(actual) && actual.includes(item);
      assert(ok !== negate, "expected " + fmt(actual) + (negate ? " not" : "") + " to contain " + fmt(item));
    },
    toHaveLength(n) { assert(actual?.length === n !== negate, "expected length " + n); },
    toBeGreaterThan(n) { assert(actual > n !== negate, "expected > " + n); },
    toBeLessThan(n) { assert(actual < n !== negate, "expected < " + n); },
    toBeTypeOf(t) { assert(typeof actual === t !== negate, "expected typeof " + t); },
    toBeInstanceOf(cls) { assert((actual instanceof cls) !== negate, "expected instanceof " + cls.name); },
    toMatch(re) { assert((re.test(String(actual))) !== negate, "expected to match " + re); },
    toThrow(expected) {
      let threw = false;
      let err;
      try { actual(); } catch (e) { threw = true; err = e; }
      assert(threw !== negate, "expected function " + (negate ? "not " : "") + "to throw");
      if (threw && expected !== undefined) {
        const msg = err instanceof Error ? err.message : String(err);
        assert(typeof expected === "string" ? msg.includes(expected) : expected.test?.(msg),
          "thrown error did not match expectation: " + msg);
      }
    },
  });
  const base = api(false);
  base.not = api(true);
  return base;
}
globalThis.expect = expect;
globalThis.describe = (name, fn) => { stack.push(name); try { fn(); } finally { stack.pop(); } };
globalThis.test = (name, fn) => queue.push({ label: [...stack, name].join(" > "), fn });
globalThis.it = globalThis.test;

self.onmessage = async (event) => {
  const { exercise, tests } = event.data;
  const exerciseUrl = URL.createObjectURL(new Blob([exercise], { type: "text/javascript" }));
  const patched = tests
    .replace(/import\\s*\\{[^}]*\\}\\s*from\\s*["']bun:test["'];?/g, "")
    .replace(/from\\s*["'](?:\\.\\.\\/)+exercise\\/index\\.js["']/g, "from " + JSON.stringify(exerciseUrl))
    .replace(/from\\s*["']\\.\\/exercise\\/index\\.js["']/g, "from " + JSON.stringify(exerciseUrl));
  const testsUrl = URL.createObjectURL(new Blob([patched], { type: "text/javascript" }));
  lines.push("bun test (browser runner)");
  lines.push("");
  try {
    await import(/* webpackIgnore: true */ testsUrl);
    for (const item of queue) {
      try {
        await item.fn();
        pass++;
        lines.push("  ✓ " + item.label);
      } catch (err) {
        fail++;
        lines.push("  ✗ " + item.label);
        lines.push("    " + (err instanceof Error ? err.message : String(err)));
      }
    }
  } catch (err) {
    fail++;
    lines.push("  ✗ module failed to load");
    lines.push("    " + (err instanceof Error ? err.message : String(err)));
  } finally {
    URL.revokeObjectURL(exerciseUrl);
    URL.revokeObjectURL(testsUrl);
  }
  lines.push("");
  lines.push(" " + pass + " pass");
  lines.push(" " + fail + " fail");
  self.postMessage({ output: lines.join("\\n"), pass, fail });
};
`;

export interface TestResult {
  output: string;
  pass: number;
  fail: number;
}

export function runBrowserTests(exercise: string, tests: string): Promise<TestResult> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(new Blob([WORKER_SOURCE], { type: "text/javascript" }));
    const worker = new Worker(url);
    const timeout = setTimeout(() => {
      cleanup();
      reject(new Error("Tests stopped after 5 seconds. Check for an infinite loop."));
    }, 5000);
    const cleanup = () => {
      clearTimeout(timeout);
      worker.terminate();
      URL.revokeObjectURL(url);
    };
    worker.onmessage = (event: MessageEvent<TestResult>) => {
      cleanup();
      resolve(event.data);
    };
    worker.onerror = (event) => {
      cleanup();
      reject(new Error(event.message || "test runner crashed"));
    };
    worker.postMessage({ exercise, tests });
  });
}
