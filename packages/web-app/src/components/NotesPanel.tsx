import Markdown from "./Markdown";

interface NotesPanelProps {
  title: string;
  markdown: string;
  loading: boolean;
}

export default function NotesPanel({ title, markdown, loading }: NotesPanelProps) {
  return (
    <aside className="notes" aria-label="Module notes">
      <div className="panel-head">
        <span className="panel-kicker">notes</span>
        <span className="panel-title">{title || "module README"}</span>
      </div>
      <div className="notes-body">
        {loading ? (
          <p className="dim">loading notes…</p>
        ) : markdown.trim() ? (
          <Markdown source={markdown} className="notes-md" />
        ) : (
          <p className="dim">No notes for this module yet.</p>
        )}
      </div>
    </aside>
  );
}
