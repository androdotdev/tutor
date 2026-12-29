import { useRef, useState, type ReactNode } from "react";
import { ArrowDown, BookOpen, Languages, Search, TextQuote, X } from "lucide-react";
import { readStored, writeStored } from "../lib/storage";
import Markdown from "./Markdown";

interface Props {
  playback: ReactNode;
  title: string;
  markdown: string;
  loading: boolean;
  onQuote: (text: string) => void;
  onTranslate?: () => void;
  translateLanguage?: string;
  translated?: boolean;
  partial?: boolean;
  translating?: boolean;
  translateError?: string;
}
export default function NotesPanel({
  title,
  markdown,
  loading,
  onQuote,
  playback,
  onTranslate,
  translateLanguage,
  translated,
  partial,
  translating,
  translateError,
}: Props) {
  const [size, setSize] = useState(() => Number(readStored("lyceum.notesSize")) || 16);
  const [search, setSearch] = useState(false);
  const [query, setQuery] = useState("");
  const [hint, setHint] = useState(false);
  const [count, setCount] = useState("");
  const article = useRef<HTMLDivElement>(null);
  const match = useRef(0);
  const trigger = useRef<HTMLButtonElement>(null);
  function closeSearch() {
    const selection = getSelection();
    if (selection && article.current?.contains(selection.anchorNode)) selection.removeAllRanges();
    setSearch(false);
    setQuery("");
    setCount("");
    match.current = 0;
    requestAnimationFrame(() => trigger.current?.focus());
  }
  function find(term: string) {
    const walker = document.createTreeWalker(article.current!, NodeFilter.SHOW_TEXT);
    const results: Range[] = [];
    if (term.trim()) {
      const needle = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const pattern = new RegExp(needle, "giu");
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (const hit of node.textContent!.matchAll(pattern)) {
          const i = hit.index;
          const r = new Range();
          r.setStart(node, i);
          r.setEnd(node, i + hit[0].length);
          results.push(r);
        }
      }
    }
    const pos = results.length ? match.current % results.length : 0;
    const range = results[pos];
    setCount(!term ? "" : range ? pos + 1 + " / " + results.length : "No matches");
    const selection = getSelection();
    selection?.removeAllRanges();
    if (range) {
      selection?.addRange(range);
      article.current!.scrollTop +=
        range.getBoundingClientRect().top - article.current!.getBoundingClientRect().top - 60;
      match.current++;
    }
  }
  function quote() {
    const s = getSelection();
    if (
      !s?.toString().trim() ||
      !article.current?.contains(s.anchorNode) ||
      !article.current.contains(s.focusNode)
    ) {
      setHint(true);
      return;
    }
    onQuote("“" + s.toString().trim() + "”\n");
    s.removeAllRanges();
    setHint(false);
  }
  return (
    <aside className="notes" aria-label="Module notes">
      <div className="panel-head">
        <b>
          <BookOpen />
          Module notes
        </b>
        {search && (
          <form
            className="find"
            onKeyDown={(e) => {
              if (e.key === "Escape") closeSearch();
            }}
            onSubmit={(e) => {
              e.preventDefault();
              find(query);
            }}
          >
            <input
              autoFocus
              aria-label="Find in notes"
              placeholder="Search notes"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                match.current = 0;
                setCount("");
              }}
            />
            <small role="status">{count}</small>
            <button aria-label="Next match" title="Next match">
              <ArrowDown />
            </button>
            <button type="button" aria-label="Close search" onClick={closeSearch}>
              <X />
            </button>
          </form>
        )}
        {hint && (
          <div className="hint" role="status">
            Select text first
            <button aria-label="Dismiss hint" onClick={() => setHint(false)}>
              <X />
            </button>
          </div>
        )}
        {playback}
        {!search && (
          <>
            {onTranslate && (
              <button
                type="button"
                className="translate-notes"
                title={
                  translating
                    ? "Translating notes with Sarvam Mayura…"
                    : translated
                      ? "Show original notes"
                      : `Translate notes to ${translateLanguage} with Sarvam Mayura`
                }
                aria-label={
                  translating
                    ? "Translating notes"
                    : translated
                      ? "Show original notes"
                      : `Translate notes to ${translateLanguage}`
                }
                aria-pressed={translated}
                disabled={translating}
                onClick={onTranslate}
              >
                <Languages />
              </button>
            )}
            <button
              title="Search notes"
              aria-label="Search notes"
              ref={trigger}
              onClick={() => {
                setHint(false);
                setSearch(true);
              }}
            >
              <Search />
            </button>
            <button
              title="Change text size"
              aria-label="Change text size"
              onClick={() => {
                const n = size === 16 ? 18 : size === 18 ? 20 : 16;
                setSize(n);
                writeStored("lyceum.notesSize", String(n));
              }}
            >
              Aa
            </button>
            <button
              title="Quote selection in chat"
              aria-label="Quote selection in chat"
              onMouseDown={(e) => e.preventDefault()}
              onClick={quote}
            >
              <TextQuote />
            </button>
          </>
        )}
      </div>
      {translating && (
        <p className="translation-status" role="status">
          Translating notes into {translateLanguage} with Sarvam Mayura…
        </p>
      )}
      {!translating && translateError && (
        <p className="translation-status error" role="alert">
          {translateError}
        </p>
      )}
      {!translating && !translateError && translated && (
        <p className="translation-status" role="status">
          Translated into {translateLanguage} by Sarvam Mayura{partial && ". Some sections remain in English to preserve formatting."}
        </p>
      )}
      <div ref={article} className="notes-body" style={{ fontSize: size }}>
        {loading ? (
          <p>Loading notes…</p>
        ) : (
          <>
            {title && !/^#\s/.test(markdown.trim()) && <h1>{title}</h1>}
            {markdown.trim() ? <Markdown source={markdown} /> : <p>No notes for this module yet.</p>}
          </>
        )}
      </div>
    </aside>
  );
}
