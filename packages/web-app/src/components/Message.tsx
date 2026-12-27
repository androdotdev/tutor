import { Play, Copy, Check } from "lucide-react";
import { useState } from "react";
import mascot from "../../../../assets/lyceum.svg";
import Markdown from "./Markdown";

export interface ChatMessage {
  id: number;
  role: "user" | "assistant";
  text: string;
  clips?: string[];
  pending?: boolean;
  voiceError?: string;
  error?: string;
}

interface MessageProps {
  disabled: boolean;
  message: ChatMessage;
  onSpeak: (message: ChatMessage) => void;
  generatingId: number | null;
}

export default function Message({ message, onSpeak, generatingId, disabled }: MessageProps) {
  const isAssistant = message.role === "assistant";
  const showThinking = message.pending && !message.text && !message.error;
  const hasClips = Boolean(message.clips?.length);
  const generating = generatingId === message.id;
  const showVoice = isAssistant && Boolean(message.text) && (!message.pending || hasClips);
  const [copied, setCopied] = useState(false);
  const voiceLabel = generating ? "Generating…" : hasClips ? "Replay" : "Speak reply";

  return (
    <article className={`msg ${isAssistant ? "msg-assistant" : "msg-user"}`}>
      <div className="msg-role">
        {isAssistant && <img src={mascot} width={32} height={32} alt="" />}
        {isAssistant ? "Lyceum" : "You"}
      </div>
      {showThinking ? (
        <div className="thinking" aria-label="tutor is thinking">
          <span>thinking</span>
          <span className="dots" aria-hidden="true">
            <i>.</i>
            <i>.</i>
            <i>.</i>
          </span>
        </div>
      ) : message.text ? (
        <Markdown source={message.text} className="msg-body" />
      ) : !message.error ? (
        <div className="msg-body dim">(no reply)</div>
      ) : null}

      {message.pending && message.text && !message.error ? (
        <span className="stream-caret" aria-hidden="true" />
      ) : null}

      {message.error ? <div className="msg-error">error: {message.error}</div> : null}
      {message.voiceError ? <div className="msg-note">voice error: {message.voiceError}</div> : null}

      {showVoice ? (
        <div className="msg-actions">
          <button
            type="button"
            className="ghost"
            onClick={() => onSpeak(message)}
            disabled={disabled || message.pending || generatingId !== null}
            title={hasClips ? "Replay the saved voice clip" : "Speak this reply with Sarvam TTS"}
          >
            <Play />
            {voiceLabel}
          </button>
          <button
            aria-label="Copy reply"
            title="Copy reply"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(message.text);
                setCopied(true);
                setTimeout(() => setCopied(false), 1800);
              } catch {
                setCopied(false);
              }
            }}
          >
            {copied ? <Check /> : <Copy />}
          </button>
        </div>
      ) : null}
    </article>
  );
}
