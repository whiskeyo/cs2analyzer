import { describe, expect, it } from "vitest";
import { hydrateTutorialReplay } from "@/lib/tutorial/single-demo/hydrate";
import { buildReplayOverlay } from "./replayOverlay";

describe("buildReplayOverlay", () => {
  it("builds Mirage tutorial Overall forks for each side and one selected player", () => {
    const replay = hydrateTutorialReplay();
    const terror = buildReplayOverlay(replay, { side: "T", kind: "all" });
    expect(terror.roundCount).toBe(2);
    expect(terror.trails.length).toBe(10);
    expect(terror.branches[0]?.label).toBe("100% (10/10)");
    expect(terror.branches.some((branch) => branch.label.includes("%"))).toBe(true);

    const counter = buildReplayOverlay(replay, { side: "CT", kind: "all" });
    expect(counter.roundCount).toBe(2);
    expect(counter.trails.length).toBe(10);
    expect(counter.branches[0]?.totalRuns).toBe(10);

    const apex = replay.players.findIndex((player) => player.name === "apEX");
    expect(apex).toBeGreaterThanOrEqual(0);
    const playerT = buildReplayOverlay(replay, { side: "T", kind: "all", player: apex });
    expect(playerT.trails.length).toBe(2);
    expect(playerT.branches[0]?.label).toBe("100% (2/2)");

    const playerCt = buildReplayOverlay(replay, { side: "CT", kind: "all", player: apex });
    expect(playerCt.trails).toHaveLength(0);
    expect(playerCt.branches).toHaveLength(0);
  });

  it("drops knife rounds and respects the buy-type filter", () => {
    const replay = hydrateTutorialReplay();
    const pistol = buildReplayOverlay(replay, { side: "T", kind: "pistol" });
    const full = buildReplayOverlay(replay, { side: "T", kind: "full" });
    expect(pistol.roundCount + full.roundCount).toBeLessThanOrEqual(2);
    expect(pistol.trails.length + full.trails.length).toBeGreaterThan(0);
  });
});
