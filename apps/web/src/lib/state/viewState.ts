import { useCallback, useRef, useState } from "react";
import { useResetOnDemoChange } from "@/lib/state/demoReset";
import { DEFAULT_LAYERS, type DrawTool, type MapLayers } from "@/lib/notes/types";
import type { DefaultDrawTool } from "@/lib/settings/userSettings";
import type { Side } from "@/lib/replay/replayTypes";

/**
 * Radar view state that is not persisted with a review: selection, camera
 * follow, trails, the active draw tool, and layer toggles. Resets whenever a
 * different demo is loaded (including a series file hop). Habits filters stay
 * on the series identity — see `useSeriesHabits`.
 */
export function useViewState(
  demoId: string | null,
  defaultLayers: MapLayers = DEFAULT_LAYERS,
  defaultTool: DefaultDrawTool = "pan",
) {
  const layersDefaultRef = useRef(defaultLayers);
  layersDefaultRef.current = defaultLayers;
  const toolDefaultRef = useRef<DrawTool>(defaultTool);
  toolDefaultRef.current = defaultTool;
  const [selected, setSelectedState] = useState<number | null>(null);
  const [reviewTeamSide, setReviewTeamSide] = useState<Side | null>(null);
  const [reviewTabEpoch, setReviewTabEpoch] = useState(0);
  const [follow, setFollow] = useState(false);
  const [trails, setTrails] = useState(false);
  const [overallForks, setOverallForks] = useState(false);
  const [moment, setMoment] = useState(false);
  const [tool, setTool] = useState<DrawTool>(defaultTool);
  const [layers, setLayers] = useState<MapLayers>(() => ({ ...defaultLayers }));
  const [viewEpoch, setViewEpoch] = useState(0);
  const selectedRef = useRef(selected);
  selectedRef.current = selected;

  useResetOnDemoChange(demoId, () => {
    setSelectedState(null);
    setReviewTeamSide(null);
    setFollow(false);
    setLayers({ ...layersDefaultRef.current });
    setTrails(false);
    setOverallForks(false);
    setMoment(false);
    setTool(toolDefaultRef.current);
    setViewEpoch((n) => n + 1);
  });

  /** Selecting a player highlights them; tracking is opt-in (Track / F). */
  const select = useCallback((index: number | null) => {
    setSelectedState(index);
    if (index != null) setReviewTeamSide(null);
    if (index == null) setFollow(false);
  }, []);

  /** Team review focus: clears the player selection and asks the sidebar to open Review. */
  const selectReviewTeam = useCallback((side: Side) => {
    setReviewTeamSide(side);
    setSelectedState(null);
    setFollow(false);
    setReviewTabEpoch((n) => n + 1);
  }, []);

  const resetView = useCallback(() => setViewEpoch((n) => n + 1), []);

  return {
    selected,
    selectedRef,
    select,
    setSelected: select,
    reviewTeamSide,
    selectReviewTeam,
    reviewTabEpoch,
    follow,
    setFollow,
    trails,
    setTrails,
    overallForks,
    setOverallForks,
    moment,
    setMoment,
    tool,
    setTool,
    layers,
    setLayers,
    viewEpoch,
    resetView,
  };
}

export type ViewState = ReturnType<typeof useViewState>;
