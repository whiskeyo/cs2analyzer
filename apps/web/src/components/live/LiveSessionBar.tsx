import { useEffect, useState } from "react";
import { useAuth } from "@/lib/cloud/auth";
import { listTeams } from "@/lib/cloud/teamsApi";
import type { TeamSummary } from "@/lib/cloud/types";
import { useMessages } from "@/lib/i18n/messages";
import { useLiveRoom } from "@/lib/live/LiveRoomProvider";
import { useApp } from "@/lib/state/appState";
import { currentRound } from "@/lib/replay/sample";
import { LiveChatPanel } from "./LiveChatPanel";
import { ParticipantAvatar } from "./ParticipantAvatar";

export function LiveSessionBar() {
  const live = useLiveRoom();
  const auth = useAuth();
  const messages = useMessages();
  const copy = messages.cloud;
  const { session, playback } = useApp();
  const [visibility, setVisibility] = useState<"link" | "team">("link");
  const [teamId, setTeamId] = useState("");
  const [teams, setTeams] = useState<TeamSummary[]>([]);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!live.enabled || !auth.user) return;
    let cancelled = false;
    void listTeams()
      .then((rows) => {
        if (!cancelled) setTeams(rows);
      })
      .catch(() => {
        if (!cancelled) setTeams([]);
      });
    return () => {
      cancelled = true;
    };
  }, [auth.user, live.enabled]);

  if (!live.enabled || !session.replay) return null;

  const round =
    playback.activeRound?.number ?? currentRound(session.replay, playback.tick)?.number ?? 0;

  if (live.role === "idle") {
    if (!auth.user) return null;
    return (
      <div className="live-bar" data-testid="live-bar">
        <label className="cloud-field">
          {copy.liveVisibility}
          <select
            aria-label={copy.liveVisibility}
            value={visibility === "team" && teamId ? teamId : "link"}
            onChange={(event) => {
              const value = event.target.value;
              if (value === "link") {
                setVisibility("link");
                setTeamId("");
                return;
              }
              setVisibility("team");
              setTeamId(value);
            }}
          >
            <option value="link">{copy.liveAnyone}</option>
            {teams.map((team) => (
              <option key={team.id} value={team.id}>
                {team.name}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="ghost"
          disabled={live.busy || (visibility === "team" && !teamId)}
          onClick={() => void live.startSession(visibility, visibility === "team" ? teamId : null)}
        >
          {live.busy ? copy.liveStarting : copy.liveStart}
        </button>
        {live.joinError ? (
          <p className="error" role="alert">
            {live.joinError}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="live-dock">
      <LiveChatPanel />
      <div className="live-bar" data-testid="live-bar">
        {live.state.closed ? (
          <p className="notice" role="status">
            {copy.liveEnded}
          </p>
        ) : null}
        <span data-testid="live-round">
          {copy.rounds} {round}
        </span>
        <span data-testid="live-tick">{playback.tick}</span>
        {live.role === "host" && live.joinUrl ? (
          <>
            <label className="cloud-field live-join-field">
              {copy.liveJoinLink}
              <input aria-label={copy.liveJoinLink} readOnly value={live.joinUrl} />
            </label>
            <button
              type="button"
              className="ghost"
              onClick={() => {
                void navigator.clipboard.writeText(live.joinUrl).then(() => setCopied(true));
              }}
            >
              {copied ? copy.copied : copy.liveCopyLink}
            </button>
            <button type="button" className="ghost" onClick={() => live.sendPing(0.5, 0.5)}>
              {copy.livePing}
            </button>
            <button type="button" className="ghost" onClick={() => void live.endSession()}>
              {copy.liveEnd}
            </button>
          </>
        ) : null}
        {live.role === "guest" ? (
          <label className="live-follow">
            <input
              type="checkbox"
              checked={live.follow}
              onChange={(event) => live.setFollow(event.target.checked)}
            />
            {copy.liveFollow}
          </label>
        ) : null}
        <button
          type="button"
          className="ghost"
          aria-pressed={live.chatOpen}
          onClick={() => live.setChatOpen(!live.chatOpen)}
        >
          {copy.liveChat}
        </button>
        <div
          className="live-avatars"
          data-testid="live-participants"
          aria-label={copy.liveParticipants}
        >
          {live.state.participants.map((participant) => (
            <ParticipantAvatar
              key={participant.connection_id}
              participant={participant}
              hostLabel={copy.liveHostBadge}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
