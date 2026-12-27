import { useRef, useState } from "react";
import { Check, ChevronDown, Search, X } from "lucide-react";
import type { ModuleInfo } from "../api";

interface Props {
  modules: ModuleInfo[];
  current: string;
  disabled: boolean;
  onSelect: (id: string) => void;
}

export default function ModulePicker({ modules, current, disabled, onSelect }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const active = modules.find((m) => m.id === current);
  const matches = modules.filter((m) =>
    (m.id + " " + m.title).toLowerCase().includes(query.trim().toLowerCase()),
  );

  function choose(id: string) {
    dialog.current?.close();
    onSelect(id);
  }

  return (
    <div className="module">
      <button
        className="module-trigger"
        aria-haspopup="dialog"
        title="Switch module"
        disabled={disabled || !modules.length}
        onClick={() => {
          dialog.current?.showModal();
          search.current?.focus();
        }}
      >
        <span>{active ? active.id + " · " + active.title : "No modules"}</span>
        <ChevronDown />
      </button>
      <dialog
        ref={dialog}
        className="module-picker"
        aria-labelledby="module-heading"
        onClose={() => setQuery("")}
        onClick={(event) => {
          if (event.target === event.currentTarget) dialog.current?.close();
        }}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          event.preventDefault();
          const rows = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>(".module-row"));
          const index = rows.findIndex((row) => row === event.target);
          const next = event.key === "ArrowDown" ? index + 1 : index < 0 ? rows.length - 1 : index - 1;
          (rows[next] ?? search.current)?.focus();
        }}
      >
        <div className="module-sheet">
          <div className="module-heading">
            <strong id="module-heading">Switch module</strong>
            <button aria-label="Close module picker" onClick={() => dialog.current?.close()}><X /></button>
          </div>
          <label className="module-search">
            <Search />
            <input
              ref={search}
              aria-label="Search modules"
              placeholder="Search by title or number…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing && matches.length === 1)
                  choose(matches[0].id);
              }}
            />
          </label>
          <div className="module-list">
            {matches.map((m) => (
              <button
                key={m.id}
                className="module-row"
                aria-current={current === m.id ? "step" : undefined}
                onClick={() => choose(m.id)}
              >
                <span>{m.id}</span>{m.title}{current === m.id && <Check />}
              </button>
            ))}
            {!matches.length && <p role="status">No matching modules</p>}
          </div>
        </div>
      </dialog>
    </div>
  );
}
