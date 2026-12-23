import { useState } from "react";
import { useSearchParams } from "react-router";
import { useMessages } from "@/lib/i18n/messages";
import { useAuth } from "@/lib/cloud/auth";
import { devAuthEnabled, steamLoginUrl } from "@/lib/cloud/config";
import { TeamsModal } from "./TeamsModal";

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "";
  const second = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return `${first}${second}`.toUpperCase() || "?";
}

function AccountAvatar({ name, url }: { name: string; url: string | null }) {
  const [failed, setFailed] = useState(false);
  if (!url || failed) {
    return (
      <span className="account-avatar account-avatar-fallback" aria-hidden="true">
        {initials(name)}
      </span>
    );
  }
  return (
    <img
      className="account-avatar"
      src={url}
      alt=""
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  );
}

export function AccountMenu() {
  const auth = useAuth();
  const messages = useMessages();
  const cloud = messages.cloud;
  const [params] = useSearchParams();
  const invite = params.get("invite") ?? "";
  const [menuOpen, setMenuOpen] = useState(false);
  const [devOpen, setDevOpen] = useState(false);
  const [teamsOpen, setTeamsOpen] = useState(false);
  const [openedInvite, setOpenedInvite] = useState("");
  const [steamId, setSteamId] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [editName, setEditName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (invite && auth.user && openedInvite !== invite) {
    setOpenedInvite(invite);
    setTeamsOpen(true);
  }

  if (!auth.enabled || !auth.ready) return null;

  if (!auth.user) {
    return (
      <div className="account">
        {devAuthEnabled() ? (
          <>
            <button type="button" className="ghost" onClick={() => setDevOpen((open) => !open)}>
              {cloud.devSignIn}
            </button>
            {devOpen ? (
              <form
                className="account-pop"
                onSubmit={(event) => {
                  event.preventDefault();
                  setError(null);
                  void auth.devLogin(steamId.trim(), displayName.trim()).catch((err: unknown) => {
                    setError(err instanceof Error ? err.message : cloud.syncFailed);
                  });
                }}
              >
                <label className="cloud-field">
                  <span>{cloud.steamId}</span>
                  <input
                    aria-label={cloud.steamId}
                    value={steamId}
                    autoComplete="off"
                    onChange={(event) => setSteamId(event.target.value)}
                  />
                </label>
                <label className="cloud-field">
                  <span>{cloud.displayName}</span>
                  <input
                    aria-label={cloud.displayName}
                    value={displayName}
                    autoComplete="off"
                    onChange={(event) => setDisplayName(event.target.value)}
                  />
                </label>
                <button type="submit" className="ghost">
                  {cloud.signIn}
                </button>
                {error ? (
                  <p className="error" role="alert">
                    {error}
                  </p>
                ) : null}
              </form>
            ) : null}
          </>
        ) : (
          <a className="ghost account-link" href={steamLoginUrl()}>
            {cloud.signInSteam}
          </a>
        )}
      </div>
    );
  }

  const user = auth.user;

  return (
    <div className="account">
      <button
        type="button"
        className="ghost account-toggle"
        aria-label={cloud.account}
        aria-expanded={menuOpen}
        onClick={() => {
          setMenuOpen((open) => !open);
          setEditName(user.display_name);
          setError(null);
        }}
      >
        <AccountAvatar name={user.display_name} url={user.avatar_url} />
        <span className="account-name">{user.display_name}</span>
      </button>
      {menuOpen ? (
        <div className="account-pop" role="menu">
          <div className="account-identity">
            <AccountAvatar name={user.display_name} url={user.avatar_url} />
            <span>{user.display_name}</span>
          </div>
          <form
            className="account-name-form"
            onSubmit={(event) => {
              event.preventDefault();
              setSaving(true);
              setError(null);
              void auth
                .updateDisplayName(editName.trim())
                .catch((err: unknown) => {
                  setError(err instanceof Error ? err.message : cloud.syncFailed);
                })
                .finally(() => setSaving(false));
            }}
          >
            <label className="cloud-field">
              <span>{cloud.displayName}</span>
              <input
                aria-label={cloud.displayName}
                value={editName}
                autoComplete="off"
                onChange={(event) => setEditName(event.target.value)}
              />
            </label>
            <button type="submit" className="ghost" disabled={saving || editName.trim() === ""}>
              {saving ? cloud.savingName : cloud.saveName}
            </button>
          </form>
          {error ? (
            <p className="error" role="alert">
              {error}
            </p>
          ) : null}
          <button
            type="button"
            className="ghost"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              setTeamsOpen(true);
            }}
          >
            {cloud.teams}
          </button>
          <button
            type="button"
            className="ghost"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              void auth.logout();
            }}
          >
            {cloud.signOut}
          </button>
        </div>
      ) : null}
      {teamsOpen ? <TeamsModal initialInvite={invite} onClose={() => setTeamsOpen(false)} /> : null}
    </div>
  );
}
