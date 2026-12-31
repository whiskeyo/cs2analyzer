import { useMemo, useState } from "react";
import { aggregateReplayGroupHits, listedGroups } from "@/lib/match/groupHits";
import type { MapPlaces } from "@/lib/match/sites";
import { useMessages } from "@/lib/i18n/messages";
import { uncoveredTrailHeads } from "@/lib/parse/pathBranchCoverage";
import type { SeriesOverlay } from "@/lib/parse/seriesOverlay";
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

function fillCopy(template: string, values: Record<string, string>): string {
  return Object.entries(values).reduce(
    (text, [key, value]) => text.replace(`{${key}}`, value),
    template,
  );
}

/** Single-demo layout-group time shares and Overall path forks for one side / buy / player. */
export function MatchGroupHits({
  replay,
  places,
  selected,
  side: sideProp,
  kind: kindProp,
  onSide,
  onKind,
  overlay = null,
  showPathMeta = false,
}: {
  replay: Replay;
  places: MapPlaces | null;
  selected: number | null;
  side?: Side;
  kind?: RoundKind | "all";
  onSide?: (side: Side) => void;
  onKind?: (kind: RoundKind | "all") => void;
  overlay?: SeriesOverlay | null;
  showPathMeta?: boolean;
}) {
  const copy = useMessages().groupHits;
  const groups = listedGroups(places);
  const [localSide, setLocalSide] = useState<Side>("CT");
  const [localKind, setLocalKind] = useState<RoundKind | "all">("all");
  const side = sideProp ?? localSide;
  const kind = kindProp ?? localKind;

  const hits = useMemo(
    () =>
      aggregateReplayGroupHits(replay, places, {
        side,
        kind,
        player: selected,
      }),
    [replay, places, side, kind, selected],
  );

  const hiddenRuns = overlay
    ? uncoveredTrailHeads(overlay.trails, overlay.branches, overlay.branchOptions.mergeDistance)
    : 0;
  const pathHint = selected != null ? copy.pathHintPlayer : copy.pathHintSide;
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
            onClick={() => {
              onSide?.(value);
              if (sideProp == null) setLocalSide(value);
            }}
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
            onClick={() => {
              onKind?.(buy.id);
              if (kindProp == null) setLocalKind(buy.id);
            }}
          >
            {copy[buy.key]}
          </button>
        ))}
      </div>
      {showPathMeta && overlay && overlay.trails.length > 0 && (
        <p className="muted tab-hint">
          {pathHint}{" "}
          {fillCopy(copy.pathMeta, {
            runs: String(overlay.trails.length),
            branches: String(overlay.branches.length),
          })}
          {hiddenRuns > 0 ? ` · ${fillCopy(copy.hiddenRuns, { count: String(hiddenRuns) })}` : ""}
        </p>
      )}
      {groups.length > 0 && <GroupHits hits={hits} hint={hint} />}
      {groups.length > 0 && hits.entries.length === 0 && (
        <p className="muted tab-hint">{copy.empty}</p>
      )}
    </section>
  );
}
