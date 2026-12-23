import { useEffect, useState } from "react";
import { useAuth } from "@/lib/cloud/auth";
import { cloudEnabled } from "@/lib/cloud/config";
import { compressReplay, decompressReplay } from "@/lib/live/codec";
import {
  base64ToBytes,
  bytesToBase64,
  createSavedRound,
  deleteSavedRound,
  fetchSavedRound,
  listSavedRounds,
  type SavedRoundSummary,
} from "@/lib/cloud/savedRoundsApi";
import { sliceReplayRounds } from "@/lib/cloud/sliceRounds";
import { sharedUrl } from "@/lib/cloud/shareLink";
import { listTeams } from "@/lib/cloud/teamsApi";
import type { TeamSummary, Visibility } from "@/lib/cloud/types";
import { useMessages } from "@/lib/i18n/messages";
import { loadedDemo } from "@/lib/parse/session";
import { currentRound } from "@/lib/replay/sample";
import { useApp } from "@/lib/state/appState";

export function SaveRoundsBar() {
  const enabled = cloudEnabled();
  const auth = useAuth();
  const messages = useMessages();
  const copy = messages.cloud;
  const { session, playback } = useApp();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [visibility, setVisibility] = useState<Visibility>("private");
  const [teamId, setTeamId] = useState("");
  const [teams, setTeams] = useState<TeamSummary[]>([]);
  const [selected, setSelected] = useState<number[]>([]);
  const [saved, setSaved] = useState<SavedRoundSummary[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [share, setShare] = useState<string | null>(null);

  const replay = session.replay;
  const current =
    replay == null
      ? 0
      : (playback.activeRound?.number ??
        currentRound(replay, playback.tick)?.number ??
        replay.rounds[0]?.number ??
        0);

  useEffect(() => {
    if (!enabled || !auth.user) return;
    let cancelled = false;
    void Promise.all([listSavedRounds(), listTeams()])
      .then(([rows, teamRows]) => {
        if (cancelled) return;
        setSaved(rows);
        setTeams(teamRows);
      })
      .catch(() => {
        if (!cancelled) {
          setSaved([]);
          setTeams([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [auth.user, enabled]);

  if (!enabled || !replay || !auth.user) return null;

  const rounds = replay.rounds.filter((round) => !round.is_knife);

  async function refresh() {
    setSaved(await listSavedRounds());
  }

  async function save() {
    if (!replay) return;
    const numbers = selected.length > 0 ? selected : [current];
    setBusy(true);
    setError(null);
    try {
      const sliced = sliceReplayRounds(replay, numbers);
      const packed = await compressReplay(sliced);
      const created = await createSavedRound({
        title: title.trim() || `${replay.header.map_name} ${numbers.join(",")}`,
        mapName: replay.header.map_name,
        roundNumbers: numbers,
        visibility,
        teamId: visibility === "team" ? teamId : null,
        payloadGzip: bytesToBase64(packed),
      });
      setShare(
        created.share_slug ? sharedUrl("rounds", created.share_slug, window.location.origin) : null,
      );
      setOpen(false);
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : copy.syncFailed);
    } finally {
      setBusy(false);
    }
  }

  async function load(id: string) {
    setBusy(true);
    setError(null);
    try {
      const row = await fetchSavedRound(id);
      const restored = await decompressReplay(base64ToBytes(row.payload_gzip));
      session.installDemo(
        loadedDemo(restored, "saved-rounds.dem", new File([], "saved-rounds.dem")),
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : copy.syncFailed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="saved-rounds-bar" data-testid="saved-rounds-bar">
      <button type="button" className="ghost" onClick={() => setOpen((value) => !value)}>
        {copy.saveRounds}
      </button>
      {open ? (
        <div className="saved-rounds-panel">
          <label className="cloud-field">
            {copy.savedRoundTitle}
            <input
              aria-label={copy.savedRoundTitle}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <fieldset className="saved-rounds-picks">
            <legend>{copy.savedRoundPick}</legend>
            {rounds.map((round) => (
              <label key={round.number}>
                <input
                  type="checkbox"
                  checked={selected.includes(round.number)}
                  onChange={(event) => {
                    setSelected((prev) =>
                      event.target.checked
                        ? [...prev, round.number]
                        : prev.filter((item) => item !== round.number),
                    );
                  }}
                />
                {copy.rounds} {round.number}
              </label>
            ))}
          </fieldset>
          <label className="cloud-field">
            {copy.visibility}
            <select
              aria-label={copy.visibility}
              value={visibility}
              onChange={(event) => setVisibility(event.target.value as Visibility)}
            >
              <option value="private">{copy.private}</option>
              <option value="team">{copy.team}</option>
              <option value="link">{copy.link}</option>
            </select>
          </label>
          {visibility === "team" ? (
            <label className="cloud-field">
              {copy.team}
              <select
                aria-label={copy.team}
                value={teamId}
                onChange={(event) => setTeamId(event.target.value)}
              >
                <option value="">{copy.createTeamFirst}</option>
                {teams.map((team) => (
                  <option key={team.id} value={team.id}>
                    {team.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <button
            type="button"
            className="ghost"
            disabled={busy || (visibility === "team" && !teamId)}
            onClick={() => void save()}
          >
            {copy.saveRoundsConfirm}
          </button>
        </div>
      ) : null}
      {saved.length > 0 ? (
        <ul className="saved-rounds-list">
          {saved.map((row) => (
            <li key={row.id}>
              <button type="button" className="ghost" onClick={() => void load(row.id)}>
                {row.title}
              </button>
              {row.owner_id === auth.user?.steam_id ? (
                <button
                  type="button"
                  className="ghost"
                  onClick={() => {
                    void deleteSavedRound(row.id).then(refresh);
                  }}
                >
                  {copy.savedRoundDelete}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {share ? (
        <p className="notice" role="status">
          {copy.shareLink}: {share}
        </p>
      ) : null}
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
