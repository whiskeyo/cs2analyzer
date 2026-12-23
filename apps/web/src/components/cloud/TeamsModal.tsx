import { useCallback, useEffect, useState } from "react";
import { HomeModal } from "@/components/app/HomeModal";
import { useMessages } from "@/lib/i18n/messages";
import { teamInviteUrl } from "@/lib/cloud/shareLink";
import {
  createTeam,
  deleteTeam,
  joinTeam,
  listTeams,
  removeMember,
  rotateInvite,
  teamDetail,
} from "@/lib/cloud/teamsApi";
import { useAuth } from "@/lib/cloud/auth";
import { CloudApiError } from "@/lib/cloud/client";
import type { TeamSummary } from "@/lib/cloud/types";

async function copyText(value: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(value);
  } catch {
    // The field stays selected so the code can still be copied by hand.
  }
}

export function TeamsModal({
  initialInvite,
  onClose,
}: {
  initialInvite?: string;
  onClose: () => void;
}) {
  const messages = useMessages();
  const cloud = messages.cloud;
  const auth = useAuth();
  const [teams, setTeams] = useState<TeamSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<TeamSummary | null>(null);
  const [name, setName] = useState("");
  const [invite, setInvite] = useState(initialInvite ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    const rows = await listTeams();
    setTeams(rows);
    setSelectedId((current) => current ?? rows[0]?.id ?? null);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void listTeams()
      .then((rows) => {
        if (cancelled) return;
        setTeams(rows);
        setSelectedId((current) => current ?? rows[0]?.id ?? null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : cloud.syncFailed);
      });
    return () => {
      cancelled = true;
    };
  }, [cloud.syncFailed]);

  useEffect(() => {
    if (!selectedId) return;
    let cancelled = false;
    void teamDetail(selectedId)
      .then((row) => {
        if (!cancelled) setDetail(row);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : cloud.syncFailed);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId, cloud.syncFailed]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(
        err instanceof CloudApiError || err instanceof Error ? err.message : cloud.syncFailed,
      );
    } finally {
      setBusy(false);
    }
  }

  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const shown = detail?.id === selectedId ? detail : null;
  const code = shown?.invite_code ?? "";

  return (
    <HomeModal titleId="teams-title" title={cloud.teams} onClose={onClose}>
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : null}
      {teams.length === 0 ? <p>{cloud.noTeams}</p> : null}
      {teams.length > 0 ? (
        <label className="cloud-field">
          <span>{cloud.teams}</span>
          <select
            aria-label={cloud.teams}
            value={selectedId ?? ""}
            onChange={(event) => setSelectedId(event.target.value)}
          >
            {teams.map((team) => (
              <option key={team.id} value={team.id}>
                {team.name} · {team.role === "owner" ? cloud.owner : cloud.member} ·{" "}
                {team.member_count}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {shown ? (
        <section className="cloud-team">
          <label className="cloud-field">
            <span>{cloud.inviteCode}</span>
            <input aria-label={cloud.inviteCode} readOnly value={code} />
          </label>
          <div className="home-modal-actions">
            <button
              type="button"
              className="ghost"
              disabled={!code}
              onClick={() => void copyText(code)}
            >
              {cloud.copyInvite}
            </button>
            <button
              type="button"
              className="ghost"
              disabled={!code}
              onClick={() => void copyText(teamInviteUrl(code, origin))}
            >
              {cloud.copyInviteLink}
            </button>
            {shown.role === "owner" ? (
              <button
                type="button"
                className="ghost"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const next = await rotateInvite(shown.id);
                    setDetail({ ...shown, invite_code: next });
                    await reload();
                  })
                }
              >
                {cloud.rotateInvite}
              </button>
            ) : null}
          </div>
          <h3>{cloud.members}</h3>
          <ul className="cloud-members">
            {(shown.members ?? []).map((member) => {
              const mine = member.steam_id === auth.user?.steam_id;
              const canRemove = shown.role === "owner" || mine;
              return (
                <li key={member.steam_id}>
                  <span>
                    {member.display_name}{" "}
                    <span className="muted">
                      {member.role === "owner" ? cloud.owner : cloud.member}
                    </span>
                  </span>
                  {canRemove ? (
                    <button
                      type="button"
                      className="ghost"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          await removeMember(shown.id, member.steam_id);
                          if (mine) {
                            setSelectedId(null);
                            setDetail(null);
                          }
                          await reload();
                          if (!mine && selectedId) setDetail(await teamDetail(selectedId));
                        })
                      }
                    >
                      {mine ? cloud.leaveTeam : cloud.removeMember}
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {shown.role === "owner" ? (
            <button
              type="button"
              className="danger"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await deleteTeam(shown.id);
                  setDetail(null);
                  setSelectedId(null);
                  await reload();
                })
              }
            >
              {cloud.deleteTeam}
            </button>
          ) : null}
        </section>
      ) : null}
      <form
        className="cloud-create"
        onSubmit={(event) => {
          event.preventDefault();
          void run(async () => {
            const created = await createTeam(name);
            setName("");
            await reload();
            setSelectedId(created.id);
            setDetail(await teamDetail(created.id));
          });
        }}
      >
        <label className="cloud-field">
          <span>{cloud.teamName}</span>
          <input
            aria-label={cloud.teamName}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <button type="submit" className="ghost" disabled={busy || name.trim() === ""}>
          {cloud.createTeam}
        </button>
      </form>
      <form
        className="cloud-create"
        onSubmit={(event) => {
          event.preventDefault();
          void run(async () => {
            const joined = await joinTeam(invite);
            setInvite("");
            await reload();
            setSelectedId(joined.id);
            setDetail(joined.members ? joined : await teamDetail(joined.id));
          });
        }}
      >
        <label className="cloud-field">
          <span>{cloud.joinTeam}</span>
          <input
            aria-label={cloud.joinTeam}
            value={invite}
            onChange={(event) => setInvite(event.target.value)}
          />
        </label>
        <button type="submit" className="ghost" disabled={busy || invite.trim() === ""}>
          {cloud.join}
        </button>
      </form>
    </HomeModal>
  );
}
