import { renderMarkdown as render, escapeHtml } from "../generated/markdown";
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

export function renderMarkdown(source: string) {
  return render(source, highlighted);
}
