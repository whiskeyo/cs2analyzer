import { useCallback, useMemo, useState } from "react";
import { buildReplayOverlay } from "@/lib/parse/replayOverlay";
import type { SeriesOverlay } from "@/lib/parse/seriesOverlay";
import type { RoundKind } from "@/lib/parse/roundTags";
import { currentRound } from "@/lib/replay/sample";
import type { Replay, Side } from "@/lib/replay/replayTypes";
import { currentSide } from "@/lib/stats/stats";

export interface MatchPathFilter {
  side: Side;
  kind: RoundKind | "all";
}

export interface MatchPathsState {
  side: Side;
  kind: RoundKind | "all";
  setSide: (side: Side) => void;
  setKind: (kind: RoundKind | "all") => void;
  overlay: SeriesOverlay | null;
}

const DEFAULT_FILTER: MatchPathFilter = { side: "CT", kind: "all" };

/** Side used for Overall forks and layout-group shares. */
export function matchPathSide(
  replay: Replay | null,
  selected: number | null,
  tick: number,
  filterSide: Side,
): Side {
  if (selected == null || !replay) return filterSide;
  const round = currentRound(replay, tick);
  const freeze = round ? round.freeze_end_tick || round.start_tick : tick;
  return currentSide(replay, selected, freeze);
}

/** Single-demo Overall path tree for the Action-tab side / buy / player filter. */
export function useMatchPaths(opts: {
  replay: Replay | null;
  selected: number | null;
  tick: number;
  enabled: boolean;
  mergeDistance: number;
  stepDistance: number;
  minShare: number;
}): MatchPathsState {
  const { replay, selected, tick, enabled } = opts;
  const [filter, setFilter] = useState<MatchPathFilter>(DEFAULT_FILTER);
  const side = matchPathSide(replay, selected, tick, filter.side);

  const overlay = useMemo(() => {
    if (!enabled || !replay) return null;
    return buildReplayOverlay(
      replay,
      { side, kind: filter.kind, player: selected },
      {
        mergeDistance: opts.mergeDistance,
        stepDistance: opts.stepDistance,
        minShare: opts.minShare,
      },
    );
  }, [
    enabled,
    replay,
    side,
    filter.kind,
    selected,
    opts.mergeDistance,
    opts.stepDistance,
    opts.minShare,
  ]);

  const setSide = useCallback((side: Side) => {
    setFilter((prev) => (prev.side === side ? prev : { ...prev, side }));
  }, []);
  const setKind = useCallback((kind: RoundKind | "all") => {
    setFilter((prev) => (prev.kind === kind ? prev : { ...prev, kind }));
  }, []);

  return {
    side,
    kind: filter.kind,
    setSide,
    setKind,
    overlay,
  };
}

export function idleMatchPaths(): MatchPathsState {
  return {
    side: "CT",
    kind: "all",
    setSide: () => undefined,
    setKind: () => undefined,
    overlay: null,
  };
}
