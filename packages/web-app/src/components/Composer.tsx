import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { transcribeClip } from "../api";

interface ComposerProps {
  busy: boolean;
  moduleReady: boolean;
  onSend: (text: string) => void;
  onError: (message: string) => void;
}

export default function Composer({ busy, moduleReady, onSend, onError }: ComposerProps) {
  const [text, setText] = useState("");
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const rec = recorderRef.current;
      if (rec && rec.state === "recording") {
        rec.onstop = null;
        rec.stop();
      }
    };
  }, []);

  function resize() {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }

  function submit(e?: FormEvent) {
    e?.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || busy || !moduleReady) return;
    setText("");
    onSend(trimmed);
    requestAnimationFrame(resize);
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  }

  async function toggleMic() {
    const active = recorderRef.current;
    if (active && active.state === "recording") {
      active.stop();
      return;
    }
    if (recording || transcribing) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const parts: Blob[] = [];
      const rec = new MediaRecorder(stream);
      recorderRef.current = rec;
      rec.ondataavailable = (e) => {
        if (e.data.size) parts.push(e.data);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (recorderRef.current === rec) recorderRef.current = null;
        if (!mountedRef.current) return;
        setRecording(false);
        const blob = new Blob(parts, { type: rec.mimeType || "audio/webm" });
        if (!blob.size) return;
        setTranscribing(true);
        try {
          const transcript = await transcribeClip(blob);
          if (!mountedRef.current) return;
          const clean = transcript.trim();
          if (clean) {
            setText((prev) => (prev.trim() ? `${prev.trim()} ${clean}` : clean));
            requestAnimationFrame(() => {
              resize();
              textareaRef.current?.focus();
            });
          }
        } catch (err) {
          if (mountedRef.current) onError(`transcription failed: ${(err as Error).message}`);
        } finally {
          if (mountedRef.current) setTranscribing(false);
        }
      };
      rec.start();
      setRecording(true);
      window.setTimeout(() => {
        if (rec.state === "recording") rec.stop();
      }, 29_000);
    } catch (err) {
      onError(`microphone unavailable: ${(err as Error).message}`);
    }
  }

  const micLabel = recording ? "■ stop" : transcribing ? "…" : "mic";

  return (
    <form className="composer" onSubmit={submit}>
      <textarea
        ref={textareaRef}
        className="composer-input"
        value={text}
        rows={1}
        placeholder="what did you try?"
        autoComplete="off"
        aria-label="Message the tutor"
        onChange={(e) => {
          setText(e.target.value);
          resize();
        }}
        onKeyDown={onKeyDown}
      />
      <button
        type="button"
        className={recording ? "composer-btn recording" : "composer-btn"}
        onClick={toggleMic}
        disabled={busy || transcribing || !moduleReady}
        title="Record a question (Sarvam STT)"
      >
        {micLabel}
      </button>
      <button
        type="submit"
        className="composer-btn primary"
        disabled={busy || !text.trim() || !moduleReady}
      >
        {busy ? "…" : "send"}
      </button>
    </form>
  );
}
