import { useMemo, useState } from "react";
import { aggregateReplayGroupHits, listedGroups } from "@/lib/match/groupHits";
import type { MapPlaces } from "@/lib/match/sites";
import { useMessages } from "@/lib/i18n/messages";
import type { RoundKind } from "@/lib/parse/roundTags";
import type { Replay, Side } from "@/lib/replay/replayTypes";
import { GroupHits } from "./GroupHits";

const BUY_KINDS: { id: RoundKind | "all"; key: "all" | RoundKind }[] = [
  { id: "all", key: "all" },
  { id: "pistol", key: "pistol" },
  { id: "eco", key: "eco" },
  { id: "force", key: "force" },
  { id: "full", key: "full" },
];

/** Single-demo layout-group time shares for one side, buy, and optional player. */
export function MatchGroupHits({
  replay,
  places,
  selected,
}: {
  replay: Replay;
  places: MapPlaces | null;
  selected: number | null;
}) {
  const copy = useMessages().groupHits;
  const groups = listedGroups(places);
  const [side, setSide] = useState<Side>("CT");
  const [kind, setKind] = useState<RoundKind | "all">("all");

  const hits = useMemo(
    () =>
      aggregateReplayGroupHits(replay, places, {
        side,
        kind,
        player: selected,
      }),
    [replay, places, side, kind, selected],
  );

  if (groups.length === 0) return null;

  const hint = selected != null ? copy.hintPlayer : copy.hintSide;
  const who = selected != null ? replay.players[selected]?.name : null;

  return (
    <section className="series-bucket match-group-hits">
      {who && (
        <h3 className="series-bucket-head">
          {who} · {side}
        </h3>
      )}
      <div className="filters" role="toolbar" aria-label={copy.side}>
        {(["T", "CT"] as const).map((value) => (
          <button
            key={value}
            type="button"
            className={`filter${side === value ? " on" : ""}`}
            onClick={() => setSide(value)}
          >
            {value}
          </button>
        ))}
        <span className="filter-gap" />
        {BUY_KINDS.map((buy) => (
          <button
            key={buy.id}
            type="button"
            className={`filter${kind === buy.id ? " on" : ""}`}
            onClick={() => setKind(buy.id)}
          >
            {copy[buy.key]}
          </button>
        ))}
      </div>
      <GroupHits hits={hits} hint={hint} />
      {hits.entries.length === 0 && <p className="muted tab-hint">{copy.empty}</p>}
    </section>
  );
}
