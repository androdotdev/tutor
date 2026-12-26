import { describe, expect, test } from "bun:test";
import { renderMarkdown } from "../src/markdown";

describe("renderMarkdown", () => {
  test("renders bold and inline code without raw markers", () => {
    const html = renderMarkdown("Explain **side effects** and `run_tests`.");
    expect(html).toContain("<strong>side effects</strong>");
    expect(html).toContain("<code>run_tests</code>");
    expect(html).not.toContain("**");
    expect(html).not.toContain("`");
  });

  test("escapes raw HTML and fenced code", () => {
    const html = renderMarkdown('```js\nconst x = "<script>alert(1)</script>";\n```');
    expect(html).toContain('<pre><code class="language-js">');
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<script>");
  });

  test("escapes raw HTML outside code", () => {
    const html = renderMarkdown('<img src=x onerror=alert(1)>');
    expect(html).toContain("&lt;img");
    expect(html).not.toContain("<img");
  });

  test("sanitizes links and reduces images to alt text", () => {
    const ok = renderMarkdown("See [the docs](https://example.com/a_b).");
    expect(ok).toContain('href="https://example.com/a_b"');
    expect(ok).toContain('rel="noopener noreferrer"');
    expect(ok).toContain(">the docs</a>");
    const bad = renderMarkdown("[click](javascript:alert(1))");
    expect(bad).toContain("click");
    expect(bad).not.toContain("javascript:");
    expect(bad).not.toContain("<a ");
    const img = renderMarkdown("![diagram](https://example.com/d.png)");
    expect(img).toContain("diagram");
    expect(img).not.toContain("<img");
  });

  test("renders headings, lists, quotes, and horizontal rules", () => {
    const html = renderMarkdown(
      "## Goal\n\n- one\n- two\n\n1. first\n2. second\n\n> quoted\n\n---",
    );
    expect(html).toContain("<h2>Goal</h2>");
    expect(html).toContain("<ul><li>one</li><li>two</li></ul>");
    expect(html).toContain("<ol><li>first</li><li>second</li></ol>");
    expect(html).toContain("<blockquote>quoted</blockquote>");
    expect(html).toContain("<hr>");
  });

  test("renders Markdown tables with inline formatting", () => {
    const html = renderMarkdown(
      "| Category | Example |\n| --- | --- |\n| **I/O** | `console.log()` |\n| State | `count++` |",
    );
    expect(html).toContain('<div class="table-wrap"><table>');
    expect(html).toContain("<th>Category</th><th>Example</th>");
    expect(html).toContain("<td><strong>I/O</strong></td><td><code>console.log()</code></td>");
    expect(html).toContain("<td>State</td><td><code>count++</code></td>");
  });

  test("does not italicize underscores inside identifiers", () => {
    const html = renderMarkdown("Call run_tests before guessing.");
    expect(html).toContain("run_tests");
    expect(html).not.toContain("<em>");
  });

  test("renders italics and handles partial/streaming text", () => {
    expect(renderMarkdown("This is *important*.")).toContain("<em>important</em>");
    const partial = renderMarkdown("Working on **side");
    expect(partial).toContain("**side");
  });
});
