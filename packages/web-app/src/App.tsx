import { useCallback, useEffect, useRef, useState } from "react";
import {
  fetchHistory,
  fetchModules,
  fetchNotes,
  streamChat,
  streamSpeak,
  type ModuleInfo,
} from "./api";
import Composer from "./components/Composer";
import Message, { type ChatMessage } from "./components/Message";
import NotesPanel from "./components/NotesPanel";
import { useClipsPlayer } from "./useClipsPlayer";

function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStored(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode / storage disabled */
  }
}

export default function App() {
  const [modules, setModules] = useState<ModuleInfo[]>([]);
  const [moduleId, setModuleId] = useState("");
  const [notes, setNotes] = useState("");
  const [notesLoading, setNotesLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [say, setSay] = useState(() => readStored("lyceum.say") === "1");
  const [banner, setBanner] = useState("");
  const [generatingId, setGeneratingId] = useState<number | null>(null);

  const nextId = useRef(1);
  const sendSeq = useRef(0);
  const transcriptRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const { enqueue, stop, play } = useClipsPlayer();

  const patchMessage = useCallback((id: number, updater: (message: ChatMessage) => ChatMessage) => {
    setMessages((prev) => prev.map((m) => (m.id === id ? updater(m) : m)));
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchModules()
      .then((list) => {
        if (cancelled) return;
        setModules(list);
        const saved = readStored("lyceum.module");
        const pick = list.find((m) => m.id === saved)?.id ?? list[0]?.id ?? "";
        setModuleId(pick);
      })
      .catch((err: Error) => {
        if (!cancelled) setBanner(`could not load modules: ${err.message}`);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    writeStored("lyceum.say", say ? "1" : "0");
  }, [say]);

  useEffect(() => {
    if (!moduleId) return;
    writeStored("lyceum.module", moduleId);
    let cancelled = false;
    setNotes("");
    setNotesLoading(true);
    setMessages([]);
    setBanner("");
    setGeneratingId(null);
    stickRef.current = true;
    stop();
    Promise.all([fetchNotes(moduleId), fetchHistory(moduleId)])
      .then(([moduleNotes, turns]) => {
        if (cancelled) return;
        setNotes(moduleNotes.markdown);
        setMessages(
          turns.map((turn) => ({
            id: nextId.current++,
            role: turn.who,
            text: turn.text,
          })),
        );
      })
      .catch((err: Error) => {
        if (!cancelled) setBanner(`could not load module: ${err.message}`);
      })
      .finally(() => {
        if (!cancelled) setNotesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [moduleId, stop]);

  const speakMessage = useCallback(
    async (message: ChatMessage) => {
      if (!moduleId) return;
      if (message.clips && message.clips.length > 0) {
        play(message.clips);
        return;
      }
      setGeneratingId(message.id);
      setBanner("");
      const playToken = stop();
      try {
        await streamSpeak({ id: moduleId, text: message.text }, (event) => {
          if (event.type === "audio") {
            patchMessage(message.id, (m) => ({
              ...m,
              clips: [...(m.clips ?? []), event.url],
            }));
            enqueue(event.url, playToken);
          } else if (event.type === "voice-error") {
            patchMessage(message.id, (m) => ({ ...m, voiceError: event.message }));
          } else if (event.type === "error") {
            patchMessage(message.id, (m) => ({ ...m, voiceError: event.message }));
          }
        });
      } catch (err) {
        patchMessage(message.id, (m) => ({
          ...m,
          voiceError: (err as Error).message,
        }));
      } finally {
        setGeneratingId((current) => (current === message.id ? null : current));
      }
    },
    [moduleId, play, stop, enqueue, patchMessage],
  );

  useEffect(() => {
    const el = transcriptRef.current;
    if (!el || !stickRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [messages]);

  const send = useCallback(
    async (text: string) => {
      if (!moduleId || busy) return;
      const activeModule = moduleId;
      const wantVoice = say;
      const mySend = ++sendSeq.current;
      const playToken = stop();
      setBusy(true);
      setBanner("");
      stickRef.current = true;

      const userId = nextId.current++;
      const assistantId = nextId.current++;
      setMessages((prev) => [
        ...prev,
        { id: userId, role: "user", text },
        { id: assistantId, role: "assistant", text: "", pending: true, clips: [] },
      ]);

      try {
        await streamChat({ id: activeModule, text, say: wantVoice }, (event) => {
          if (event.type === "text") {
            patchMessage(assistantId, (m) => ({ ...m, text: m.text + event.text, pending: false }));
          } else if (event.type === "audio") {
            patchMessage(assistantId, (m) => ({ ...m, clips: [...(m.clips ?? []), event.url] }));
            if (wantVoice) enqueue(event.url, playToken);
          } else if (event.type === "voice-error") {
            patchMessage(assistantId, (m) => ({ ...m, voiceError: event.message }));
          } else if (event.type === "error") {
            patchMessage(assistantId, (m) => ({ ...m, error: event.message, pending: false }));
          } else if (event.type === "done") {
            if (sendSeq.current === mySend) setBusy(false);
          }
        });
        patchMessage(assistantId, (m) => (m.pending ? { ...m, pending: false } : m));
      } catch (err) {
        patchMessage(assistantId, (m) => ({ ...m, error: (err as Error).message, pending: false }));
      } finally {
        if (sendSeq.current === mySend) setBusy(false);
      }
    },
    [moduleId, busy, say, stop, enqueue, patchMessage],
  );

  const activeTitle = modules.find((m) => m.id === moduleId)?.title ?? "";

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">╭─</span> <strong>lyceum</strong>
          <span className="brand-sub">local</span>
        </div>
        <label className="module-pick">
          <span className="pick-label">module</span>
          <select
            value={moduleId}
            onChange={(e) => setModuleId(e.target.value)}
            disabled={busy || modules.length <= 1}
            aria-label="Module"
          >
            {modules.map((m) => (
              <option key={m.id} value={m.id}>
                {m.id} · {m.title}
              </option>
            ))}
          </select>
        </label>
        <label className="say-toggle">
          <input type="checkbox" checked={say} onChange={(e) => setSay(e.target.checked)} />
          speak replies
        </label>
      </header>

      {banner ? (
        <div className="banner" role="alert">
          <span>{banner}</span>
          <button type="button" className="banner-x" onClick={() => setBanner("")}>
            dismiss
          </button>
        </div>
      ) : null}

      <div className="layout">
        <NotesPanel title={activeTitle} markdown={notes} loading={notesLoading} />
        <main className="chat">
          <div
            className="transcript"
            ref={transcriptRef}
            aria-live="polite"
            onScroll={(e) => {
              const el = e.currentTarget;
              stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
            }}
          >
            {messages.length === 0 && !notesLoading ? (
              <p className="empty dim">
                {modules.length
                  ? "Read the notes, or tell the tutor what you tried."
                  : "No modules found in this course."}
              </p>
            ) : null}
            {messages.map((message) => (
              <Message
                key={message.id}
                message={message}
                onSpeak={speakMessage}
                generatingId={generatingId}
              />
            ))}
          </div>
          <Composer
            busy={busy}
            moduleReady={Boolean(moduleId)}
            onSend={send}
            onError={setBanner}
          />
        </main>
      </div>
    </div>
  );
}
