import { useState } from "react";
import { useMessages } from "@/lib/i18n/messages";
import { useLiveRoom } from "@/lib/live/LiveRoomProvider";
import { tickRate } from "@/lib/shared/constants";
import { useApp } from "@/lib/state/appState";
import { ParticipantAvatar } from "./ParticipantAvatar";

function formatClock(tick: number, rate: number): string {
  const total = Math.max(0, Math.floor(tick / Math.max(rate, 1)));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

export function LiveChatPanel() {
  const live = useLiveRoom();
  const messages = useMessages();
  const copy = messages.cloud;
  const { session } = useApp();
  const [draft, setDraft] = useState("");
  if (!live.chatOpen || live.role === "idle") return null;
  const rate = session.replay ? tickRate(session.replay) : 64;

  return (
    <aside className="live-chat" data-testid="live-chat" aria-label={copy.liveChat}>
      <header className="live-chat-head">
        <strong>{copy.liveChat}</strong>
        <button type="button" className="ghost" onClick={() => live.setChatOpen(false)}>
          {copy.liveChatClose}
        </button>
      </header>
      <ol className="live-chat-list">
        {live.state.chat.map((message) => (
          <li key={message.id} className="live-chat-item">
            <ParticipantAvatar
              participant={{
                connection_id: message.connection_id,
                steam_id: null,
                displayName: message.displayName,
                avatarUrl: message.avatarUrl,
                isHost: message.isHost,
              }}
              hostLabel={copy.liveHostBadge}
            />
            <div className="live-chat-body">
              <div className="live-chat-meta">
                <span>{message.displayName}</span>
                <time dateTime={new Date(message.sentAt).toISOString()}>
                  {new Date(message.sentAt).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </time>
                {message.round != null && message.tick != null ? (
                  <button
                    type="button"
                    className="live-chat-jump"
                    onClick={() => live.jumpToChat(message.tick ?? 0)}
                  >
                    R{message.round} · {formatClock(message.tick, rate)}
                  </button>
                ) : null}
              </div>
              <p>{message.text}</p>
            </div>
          </li>
        ))}
      </ol>
      <form
        className="live-chat-form"
        onSubmit={(event) => {
          event.preventDefault();
          live.sendChat(draft);
          setDraft("");
        }}
      >
        <input
          aria-label={copy.liveChatPlaceholder}
          placeholder={copy.liveChatPlaceholder}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
        <button type="submit" className="ghost">
          {copy.liveChatSend}
        </button>
      </form>
    </aside>
  );
}
