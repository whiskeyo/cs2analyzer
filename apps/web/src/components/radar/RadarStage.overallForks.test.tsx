import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useApp } from "@/lib/state/appState";
import { DEFAULT_LAYERS, DEFAULT_SUMMARY_FILTER } from "@/lib/notes/types";
import { COLOR_PRESETS } from "@/lib/notes/palettes";
import { DEFAULT_HABITS_NADE_FILTER, type SeriesOverlay } from "@/lib/parse/seriesOverlay";
import { DEFAULT_PATH_BRANCH_OPTIONS } from "@/lib/parse/pathBranches";
import { makeReplay } from "@/lib/testing/fixtures";
import { TestRouter } from "@/lib/testing/router";
import { RadarStage } from "./RadarStage";

const canvasProbe = {
  habitsOverlay: null as SeriesOverlay | null,
  habitsShowTrails: false,
};

vi.mock("@/lib/state/appState", () => ({
  useApp: vi.fn(),
}));

vi.mock("./RadarCanvas", () => ({
  RadarCanvas: (props: { habitsOverlay?: SeriesOverlay | null; habitsShowTrails?: boolean }) => {
    canvasProbe.habitsOverlay = props.habitsOverlay ?? null;
    canvasProbe.habitsShowTrails = props.habitsShowTrails ?? false;
    return <canvas data-testid="radar-canvas" />;
  },
}));

function overlay(): SeriesOverlay {
  return {
    trails: [],
    branches: [],
    branchOptions: DEFAULT_PATH_BRANCH_OPTIONS,
    nades: [],
    roundCount: 2,
    windowSec: 20,
  };
}

function stageState(overallForks: boolean) {
  return {
    session: {
      replay: makeReplay(),
      fileName: "match.dem",
      demo: { id: "d1" },
      series: null,
    },
    playback: { tick: 100, setPlaying: vi.fn(), jump: vi.fn() },
    review: {
      color: COLOR_PRESETS[0].colors[0],
      paletteId: COLOR_PRESETS[0].id,
      floorMode: "auto" as const,
      notes: [],
      notesDemoId: "d1",
      canUndo: false,
      canRedo: false,
      setColor: vi.fn(),
      setPaletteId: vi.fn(),
      setFloorMode: vi.fn(),
      undo: vi.fn(),
      redo: vi.fn(),
      commitNotes: vi.fn(),
      summaryFilter: DEFAULT_SUMMARY_FILTER,
      setSummaryFilter: vi.fn(),
    },
    view: {
      tool: "pan" as const,
      follow: false,
      trails: false,
      overallForks,
      moment: false,
      selected: null,
      layers: { ...DEFAULT_LAYERS },
      setTool: vi.fn(),
      setFollow: vi.fn(),
      setTrails: vi.fn(),
      setOverallForks: vi.fn(),
      setMoment: vi.fn(),
      setLayers: vi.fn(),
      resetView: vi.fn(),
      select: vi.fn(),
      viewEpoch: 0,
    },
    cal: { pos_x: 0, pos_y: 1024, scale: 1, radar: "test.png" },
    habits: {
      aggregated: false,
      overlay: null,
      overlayDisplay: "overall" as const,
      overlayTrails: false,
      overlayArrows: false,
      nadeFilter: DEFAULT_HABITS_NADE_FILTER,
      nadesOn: false,
      nadeOpacity: 1,
      playRound: vi.fn(),
      bucketPlaySecRef: { current: 0 },
    },
    matchPaths: {
      side: "CT" as const,
      kind: "all" as const,
      setSide: vi.fn(),
      setKind: vi.fn(),
      overlay: overlay(),
    },
  };
}

describe("RadarStage Overall path forks", () => {
  beforeEach(() => {
    canvasProbe.habitsOverlay = null;
    canvasProbe.habitsShowTrails = false;
    vi.mocked(useApp).mockReset();
  });

  it("keeps Overall path forks off by default", () => {
    vi.mocked(useApp).mockReturnValue(stageState(false) as unknown as ReturnType<typeof useApp>);
    render(
      <TestRouter>
        <RadarStage />
      </TestRouter>,
    );
    expect(screen.getByRole("button", { name: "Overall path forks" })).not.toHaveClass("on");
    expect(canvasProbe.habitsOverlay).toBeNull();
    expect(canvasProbe.habitsShowTrails).toBe(false);
  });

  it("paints Overall path forks after the toggle is on and hides them when off", async () => {
    const off = stageState(false);
    vi.mocked(useApp).mockReturnValue(off as unknown as ReturnType<typeof useApp>);
    const { rerender } = render(
      <TestRouter>
        <RadarStage />
      </TestRouter>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Overall path forks" }));
    expect(off.view.setOverallForks).toHaveBeenCalledWith(true);

    const on = stageState(true);
    vi.mocked(useApp).mockReturnValue(on as unknown as ReturnType<typeof useApp>);
    rerender(
      <TestRouter>
        <RadarStage />
      </TestRouter>,
    );
    expect(screen.getByRole("button", { name: "Overall path forks" })).toHaveClass("on");
    expect(canvasProbe.habitsOverlay).toBe(on.matchPaths.overlay);
    expect(canvasProbe.habitsShowTrails).toBe(true);

    await userEvent.click(screen.getByRole("button", { name: "Overall path forks" }));
    expect(on.view.setOverallForks).toHaveBeenCalledWith(false);
  });
});
