import { useEffect, useState } from "react";
import { useMessages } from "@/lib/i18n/messages";
import { useAuth } from "@/lib/cloud/auth";
import { CloudApiError } from "@/lib/cloud/client";
import { importSharedPlaybook } from "@/lib/cloud/importShared";
import { listPlaybooks, syncPlaybook } from "@/lib/cloud/playbookSync";
import { sharedUrl } from "@/lib/cloud/shareLink";
import { readPlaybookMeta } from "@/lib/cloud/store";
import { listTeams } from "@/lib/cloud/teamsApi";
import type { PlaybookRecord, TeamSummary, Visibility } from "@/lib/cloud/types";
import type { Playbook } from "@/lib/playbook/types";
import { ShareFields } from "./ShareFields";

export function PlaybookCloudBar({ book }: { book: Playbook | null }) {
  const auth = useAuth();
  const messages = useMessages();
  const cloud = messages.cloud;
  const bookKey = book?.key ?? "";
  const stored = book ? readPlaybookMeta(book.key) : null;
  const [seenKey, setSeenKey] = useState(bookKey);
  const [visibility, setVisibility] = useState<Visibility>(stored?.visibility ?? "private");
  const [teamId, setTeamId] = useState(stored?.teamId ?? "");
  const [teams, setTeams] = useState<TeamSummary[]>([]);
  const [shareSlug, setShareSlug] = useState<string | null>(stored?.shareSlug ?? null);
  const [status, setStatus] = useState<string | null>(stored ? cloud.synced : null);
  const [busy, setBusy] = useState(false);
  const [cloudBooks, setCloudBooks] = useState<PlaybookRecord[]>([]);

  if (seenKey !== bookKey) {
    const next = book ? readPlaybookMeta(book.key) : null;
    setSeenKey(bookKey);
    setVisibility(next?.visibility ?? "private");
    setTeamId(next?.teamId ?? "");
    setShareSlug(next?.shareSlug ?? null);
    setStatus(next ? cloud.synced : null);
  }

  useEffect(() => {
    if (!auth.enabled || !auth.user) return;
    let cancelled = false;
    void Promise.all([listTeams(), listPlaybooks()])
      .then(([nextTeams, nextBooks]) => {
        if (cancelled) return;
        setTeams(nextTeams);
        setCloudBooks(nextBooks);
      })
      .catch(() => {
        if (cancelled) return;
        setTeams([]);
        setCloudBooks([]);
      });
    return () => {
      cancelled = true;
    };
  }, [auth.enabled, auth.user, status]);

  if (!auth.enabled || !auth.user) return null;

  const shareUrl =
    book && shareSlug && visibility !== "private" && typeof window !== "undefined"
      ? sharedUrl("playbook", shareSlug, window.location.origin)
      : null;

  return (
    <section className="cloud-bar" aria-label={cloud.syncPlaybook}>
      {book ? (
        <>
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
                void syncPlaybook(book, visibility, teamId || null)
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
              {busy ? cloud.syncing : cloud.syncPlaybook}
            </button>
            {status ? <span className="cloud-status">{status}</span> : null}
          </div>
        </>
      ) : null}
      <h3>{cloud.cloudPlaybooks}</h3>
      <ul className="cloud-book-list">
        {cloudBooks.map((row) => (
          <li key={row.id}>
            <span>
              {row.title}
              {row.map_name ? ` · ${row.map_name}` : ""} · {row.visibility}
            </span>
            <button
              type="button"
              className="ghost"
              onClick={() => {
                void importSharedPlaybook(row.payload).then((saved) => {
                  setStatus(saved ? cloud.imported : cloud.syncFailed);
                });
              }}
            >
              {cloud.importCopy}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
