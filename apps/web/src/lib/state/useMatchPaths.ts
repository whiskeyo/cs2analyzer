import { useCallback, useMemo, useState } from "react";
import { buildReplayOverlay } from "@/lib/parse/replayOverlay";
import type { SeriesOverlay } from "@/lib/parse/seriesOverlay";
import type { RoundKind } from "@/lib/parse/roundTags";
import type { Replay, Side } from "@/lib/replay/replayTypes";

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

/** Single-demo Overall path tree for the Action-tab side / buy / player filter. */
export function useMatchPaths(opts: {
  replay: Replay | null;
  selected: number | null;
  enabled: boolean;
  mergeDistance: number;
  stepDistance: number;
  minShare: number;
}): MatchPathsState {
  const { replay, selected, enabled } = opts;
  const [filter, setFilter] = useState<MatchPathFilter>(DEFAULT_FILTER);

  const overlay = useMemo(() => {
    if (!enabled || !replay) return null;
    return buildReplayOverlay(
      replay,
      { side: filter.side, kind: filter.kind, player: selected },
      {
        mergeDistance: opts.mergeDistance,
        stepDistance: opts.stepDistance,
        minShare: opts.minShare,
      },
    );
  }, [
    enabled,
    replay,
    filter.side,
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
    side: filter.side,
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
