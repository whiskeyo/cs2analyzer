import { useState } from "react";
import type { LiveParticipant } from "@/lib/live/protocol";

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "";
  const second = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return `${first}${second}`.toUpperCase() || "?";
}

export function ParticipantAvatar({
  participant,
  hostLabel,
}: {
  participant: LiveParticipant;
  hostLabel: string;
}) {
  const [failed, setFailed] = useState(false);
  const name = participant.displayName;
  const showImage = Boolean(participant.avatarUrl) && !failed;
  return (
    <span className="live-avatar" title={name}>
      {showImage ? (
        <img
          className="live-avatar-image"
          src={participant.avatarUrl ?? ""}
          alt=""
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
        />
      ) : (
        <span className="live-avatar-fallback" aria-hidden="true">
          {initials(name)}
        </span>
      )}
      {participant.isHost ? <span className="live-avatar-host">{hostLabel}</span> : null}
      <span className="live-avatar-tip" role="tooltip">
        {name}
      </span>
    </span>
  );
}
