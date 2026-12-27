import mascot from "../../../assets/lyceum.svg";
import { useCallback, useEffect, useRef, useState } from "react";
import { fetchHistory, fetchModules, fetchNotes, streamChat, streamSpeak, type ModuleInfo } from "./api";
import ModulePicker from "./components/ModulePicker";
import Composer from "./components/Composer";
import Message, { type ChatMessage } from "./components/Message";
import NotesPanel from "./components/NotesPanel";
import { useClipsPlayer } from "./useClipsPlayer";

import { readStored, writeStored, useWorkspace } from "./workspace";
import { languages, isLanguage } from "../../shared/src/languages";
import { ChevronDown, Languages, MessageSquare, Square, X } from "lucide-react";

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
  const { enqueue, stop, play, playing } = useClipsPlayer();

  const [locale, setLocale] = useState(() => readStored("lyceum.language") ?? "Hinglish");
  const language = isLanguage(locale) ? locale : undefined;
  const [capturing, setCapturing] = useState(false);
  const { view, select, width, tabs, divider } = useWorkspace(capturing);
  const [draft, setDraft] = useState("");
  const editor = useRef<HTMLTextAreaElement>(null);
  function insert(text: string) {
    if (view === "Notes") select("Tutor");
    setDraft((prev) => (prev ? prev + "\n" + text : text));
    requestAnimationFrame(() => editor.current?.focus());
  }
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
    setDraft("");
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
      patchMessage(message.id, (m) => ({ ...m, voiceError: undefined }));
      setBanner("");
      const playToken = stop();
      try {
        await streamSpeak({ id: moduleId, text: message.text, language }, (event) => {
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
    [moduleId, play, stop, enqueue, patchMessage, language],
  );

  useEffect(() => {
    const el = transcriptRef.current;
    if (!el || !stickRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [messages, view]);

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
        await streamChat({ id: activeModule, text, say: wantVoice, language }, (event) => {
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
            patchMessage(assistantId, (m) => ({ ...m, pending: false }));
          }
        });
        patchMessage(assistantId, (m) => (m.pending ? { ...m, pending: false } : m));
      } catch (err) {
        patchMessage(assistantId, (m) => ({ ...m, error: (err as Error).message, pending: false }));
      } finally {
        if (sendSeq.current === mySend) setBusy(false);
      }
    },
    [moduleId, busy, say, stop, enqueue, patchMessage, language],
  );

  const stopControl = playing && (
    <button className="stop-audio" onClick={stop} aria-label="Stop audio" title="Stop audio">
      <Square fill="currentColor" />
      <span>Stop audio</span>
    </button>
  );

  const activeTitle = modules.find((m) => m.id === moduleId)?.title ?? "";

  return (
    <div className="app">
      <header>
        <div className="brand">
          <img src={mascot} width={42} height={42} alt="" />
          <strong>lyceum</strong>
        </div>
        <ModulePicker modules={modules} current={moduleId} disabled={busy || capturing} onSelect={setModuleId} />
        {tabs}
      </header>
      {banner && (
        <div className="banner" role="alert">
          {banner}
          <button aria-label="Dismiss" onClick={() => setBanner("")}>
            <X />
          </button>
        </div>
      )}
      <div
        className="layout"
        data-view={view}
        style={view === "Split" ? { gridTemplateColumns: width + "% 12px minmax(0,1fr)" } : undefined}
      >
        <NotesPanel
          key={moduleId}
          title={activeTitle}
          markdown={notes}
          loading={notesLoading}
          onQuote={insert}
          playback={view === "Notes" && stopControl}
        />
        {view === "Split" && divider}
        <main className="chat">
          <div className="panel-head">
            <b>
              <MessageSquare />
              Tutor
            </b>
            {view !== "Notes" && stopControl}
            <label className="pick language">
              <Languages />
              <select
                value={language ?? "Default"}
                aria-label="Tutor and voice language"
                disabled={busy || capturing || generatingId !== null}
                onChange={(e) => {
                  stop();
                  setLocale(e.target.value);
                  writeStored("lyceum.language", e.target.value);
                  setMessages((prev) => prev.map((m) => ({ ...m, clips: [], voiceError: undefined })));
                }}
              >
                {Object.keys(languages).map((name) => (
                  <option key={name}>{name}</option>
                ))}
                <option value="Default">Default</option>
              </select>
              <ChevronDown />
            </label>
            <label className="say">
              Speak replies
              <input
                type="checkbox"
                role="switch"
                checked={say}
                onChange={(e) => {
                  setSay(e.target.checked);
                  if (!e.target.checked) stop();
                }}
              />
            </label>
          </div>
          <div
            className="transcript"
            ref={transcriptRef}
            aria-live="polite"
            onScroll={(e) => {
              const el = e.currentTarget;
              stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
            }}
          >
            <div className="thread">
              {!messages.length && (
                <div className="welcome">
                  <img width={72} height={72} src={mascot} alt="" />
                  <h2>{notesLoading ? "Opening your lesson…" : activeTitle || "No modules found"}</h2>
                  {moduleId && !notesLoading && (
                    <p>What have you tried so far? Type your prediction or ask by voice.</p>
                  )}
                </div>
              )}
              {messages.map((message) => (
                <Message
                  key={message.id}
                  message={message}
                  onSpeak={speakMessage}
                  generatingId={generatingId}
                  disabled={busy || capturing}
                />
              ))}
            </div>
          </div>

          <Composer
            key={moduleId}
            busy={busy}
            moduleReady={!!moduleId && !notesLoading}
            moduleId={moduleId}
            onSend={send}
            onError={setBanner}
            language={language}
            text={draft}
            setText={setDraft}
            editor={editor}
            insert={insert}
            onCapture={setCapturing}
            stopAudio={stop}
          />
        </main>
      </div>
    </div>
  );
}
