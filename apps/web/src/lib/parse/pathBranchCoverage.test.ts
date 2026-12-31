import { describe, expect, it } from "vitest";
import { PATH_BRANCH_MIN_SHARE, SERIES_HABITS_WINDOW_SECONDS } from "@/lib/shared/constants";
import { hydrateTutorialSeries } from "@/lib/tutorial/multi-demo/hydrate";
import { tutorialSeriesHabitsTags } from "@/lib/tutorial/activeRound";
import { buildPathBranches, type PathSample } from "./pathBranches";
import { uncoveredTrailHeads } from "./pathBranchCoverage";
import { buildSeriesOverlay, overlayAtPlaySec, type HabitsTrail } from "./seriesOverlay";

const TIGHT = { mergeDistance: 50, minShare: PATH_BRANCH_MIN_SHARE, stepDistance: 100 };

function trail(xy: [number, number][], extra: Partial<HabitsTrail> = {}): HabitsTrail {
  return {
    demoId: "d",
    roundNumber: 1,
    jumpTick: 0,
    tps: 64,
    steamId: 1,
    playerName: "p",
    color: "#f00",
    points: xy.map(([x, y], i) => ({ x, y, z: 0, tick: i, yaw: 0 })),
    deathAt: null,
    deathTick: null,
    survivedAt: null,
    survivedTick: null,
    ...extra,
  };
}

function repeats(count: number, xy: [number, number][]): HabitsTrail[] {
  return Array.from({ length: count }, (_, i) =>
    trail(xy, { steamId: i + 1, playerName: `p${i}` }),
  );
}

describe("uncoveredTrailHeads", () => {
  it("counts a 1/30 fork that min share hides and keeps a 2/30 fork", () => {
    const main: [number, number][] = [
      [0, 0],
      [100, 0],
      [200, 0],
      [300, 0],
      [400, 0],
      [500, 0],
    ];
    const rare: [number, number][] = [
      [0, 0],
      [100, 0],
      [200, 0],
      [300, 0],
      [400, 200],
      [500, 400],
    ];
    const hidden = [...repeats(29, main), trail(rare)];
    const hiddenBranches = buildPathBranches(hidden, TIGHT);
    expect(hiddenBranches.some((branch) => branch.runCount === 1)).toBe(false);
    expect(uncoveredTrailHeads(hidden, hiddenBranches, TIGHT.mergeDistance)).toBe(1);

    const shown = [...repeats(28, main), trail(rare), trail(rare, { steamId: 99 })];
    const shownBranches = buildPathBranches(shown, TIGHT);
    expect(shownBranches.some((branch) => branch.label === "7% (2/30)")).toBe(true);
    expect(uncoveredTrailHeads(shown, shownBranches, TIGHT.mergeDistance)).toBe(0);
  });

  it("ignores survived heads that Overall does not draw as arrows", () => {
    const points: PathSample[] = [
      { x: 0, y: 0 },
      { x: 200, y: 0 },
    ];
    const branches = buildPathBranches([{ points }], TIGHT);
    const survived = trail(
      [
        [0, 800],
        [200, 800],
      ],
      { survivedAt: { x: 200, y: 800 }, survivedTick: 10 },
    );
    expect(uncoveredTrailHeads([survived], branches, TIGHT.mergeDistance)).toBe(0);
  });
});

describe("tutorial Aggregated Overall coverage", () => {
  it("keeps every tutorial run in one spawn cluster and hides rare forks under min share", async () => {
    const series = await hydrateTutorialSeries();
    expect(series).not.toBeNull();
    if (!series) return;
    const tagged = { ...series, tagsByDemo: tutorialSeriesHabitsTags(series) };

    for (const side of ["T", "CT"] as const) {
      const overlay = buildSeriesOverlay(tagged, { side, kind: "full" });
      expect(overlay.trails.length).toBeGreaterThan(0);
      expect(overlay.branches.some((branch) => branch.label.startsWith("100%"))).toBe(true);

      const visible = overlayAtPlaySec(overlay, SERIES_HABITS_WINDOW_SECONDS);
      const hidden = uncoveredTrailHeads(
        visible.trails,
        visible.branches,
        visible.branchOptions.mergeDistance,
      );
      const open = overlayAtPlaySec(
        {
          ...overlay,
          branchOptions: { ...overlay.branchOptions, minShare: 0 },
        },
        SERIES_HABITS_WINDOW_SECONDS,
      );
      const hiddenOpen = uncoveredTrailHeads(
        open.trails,
        open.branches,
        open.branchOptions.mergeDistance,
      );
      expect(hidden).toBeGreaterThan(hiddenOpen);
      expect(hiddenOpen).toBeLessThanOrEqual(1);
    }
  }, 30_000);
});
