import { useLiveRoom } from "@/lib/live/LiveRoomProvider";

export function LivePingOverlay() {
  const live = useLiveRoom();
  if (live.role === "idle" || live.visiblePings.length === 0) return null;
  return (
    <div className="live-pings" aria-hidden="true">
      {live.visiblePings.map((ping, index) => (
        <span
          key={`${ping.at}-${index}`}
          className="live-ping"
          data-testid="live-ping"
          style={{ left: `${ping.x * 100}%`, top: `${ping.y * 100}%` }}
        />
      ))}
    </div>
  );
}
