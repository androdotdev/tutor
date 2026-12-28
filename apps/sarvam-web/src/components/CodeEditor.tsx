"use client";

import { useEffect, useRef } from "react";
import { basicSetup } from "codemirror";
import { EditorView, keymap } from "@codemirror/view";
import { javascript } from "@codemirror/lang-javascript";
import { syntaxHighlighting } from "@codemirror/language";
import { classHighlighter } from "@lezer/highlight";

interface Props {
  value: string;
  onChange: (value: string) => void;
  onRun: () => void;
}

export default function CodeEditor(props: Props) {
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorView | null>(null);
  const latest = useRef(props);
  useEffect(() => { latest.current = props; });

  useEffect(() => {
    const view = new EditorView({
      parent: host.current!,
      doc: latest.current.value,
      extensions: [
        keymap.of([{ key: "Mod-Enter", run: () => { latest.current.onRun(); return true; } }]),
        basicSetup,
        javascript(),
        syntaxHighlighting(classHighlighter),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({ "aria-label": "Exercise source code", spellcheck: "false" }),
        EditorView.updateListener.of(update => {
          if (update.docChanged) {
            const next = update.state.doc.toString();
            if (next !== latest.current.value) latest.current.onChange(next);
          }
        }),
      ],
    });
    editor.current = view;
    return () => { view.destroy(); editor.current = null; };
  }, []);

  useEffect(() => {
    const view = editor.current;
    if (view && view.state.doc.toString() !== props.value) {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: props.value } });
    }
  }, [props.value]);

  return <div className="code-editor" ref={host} />;
}
