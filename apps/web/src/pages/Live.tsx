import { useEffect } from "react";
import { useLocation } from "react-router";
import { Viewer } from "@/components/app/Viewer";
import { cloudEnabled, steamLoginUrl } from "@/lib/cloud/config";
import { useAuth } from "@/lib/cloud/auth";
import { useMessages } from "@/lib/i18n/messages";
import { parseLiveLocation } from "@/lib/live/link";
import { useLiveRoom } from "@/lib/live/LiveRoomProvider";
import { useApp } from "@/lib/state/appState";

export function Live() {
  const messages = useMessages();
  const copy = messages.cloud;
  const auth = useAuth();
  const live = useLiveRoom();
  const { session } = useApp();
  const location = useLocation();
  const roomId = parseLiveLocation(location.search, location.hash);

  useEffect(() => {
    if (!roomId) return;
    void live.joinRoom(roomId);
    // Re-join when the signed-in user changes so a team room can open after Steam login.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, auth.user?.steam_id]);

  if (live.joinPhase === "ready" && session.replay) {
    return <Viewer />;
  }

  return (
    <main className="shared">
      <h2>{copy.liveTitle}</h2>
      {!roomId ? <p>{copy.liveIntro}</p> : null}
      {roomId && !cloudEnabled() ? <p>{copy.cloudOff}</p> : null}
      {live.joinPhase === "loading" ? <p>{copy.loading}</p> : null}
      {live.joinPhase === "missing" ? (
        <p className="error" role="alert">
          {copy.liveMissing}
        </p>
      ) : null}
      {live.joinPhase === "denied" ? (
        <p className="error" role="alert">
          {copy.liveDenied}
        </p>
      ) : null}
      {live.joinPhase === "signin" ? (
        <p>
          {copy.liveSignIn} <a href={steamLoginUrl()}>{copy.signInSteam}</a>
        </p>
      ) : null}
      {live.joinPhase === "error" ? (
        <p className="error" role="alert">
          {live.joinError ?? copy.liveMissing}
        </p>
      ) : null}
    </main>
  );
}
