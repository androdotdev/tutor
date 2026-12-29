"use client";
import Usage from "./Usage";
import Split from "./Split";

import { useCallback, useEffect, useRef, useState } from "react";
import { isLanguage, languages, type Language } from "../lib/languages";
import {
  fetchExercise,
  fetchModules,
  fetchNotes,
  fetchNotesTranslation,
  type NotesTranslation,
  streamChat,
  streamSpeak,
  type ModuleExercise,
  type ModuleInfo,
  type ModuleNotes,
} from "../lib/api";
import { readStored, writeStored } from "../lib/storage";
import { useClipsPlayer } from "../lib/useClipsPlayer";
import type { HistoryTurn } from "../lib/tutor";
import { formatTestMessage } from "../lib/tutor";
import Composer from "./Composer";
import ExercisePanel from "./ExercisePanel";
import Message, { type ChatMessage } from "./Message";
import NotesPanel from "./NotesPanel";

type View = "Notes" | "Exercise" | "Tutor";

export default function Workspace() {
  const [modules, setModules] = useState<ModuleInfo[]>([]);
  const [moduleId, setModuleId] = useState("");
  const [notes, setNotes] = useState<ModuleNotes | null>(null);
  const [exercise, setExercise] = useState<ModuleExercise | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [history, setHistory] = useState<HistoryTurn[]>([]);
  const [busy, setBusy] = useState(false);
  const [say, setSay] = useState(false);
  const [banner, setBanner] = useState("");
  const [generatingId, setGeneratingId] = useState<number | null>(null);
  const [view, setView] = useState<View>("Tutor");
  const [attachment, setAttachment] = useState("");
  const [testOutput, setTestOutput] = useState("");
  const [translation, setTranslation] = useState<NotesTranslation | null>(null);
  const [showTranslation, setShowTranslation] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [translateError, setTranslateError] = useState("");
  const translationCache = useRef(new Map<string, NotesTranslation>());
  const translationRequest = useRef(0);

  const nextId = useRef(1);
  const transcriptRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const { enqueue, stop, play, playing } = useClipsPlayer();

  const [locale, setLocale] = useState("Hinglish");
  const language = isLanguage(locale) ? locale : undefined;
  const [notesTarget, setNotesTarget] = useState<Language | null>(null);
  const target = notesTarget ?? (language && language !== "English" ? language : "Hinglish");
  const [draft, setDraft] = useState("");
  const editor = useRef<HTMLTextAreaElement>(null);

  const patchMessage = useCallback((id: number, updater: (m: ChatMessage) => ChatMessage) => {
    setMessages((prev) => prev.map((m) => (m.id === id ? updater(m) : m)));
  }, []);

  const insert = useCallback((text: string) => {
    setView("Tutor");
    setDraft((prev) => (prev ? prev + "\n" + text : text));
    requestAnimationFrame(() => editor.current?.focus());
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchModules()
      .then((list) => {
        if (cancelled) return;
        setModules(list);
        const saved = readStored("lyceum.module");
        setModuleId(list.find((m) => m.id === saved)?.id ?? list[0]?.id ?? "");
      })
      .catch((err: Error) => {
        if (!cancelled) setBanner(`could not load modules: ${err.message}`);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const saved = readStored("lyceum.language");
    if (isLanguage(saved) || saved === "Default") setLocale(saved);
    setSay(readStored("lyceum.say") === "1");
  }, []);

  useEffect(() => {
    if (!moduleId) return;
    writeStored("lyceum.module", moduleId);
    let cancelled = false;
    setDraft("");
    setNotes(null);
    setExercise(null);
    setAttachment("");
    setTestOutput("");
    translationRequest.current++;
    setTranslation(null);
    setShowTranslation(false);
    setTranslating(false);
    setTranslateError("");
    setMessages([]);
    setHistory([]);
    setBanner("");
    setGeneratingId(null);
    stickRef.current = true;
    stop();
    const stored = readStored(`lyceum.history.${moduleId}`);
    if (stored) {
      try {
        const parsed = JSON.parse(stored) as HistoryTurn[];
        if (Array.isArray(parsed)) {
          setHistory(parsed);
          setMessages(parsed.map((turn) => ({ id: nextId.current++, role: turn.who, text: turn.text })));
        }
      } catch {
        /* ignore corrupt local history */
      }
    }
    Promise.all([fetchNotes(moduleId), fetchExercise(moduleId)])
      .then(([n, ex]) => {
        if (cancelled) return;
        setNotes(n);
        setExercise(ex);
      })
      .catch((err: Error) => {
        if (!cancelled) setBanner(`could not load module: ${err.message}`);
      });
    return () => {
      cancelled = true;
    };
  }, [moduleId, stop]);

  useEffect(() => {
    const el = transcriptRef.current;
    if (!el || !stickRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [messages, view]);

  const appendTurn = useCallback((who: "user" | "assistant", text: string, module: string) => {
    setHistory((prev) => {
      const next = [...prev, { who, text }];
      writeStored(`lyceum.history.${module}`, JSON.stringify(next.slice(-60)));
      return next;
    });
  }, []);

  const send = useCallback(
    async (text: string) => {
      if (!moduleId || busy) return;
      const activeModule = moduleId;
      const turns = history;
      const sharedCode = attachment || undefined;
      setAttachment("");
      const wantVoice = say;
      const playToken = stop();
      setBusy(true);
      setBanner("");
      setView("Tutor");
      stickRef.current = true;

      const userId = nextId.current++;
      const assistantId = nextId.current++;
      setMessages((prev) => [
        ...prev,
        { id: userId, role: "user", text },
        { id: assistantId, role: "assistant", text: "", pending: true, clips: [] },
      ]);
      appendTurn("user", text, activeModule);

      let reply = "";
      try {
        await streamChat({ moduleId: activeModule, sharedCode, text, say: wantVoice, language, history: turns }, (event) => {
          if (event.type === "text") {
            reply += event.text;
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
        if (reply.trim()) appendTurn("assistant", reply.trim(), activeModule);
        patchMessage(assistantId, (m) => (m.pending ? { ...m, pending: false } : m));
      } catch (err) {
        patchMessage(assistantId, (m) => ({ ...m, error: (err as Error).message, pending: false }));
      } finally {
        setBusy(false);
      }
    },
    [moduleId, busy, history, attachment, say, language, stop, enqueue, patchMessage, appendTurn],
  );

  const speakMessage = useCallback(
    async (message: ChatMessage) => {
      if (!moduleId) return;
      if (message.clips?.length) {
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
          } else if (event.type === "voice-error" || event.type === "error") {
            patchMessage(message.id, (m) => ({ ...m, voiceError: event.message }));
          }
        });
      } catch (err) {
        patchMessage(message.id, (m) => ({ ...m, voiceError: (err as Error).message }));
      } finally {
        setGeneratingId((current) => (current === message.id ? null : current));
      }
    },
    [moduleId, language, play, stop, enqueue, patchMessage],
  );

  const translateFromNotes = useCallback(async () => {
    if (!moduleId) return;
    if (translation?.moduleId === moduleId && translation.language === target) {
      setTranslateError("");
      setShowTranslation((current) => !current);
      return;
    }
    const key = `${moduleId}:${target}`;
    const cached = translationCache.current.get(key);
    if (cached) {
      setTranslation(cached);
      setShowTranslation(true);
      setTranslateError("");
      return;
    }
    const request = ++translationRequest.current;
    setTranslating(true);
    setTranslateError("");
    try {
      const result = await fetchNotesTranslation(moduleId, target);
      translationCache.current.set(key, result);
      if (request !== translationRequest.current) return;
      setTranslation(result);
      setShowTranslation(true);
    } catch (err) {
      if (request === translationRequest.current) setTranslateError((err as Error).message);
    } finally {
      if (request === translationRequest.current) setTranslating(false);
    }
  }, [moduleId, target, translation]);

  const translatedNotes =
    showTranslation && translation?.moduleId === moduleId && translation.language === target
      ? translation.markdown
      : null;

  const stopControl = playing && (
    <button className="stop-audio" onClick={stop} aria-label="Stop audio" title="Stop audio">
      <span>Stop audio</span>
    </button>
  );

  const activeTitle = notes?.title ?? modules.find((m) => m.id === moduleId)?.title ?? "";
  const moduleReady = !!moduleId && !!notes && !!exercise;

  return (
    <div className="app">
      <header>
        <a className="brand" href="/">
          <img src="/lyceum.svg" width={42} height={42} alt="" />
          <strong>lyceum</strong>
          <span className="demo-label">Demo</span>
        </a>
        <div className="views" role="tablist" aria-label="Workspace panes">
          {(["Notes", "Exercise", "Tutor"] as View[]).map((name) => (
            <button
              key={name}
              role="tab"
              aria-selected={view === name}
              className={view === name ? "active" : ""}
              onClick={() => setView(name)}
            >
              {name}
            </button>
          ))}
        </div>
        <Usage busy={busy} modules={modules} />
        <label className="say">
          Speak replies
          <input
            type="checkbox"
            role="switch"
            checked={say}
            onChange={(e) => {
              setSay(e.target.checked);
              writeStored("lyceum.say", e.target.checked ? "1" : "0");
              if (!e.target.checked) stop();
            }}
          />
        </label>
      </header>
      {banner && (
        <div className="banner" role="alert">
          {banner}
          <button aria-label="Dismiss" onClick={() => setBanner("")}>
            ×
          </button>
        </div>
      )}
      <Split view={view}>
        <NotesPanel
          title={activeTitle}
          markdown={translatedNotes ?? notes?.markdown ?? ""}
          loading={!notes}
          onQuote={insert}
          playback={view === "Notes" ? stopControl : null}
          onTranslate={translateFromNotes}
          translateLanguage={target}
          onTargetChange={(next) => {
            setNotesTarget(next);
            setShowTranslation(false);
            setTranslateError("");
          }}
          translated={translatedNotes !== null}
          partial={translation?.partial}
          translating={translating}
          translateError={translateError}
        />
        <ExercisePanel
          moduleId={moduleId}
          starter={exercise?.exercise ?? ""}
          tests={exercise?.tests ?? ""}
          disabled={!exercise}
          onShare={code => {
            if (code.length > 8000) {
              setBanner("Code exceeds 8,000 characters. Paste a smaller excerpt in the chat.");
              return;
            }
            setAttachment(code);
            setView("Tutor");
            requestAnimationFrame(() => editor.current?.focus());
          }}
          onResult={(output) => setTestOutput(output)}
        />
        <main className="chat">
          <div className="panel-head">
            <b>Tutor</b>
            {view !== "Notes" && stopControl}
            <label className="pick language">
              <select
                value={language ?? "Default"}
                aria-label="Tutor and voice language"
                disabled={busy || generatingId !== null}
                onChange={(e) => {
                  stop();
                  translationRequest.current++;
                  setTranslating(false);
                  setLocale(e.target.value);
                  setNotesTarget(null);
                  writeStored("lyceum.language", e.target.value);
                  setShowTranslation(false);
                  setTranslateError("");
                  setMessages((prev) => prev.map((m) => ({ ...m, clips: [], voiceError: undefined })));
                }}
              >
                {Object.keys(languages).map((name) => (
                  <option key={name}>{name}</option>
                ))}
                <option value="Default">Default</option>
              </select>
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
                  <img width={72} height={72} src="/lyceum.svg" alt="" />
                  <h2>{!notes ? "Opening your lesson…" : activeTitle || "No modules found"}</h2>
                  {moduleReady && (
                    <>
                      <p>What do you think an empty <code>createApp()</code> returns? Type your prediction or ask by voice.</p>
                      <small className="demo-info">One demo lesson · Daily chat and voice limits<br/>
                        <a href="https://github.com/androdotdev/tutor#quickstart" target="_blank" rel="noopener noreferrer">Run the full app locally</a>
                      </small>
                    </>
                  )}
                </div>
              )}
              {messages.map((message) => (
                <Message
                  key={message.id}
                  message={message}
                  onSpeak={speakMessage}
                  generatingId={generatingId}
                  disabled={busy}
                />
              ))}
            </div>
          </div>
          {attachment && (
            <div className="attachment">
              <details>
                <summary>Preview index.js · {attachment.length} characters</summary>
                <pre>{attachment}</pre>
              </details>
              <button type="button" onClick={() => setAttachment("")}>Remove</button>
              <small>This snapshot goes to Sarvam with your next message only. Check for secrets before sending.</small>
            </div>
          )}
          <Composer
            key={moduleId}
            busy={busy}
            moduleReady={moduleReady}
            moduleId={moduleId}
            onSend={send}
            onError={setBanner}
            language={language}
            text={draft}
            setText={setDraft}
            editor={editor}
            insert={insert}
            onCapture={() => {}}
            stopAudio={stop}
            extraAction={
              testOutput
                ? {
                    label: "Share test output",
                    onClick: () => insert(formatTestMessage(testOutput)),
                  }
                : undefined
            }
          />
        </main>
      </Split>
    </div>
  );
}
