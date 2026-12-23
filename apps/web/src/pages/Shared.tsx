import { useEffect, useState } from "react";
import { useLocation } from "react-router";
import { Viewer } from "@/components/app/Viewer";
import { PlaybookCanvas } from "@/components/playbook/PlaybookCanvas";
import { useAuth } from "@/lib/cloud/auth";
import { cloudEnabled, steamLoginUrl } from "@/lib/cloud/config";
import { importSharedNote, importSharedPlaybook } from "@/lib/cloud/importShared";
import { readNotePayload } from "@/lib/cloud/notesSync";
import { readPlaybookPayload } from "@/lib/cloud/playbookSync";
import { base64ToBytes, type SavedRoundRecord } from "@/lib/cloud/savedRoundsApi";
import { parseShareLocation } from "@/lib/cloud/shareLink";
import type { NoteRecord, PlaybookRecord } from "@/lib/cloud/types";
import { useMessages } from "@/lib/i18n/messages";
import { decompressReplay } from "@/lib/live/codec";
import { loadedDemo } from "@/lib/parse/session";
import { activePage } from "@/lib/playbook/pages";
import { apiFetch } from "@/lib/cloud/client";
import { calibrationFor, loadCalibrations } from "@/lib/radar/maps";
import type { MapCalibration } from "@/lib/replay/replayTypes";
import { useApp } from "@/lib/state/appState";

type Phase = "intro" | "off" | "loading" | "ready" | "denied" | "signin" | "missing";

export function Shared() {
  const messages = useMessages();
  const cloud = messages.cloud;
  const auth = useAuth();
  const location = useLocation();
  const { session } = useApp();
  const installDemo = session.installDemo;
  const target = parseShareLocation(location.search, location.hash);
  const targetKey = target ? `${target.kind}:${target.slug}` : "";
  const [loadedKey, setLoadedKey] = useState(targetKey);
  const [phase, setPhase] = useState<Phase>(
    target ? (cloudEnabled() ? "loading" : "off") : "intro",
  );
  const [note, setNote] = useState<NoteRecord | null>(null);
  const [book, setBook] = useState<PlaybookRecord | null>(null);
  const [cal, setCal] = useState<MapCalibration | undefined>();
  const [notice, setNotice] = useState<string | null>(null);

  if (loadedKey !== targetKey) {
    setLoadedKey(targetKey);
    setNote(null);
    setBook(null);
    setNotice(null);
    setPhase(target ? (cloudEnabled() ? "loading" : "off") : "intro");
  }

  useEffect(() => {
    const current = parseShareLocation(location.search, location.hash);
    if (!current || !cloudEnabled()) return;
    let cancelled = false;
    const path =
      current.kind === "playbook"
        ? `/api/v1/shared/playbooks/${encodeURIComponent(current.slug)}`
        : current.kind === "rounds"
          ? `/api/v1/shared/rounds/${encodeURIComponent(current.slug)}`
          : `/api/v1/shared/notes/${encodeURIComponent(current.slug)}`;
    void apiFetch(path)
      .then(async (response) => {
        if (cancelled) return;
        if (response.status === 401) {
          setPhase("signin");
          return;
        }
        if (response.status === 403) {
          setPhase("denied");
          return;
        }
        if (!response.ok) {
          setPhase("missing");
          return;
        }
        if (current.kind === "rounds") {
          const body = (await response.json()) as SavedRoundRecord;
          const replay = await decompressReplay(base64ToBytes(body.payload_gzip));
          if (cancelled) return;
          installDemo(loadedDemo(replay, "saved-rounds.dem", new File([], "saved-rounds.dem")));
          setNote(null);
          setBook(null);
          setPhase("ready");
          return;
        }
        const body = (await response.json()) as NoteRecord | PlaybookRecord;
        if (cancelled) return;
        if (current.kind === "notes") {
          setNote(body as NoteRecord);
          setBook(null);
        } else {
          setBook(body as PlaybookRecord);
          setNote(null);
        }
        setPhase("ready");
      })
      .catch(() => {
        if (!cancelled) setPhase("missing");
      });
    return () => {
      cancelled = true;
    };
  }, [location.search, location.hash, auth.user?.steam_id, installDemo]);

  const parsedBook = book ? readPlaybookPayload(book.payload) : null;
  const page = parsedBook ? activePage(parsedBook.playbook) : null;
  const mapName = parsedBook?.playbook.mapName ?? "";

  useEffect(() => {
    if (!mapName) return;
    let cancelled = false;
    void loadCalibrations().then((maps) => {
      if (!cancelled) setCal(calibrationFor(maps, mapName));
    });
    return () => {
      cancelled = true;
    };
  }, [mapName]);

  const parsedNote = note ? readNotePayload(note.payload) : null;

  if (phase === "ready" && target?.kind === "rounds" && session.replay) {
    return <Viewer />;
  }

  return (
    <main className="shared">
      <h2>{cloud.sharedTitle}</h2>
      {phase === "intro" ? <p>{cloud.sharedIntro}</p> : null}
      {phase === "off" ? <p>{cloud.cloudOff}</p> : null}
      {phase === "loading" ? <p>{cloud.loading}</p> : null}
      {phase === "missing" ? (
        <p className="error" role="alert">
          {cloud.shareMissing}
        </p>
      ) : null}
      {phase === "denied" ? (
        <p className="error" role="alert">
          {cloud.shareDenied}
        </p>
      ) : null}
      {phase === "signin" ? (
        <p>
          {cloud.signInToOpen}{" "}
          <a className="ghost account-link" href={steamLoginUrl()}>
            {cloud.signInSteam}
          </a>
        </p>
      ) : null}
      {phase === "ready" && book && parsedBook && page ? (
        <article>
          <p className="muted">{cloud.readOnly}</p>
          <h3>{book.title}</h3>
          <p>
            {parsedBook.playbook.mapName} · {cloud.guestHint}
          </p>
          <h4>{cloud.strats}</h4>
          <ul className="shared-strats">
            {parsedBook.playbook.pages.map((strat) => (
              <li key={strat.id}>
                <strong>{strat.title}</strong>
                {strat.body ? <p>{strat.body}</p> : null}
                {[...strat.images, ...strat.lowerImages].map((image) => (
                  <p key={image.id}>
                    {image.title || image.name}
                    {image.description ? ` — ${image.description}` : ""}
                  </p>
                ))}
              </li>
            ))}
          </ul>
          <PlaybookCanvas
            cal={cal}
            floorMode={page.floor}
            note={page.note}
            tool="pan"
            videos={page.videos}
            pageImages={page.images}
          />
          <button
            type="button"
            className="ghost"
            onClick={() => {
              void importSharedPlaybook(book.payload).then((saved) => {
                setNotice(saved ? cloud.imported : cloud.syncFailed);
              });
            }}
          >
            {cloud.importCopy}
          </button>
          {notice ? <p role="status">{notice}</p> : null}
        </article>
      ) : null}
      {phase === "ready" && note ? (
        <article>
          <p className="muted">{cloud.readOnly}</p>
          <h3>{cloud.sharedNotes}</h3>
          <p>
            {parsedNote?.fileName ?? note.demo_hash} · {parsedNote?.mapName ?? ""} ·{" "}
            {cloud.guestHint}
          </p>
          <h4>{cloud.rounds}</h4>
          <ul>
            {(parsedNote?.notes ?? []).map((round) => (
              <li key={round.round}>
                {cloud.rounds} {round.round}: {round.note.drawings.length} ·{" "}
                {round.note.bookmarks.length}
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="ghost"
            onClick={() => {
              void importSharedNote(note.payload).then((saved) => {
                setNotice(saved ? cloud.imported : cloud.syncFailed);
              });
            }}
          >
            {cloud.importCopy}
          </button>
          {notice ? <p role="status">{notice}</p> : null}
        </article>
      ) : null}
    </main>
  );
}
