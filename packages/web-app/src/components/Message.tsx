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
  message: ChatMessage;
  onReplay: (clips: string[]) => void;
}

export default function Message({ message, onReplay }: MessageProps) {
  const isAssistant = message.role === "assistant";
  const showThinking = message.pending && !message.text && !message.error;

  return (
    <article className={`msg ${isAssistant ? "msg-assistant" : "msg-user"}`}>
      <div className="msg-role">{isAssistant ? "tutor" : "you"}</div>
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

      {isAssistant && message.clips && message.clips.length > 0 ? (
        <div className="msg-actions">
          <button type="button" className="ghost" onClick={() => onReplay(message.clips ?? [])}>
            ▶ replay voice
          </button>
        </div>
      ) : null}
    </article>
  );
}
