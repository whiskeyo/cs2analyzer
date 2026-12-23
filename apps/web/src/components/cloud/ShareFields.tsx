import { useState } from "react";
import { useMessages } from "@/lib/i18n/messages";
import type { TeamSummary, Visibility } from "@/lib/cloud/types";

async function copyText(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    return false;
  }
}

export function ShareFields({
  visibility,
  onVisibility,
  teamId,
  onTeamId,
  teams,
  shareUrl,
}: {
  visibility: Visibility;
  onVisibility: (next: Visibility) => void;
  teamId: string;
  onTeamId: (next: string) => void;
  teams: TeamSummary[];
  shareUrl: string | null;
}) {
  const messages = useMessages();
  const cloud = messages.cloud;
  const [copied, setCopied] = useState(false);

  return (
    <div className="cloud-fields">
      <label className="cloud-field">
        <span>{cloud.visibility}</span>
        <select
          aria-label={cloud.visibility}
          value={visibility}
          onChange={(event) => onVisibility(event.target.value as Visibility)}
        >
          <option value="private">{cloud.private}</option>
          <option value="team">{cloud.team}</option>
          <option value="link">{cloud.link}</option>
        </select>
      </label>
      {visibility === "team" ? (
        <label className="cloud-field">
          <span>{cloud.team}</span>
          <select
            aria-label={cloud.team}
            value={teamId}
            onChange={(event) => onTeamId(event.target.value)}
          >
            <option value="">{cloud.createTeamFirst}</option>
            {teams.map((team) => (
              <option key={team.id} value={team.id}>
                {team.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {shareUrl ? (
        <label className="cloud-field">
          <span>{cloud.shareLink}</span>
          <span className="cloud-share-row">
            <input aria-label={cloud.shareLink} readOnly value={shareUrl} />
            <button
              type="button"
              className="ghost"
              onClick={() => {
                void copyText(shareUrl).then((ok) => setCopied(ok));
              }}
            >
              {copied ? cloud.copied : cloud.copyShareLink}
            </button>
          </span>
        </label>
      ) : null}
    </div>
  );
}
