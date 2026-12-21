import { useState } from "react";
import { useSearchParams } from "react-router";
import { useMessages } from "@/lib/i18n/messages";
import { useAuth } from "@/lib/cloud/auth";
import { devAuthEnabled, steamLoginUrl } from "@/lib/cloud/config";
import { TeamsModal } from "./TeamsModal";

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
  const [error, setError] = useState<string | null>(null);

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
                <input
                  aria-label={cloud.steamId}
                  value={steamId}
                  autoComplete="off"
                  onChange={(event) => setSteamId(event.target.value)}
                />
                <input
                  aria-label={cloud.displayName}
                  value={displayName}
                  autoComplete="off"
                  onChange={(event) => setDisplayName(event.target.value)}
                />
                <button type="submit">{cloud.signIn}</button>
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

  return (
    <div className="account">
      <button
        type="button"
        className="ghost"
        aria-label={cloud.account}
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen((open) => !open)}
      >
        {auth.user.display_name}
      </button>
      {menuOpen ? (
        <div className="account-pop" role="menu">
          <button
            type="button"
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
