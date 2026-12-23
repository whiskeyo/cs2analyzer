import { useEffect, useState } from "react";
import { useMessages } from "@/lib/i18n/messages";
import { useAuth } from "@/lib/cloud/auth";
import { CloudApiError } from "@/lib/cloud/client";
import { syncNote } from "@/lib/cloud/notesSync";
import { sharedUrl } from "@/lib/cloud/shareLink";
import { readNoteMeta } from "@/lib/cloud/store";
import { listTeams } from "@/lib/cloud/teamsApi";
import type { TeamSummary, Visibility } from "@/lib/cloud/types";
import { matchKey, type ReviewProject } from "@/lib/notes/projectStore";
import { projectFromDemo, type ReviewOverlay } from "@/lib/notes/reviewPersistence";
import type { LoadedDemo } from "@/lib/parse/session";
import type { RoundNote } from "@/lib/notes/types";
import { ShareFields } from "./ShareFields";

export function NotesCloudBar({
  demo,
  tick,
  notes,
  overlay,
}: {
  demo: LoadedDemo;
  tick: number;
  notes: RoundNote[];
  overlay: ReviewOverlay;
}) {
  const auth = useAuth();
  const messages = useMessages();
  const cloud = messages.cloud;
  const demoHash = matchKey(demo.replay, demo.fileName);
  const stored = readNoteMeta(demoHash);
  const [hash, setHash] = useState(demoHash);
  const [visibility, setVisibility] = useState<Visibility>(stored?.visibility ?? "private");
  const [teamId, setTeamId] = useState(stored?.teamId ?? "");
  const [teams, setTeams] = useState<TeamSummary[]>([]);
  const [shareSlug, setShareSlug] = useState<string | null>(stored?.shareSlug ?? null);
  const [status, setStatus] = useState<string | null>(stored ? cloud.synced : null);
  const [busy, setBusy] = useState(false);

  if (hash !== demoHash) {
    const next = readNoteMeta(demoHash);
    setHash(demoHash);
    setVisibility(next?.visibility ?? "private");
    setTeamId(next?.teamId ?? "");
    setShareSlug(next?.shareSlug ?? null);
    setStatus(next ? cloud.synced : null);
  }

  useEffect(() => {
    if (!auth.enabled || !auth.user) return;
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
  }, [auth.enabled, auth.user]);

  if (!auth.enabled || !auth.user) return null;

  const shareUrl =
    shareSlug && visibility !== "private" && typeof window !== "undefined"
      ? sharedUrl("notes", shareSlug, window.location.origin)
      : null;

  function buildProject(): ReviewProject {
    return projectFromDemo(demo, tick, notes, overlay, null);
  }

  return (
    <section className="cloud-bar" aria-label={cloud.syncNotes}>
      <ShareFields
        visibility={visibility}
        onVisibility={setVisibility}
        teamId={teamId}
        onTeamId={setTeamId}
        teams={teams}
        shareUrl={shareUrl}
      />
      <div className="cloud-bar-actions">
        <button
          type="button"
          className="ghost"
          disabled={busy || (visibility === "team" && teamId === "")}
          onClick={() => {
            setBusy(true);
            setStatus(cloud.syncing);
            void syncNote(buildProject(), visibility, teamId || null)
              .then((record) => {
                setShareSlug(record.share_slug);
                setStatus(cloud.synced);
              })
              .catch((err: unknown) => {
                setStatus(err instanceof CloudApiError ? err.message : cloud.syncFailed);
              })
              .finally(() => setBusy(false));
          }}
        >
          {busy ? cloud.syncing : cloud.syncNotes}
        </button>
        {status ? <span className="cloud-status">{status}</span> : null}
      </div>
    </section>
  );
}
