// Small, safe Markdown → HTML renderer for tutor replies and module notes.
// All source text is HTML-escaped before any tags are emitted, and links are
// restricted to http(s)/mailto so raw HTML or javascript: URLs can never run.

import { javascriptLanguage, typescriptLanguage } from "@codemirror/lang-javascript";
import { shell } from "@codemirror/legacy-modes/mode/shell";
import { StreamLanguage } from "@codemirror/language";
import { classHighlighter, highlightCode } from "@lezer/highlight";

const bash = StreamLanguage.define(shell);
const grammars = new Map<string, import("@codemirror/language").Language>([
  ["js", javascriptLanguage], ["javascript", javascriptLanguage],
  ["ts", typescriptLanguage], ["typescript", typescriptLanguage],
  ["sh", bash], ["bash", bash], ["shell", bash],
] as const);

function highlighted(code: string, lang: string) {
  const language = grammars.get(lang.toLowerCase());
  if (!language || code.length > 50000) return escapeHtml(code);
  let html = "";
  highlightCode(code, language.parser.parse(code), classHighlighter, (token, classes) => {
    const text = escapeHtml(token);
    html += classes ? `<span class="${classes}">${text}</span>` : text;
  }, () => { html += "\n"; });
  return html;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function safeHref(url: string): string | null {
  const trimmed = url.trim();
  if (/^https?:\/\//i.test(trimmed) || /^mailto:/i.test(trimmed)) return trimmed;
  return null;
}

const TOKEN_START = "\uE000";
const TOKEN_END = "\uE000";

function emphasize(text: string): string {
  return text
    .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
    .replace(/__([^_\n]+)__/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*\s][^*\n]*?[^*\s]|[^*\s])\*/g, "$1<em>$2</em>")
    .replace(/(^|[^\w])_([^_\s][^_\n]*?[^_\s]|[^_\s])_(?!\w)/g, "$1<em>$2</em>");
}

/** Render inline Markdown on text that has already been HTML-escaped. */
export function renderInline(escaped: string): string {
  const tokens: string[] = [];
  const stash = (html: string): string => `${TOKEN_START}${tokens.push(html) - 1}${TOKEN_END}`;

  let out = escaped.replace(/`([^`\n]+)`/g, (_, code: string) => stash(`<code>${code}</code>`));
  // Images are reduced to their alt text; the local app never loads remote media.
  out = out.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, "$1");
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label: string, url: string) => {
    const href = safeHref(url);
    if (!href) return label;
    return stash(
      `<a href="${href}" target="_blank" rel="noopener noreferrer">${emphasize(label)}</a>`,
    );
  });
  out = emphasize(out);

  const tokenRe = new RegExp(`${TOKEN_START}(\\d+)${TOKEN_END}`, "g");
  let prev = "";
  while (prev !== out) {
    prev = out;
    out = out.replace(tokenRe, (_, i: string) => tokens[Number(i)] ?? "");
  }
  return out;
}

function splitRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith("|")) trimmed = trimmed.slice(1);
  if (trimmed.endsWith("|")) trimmed = trimmed.slice(0, -1);
  return trimmed.split("|").map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  if (!line.includes("-") || !line.includes("|")) return false;
  const cells = splitRow(line);
  return cells.length >= 1 && cells.every((cell) => /^:?-{2,}:?$/.test(cell));
}

/** Render a Markdown document (headings, tables, lists, quotes, code fences, inline marks). */
export function renderMarkdown(source: string): string {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const html: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    const fence = /^\s*(```|~~~)\s*([\w+-]*)\s*$/.exec(line);
    if (fence) {
      const marker = fence[1];
      const lang = fence[2];
      const code: string[] = [];
      i++;
      while (i < lines.length && !new RegExp(`^\\s*${marker}\\s*$`).test(lines[i])) {
        code.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++; // closing fence
      const cls = lang ? ` class="language-${escapeHtml(lang)}"` : "";
      html.push(`<pre><code${cls}>${highlighted(code.join("\n"), lang)}</code></pre>`);
      continue;
    }

    if (!line.trim()) {
      i++;
      continue;
    }

    const heading = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      html.push(`<h${level}>${renderInline(escapeHtml(heading[2]))}</h${level}>`);
      i++;
      continue;
    }

    if (/^\s*([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
      html.push("<hr>");
      i++;
      continue;
    }

    if (line.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const header = splitRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
        rows.push(splitRow(lines[i]));
        i++;
      }
      const headHtml = header
        .map((cell) => `<th>${renderInline(escapeHtml(cell))}</th>`)
        .join("");
      const bodyHtml = rows
        .map(
          (row) =>
            `<tr>${row.map((cell) => `<td>${renderInline(escapeHtml(cell))}</td>`).join("")}</tr>`,
        )
        .join("");
      html.push(
        `<div class="table-wrap"><table><thead><tr>${headHtml}</tr></thead>${
          bodyHtml ? `<tbody>${bodyHtml}</tbody>` : ""
        }</table></div>`,
      );
      continue;
    }

    if (/^\s*>/.test(line)) {
      const quote: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) {
        quote.push(lines[i].replace(/^\s*>\s?/, ""));
        i++;
      }
      html.push(
        `<blockquote>${quote.map((q) => renderInline(escapeHtml(q))).join("<br>")}</blockquote>`,
      );
      continue;
    }

    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*+]\s+/, ""));
        i++;
      }
      html.push(
        `<ul>${items.map((it) => `<li>${renderInline(escapeHtml(it))}</li>`).join("")}</ul>`,
      );
      continue;
    }

    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+[.)]\s+/, ""));
        i++;
      }
      html.push(
        `<ol>${items.map((it) => `<li>${renderInline(escapeHtml(it))}</li>`).join("")}</ol>`,
      );
      continue;
    }

    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^\s*(```|~~~)/.test(lines[i]) &&
      !/^#{1,6}\s+/.test(lines[i]) &&
      !/^\s*>/.test(lines[i]) &&
      !/^\s*[-*+]\s+/.test(lines[i]) &&
      !/^\s*\d+[.)]\s+/.test(lines[i]) &&
      !/^\s*([-*_])(?:\s*\1){2,}\s*$/.test(lines[i])
    ) {
      para.push(lines[i]);
      i++;
    }
    html.push(`<p>${para.map((p) => renderInline(escapeHtml(p))).join("<br>")}</p>`);
  }

  return html.join("\n");
}
