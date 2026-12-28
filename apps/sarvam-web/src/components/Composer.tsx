import { useEffect, useRef, useState, type RefObject, type Dispatch, type SetStateAction } from "react";
import { ArrowUp, Brain, FlaskConical, Lightbulb, Mic, Square } from "lucide-react";
import { transcribeClip, type TranscriptionMeta } from "../lib/api";
import type { Language } from "../lib/languages";

interface Props {
  busy: boolean;
  moduleReady: boolean;
  moduleId?: string;
  onSend: (text: string) => void;
  onError: (message: string) => void;
  language?: Language;
  text: string;
  setText: Dispatch<SetStateAction<string>>;
  editor: RefObject<HTMLTextAreaElement | null>;
  insert: (text: string) => void;
  onCapture?: (active: boolean) => void;
  stopAudio: () => void;
  extraAction?: { label: string; onClick: () => void };
}

function cleanup(rec: MediaRecorder) {
  rec.stream.getTracks().forEach((t) => t.stop());
}
export default function Composer({
  busy,
  moduleReady,
  moduleId,
  onSend,
  onError,
  language,
  text,
  setText,
  editor,
  insert,
  onCapture,
  stopAudio,
  extraAction,
}: Props) {
  const [status, setStatus] = useState<"idle" | "requesting" | "recording" | "transcribing">("idle");
  const [seconds, setSeconds] = useState(0);
  const [sttMeta, setSttMeta] = useState<TranscriptionMeta | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const mounted = useRef(true);
  const active = status !== "idle";
  const recording = status === "recording";
  const canSend = moduleReady && !busy && !active && !!text.trim();
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      const rec = recorder.current;
      if (rec) {
        rec.onstop = null;
        if (rec.state === "recording") rec.stop();
        cleanup(rec);
      }
    };
  }, []);
  useEffect(() => {
    if (!recording) return;
    const start = Date.now();
    const tick = setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 500);
    const limit = setTimeout(() => {
      if (recorder.current?.state === "recording") recorder.current.stop();
    }, 29000);
    return () => {
      clearInterval(tick);
      clearTimeout(limit);
    };
  }, [recording]);
  useEffect(() => {
    const el = editor.current;
    if (el) {
      el.style.height = "auto";
      el.style.height = Math.min(el.scrollHeight, 146) + "px";
    }
  }, [text, editor]);
  function reset() {
    recorder.current = null;
    setStatus("idle");
    onCapture?.(false);
  }
  async function mic() {
    if (recording) {
      if (recorder.current?.state === "recording") recorder.current.stop();
      return;
    }
    if (active || busy || !moduleReady) return;
    onError("");
    setSttMeta(null);
    stopAudio();
    onCapture?.(true);
    setStatus("requesting");
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mounted.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const rec = new MediaRecorder(stream);
      recorder.current = rec;
      const parts: Blob[] = [];
      rec.ondataavailable = (e) => {
        if (e.data.size) parts.push(e.data);
      };
      rec.onerror = () => {
        rec.onstop = null;
        cleanup(rec);
        onError("Recording failed. Check your microphone and try again.");
        reset();
      };
      rec.onstop = async () => {
        cleanup(rec);
        if (!mounted.current) return;
        setStatus("transcribing");
        try {
          const blob = new Blob(parts, { type: rec.mimeType || "audio/webm" });
          const meta = blob.size ? await transcribeClip(blob, language, moduleId) : null;
          const result = meta?.transcript.trim() ?? "";
          if (!mounted.current) return;
          if (!result) {
            onError("No speech detected. Try again.");
            return;
          }
          setSttMeta(meta);
          setText((prev) => (prev.trim() ? prev.trim() + " " + result : result));
          editor.current?.focus();
        } catch (err) {
          if (mounted.current) onError("Transcription failed: " + (err as Error).message);
        } finally {
          if (mounted.current) reset();
        }
      };
      setSeconds(0);
      rec.start();
      setStatus("recording");
    } catch (err) {
      stream?.getTracks().forEach((t) => t.stop());
      if (mounted.current) {
        reset();
        onError("Microphone unavailable: " + (err as Error).message);
      }
    }
  }
  return (
    <footer>
      <form
        className={recording ? "composer recording" : "composer"}
        onSubmit={(e) => {
          e.preventDefault();
          if (canSend) {
            setSttMeta(null);
            setText("");
            onSend(text.trim());
          }
        }}
      >
        <div className="suggestions">
          <button type="button" disabled={active} onClick={() => insert("Can I have one hint?")}>
            <Lightbulb />
            Give me a hint
          </button>
          <button type="button" disabled={active} onClick={() => insert("My prediction is ")}>
            <Brain />
            Let me predict
          </button>
          {extraAction && (
            <button type="button" disabled={active} onClick={extraAction.onClick}>
              <FlaskConical />
              {extraAction.label}
            </button>
          )}
        </div>
        <textarea
          ref={editor}
          value={text}
          rows={1}
          placeholder="Explain what you tried…"
          aria-label="Message the tutor"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (canSend) e.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <div className="controls">
          <button
            type="button"
            className="mic"
            disabled={!recording && (busy || active || !moduleReady)}
            onClick={mic}
          >
            {recording ? (
              <>
                <Square />
                Stop
              </>
            ) : (
              <>
                <Mic />
                {status === "requesting"
                  ? "Allow microphone…"
                  : status === "transcribing"
                    ? "Transcribing…"
                    : "Ask by voice"}
              </>
            )}
          </button>
          {recording ? (
            <span role="timer">Recording · 0:{String(seconds).padStart(2, "0")} / 0:29</span>
          ) : (
            <>
              {sttMeta && (sttMeta.languageCode || sttMeta.keytermsCount) && (
                <span className="stt-meta" aria-live="polite">
                  {[
                    "Saaras",
                    sttMeta.languageCode
                      ? sttMeta.languageProbability !== undefined
                        ? `${sttMeta.languageCode} (${Math.round(sttMeta.languageProbability * 100)}%)`
                        : sttMeta.languageCode
                      : null,
                    sttMeta.keytermsCount ? `${sttMeta.keytermsCount} keyterms` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              )}
              <button className="send" disabled={!canSend} aria-label="Send message">
                <ArrowUp />
              </button>
            </>
          )}
        </div>
      </form>
    </footer>
  );
}
