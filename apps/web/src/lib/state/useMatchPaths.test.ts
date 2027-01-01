/**
 * @vitest-environment jsdom
 */
import { describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { hydrateTutorialReplay } from "@/lib/tutorial/single-demo/hydrate";
import {
  FIRST_OVERTIME_ROUND,
  FULL_HEALTH,
  OVERTIME_BLOCK_ROUNDS,
  PATH_BRANCH_MERGE_DISTANCE,
  PATH_BRANCH_MIN_SHARE,
  PATH_BRANCH_STEP_DISTANCE,
  REGULATION_ROUNDS_PER_HALF,
} from "@/lib/shared/constants";
import { makePlayer, makeReplay, makeRound, makeTicks } from "@/lib/testing/fixtures";
import { FLAG_ALIVE, FLAG_CT, FLAG_PRESENT } from "@/lib/replay/replayTypes";
import { useMatchPaths } from "./useMatchPaths";

const knobs = {
  mergeDistance: PATH_BRANCH_MERGE_DISTANCE,
  stepDistance: PATH_BRANCH_STEP_DISTANCE,
  minShare: PATH_BRANCH_MIN_SHARE,
};

const FIRST_HALF_TICK = 64;
const SECOND_HALF_ROUND = REGULATION_ROUNDS_PER_HALF + 1;
const SECOND_HALF_TICK = 2000;
const OT_FIRST_TICK = 4000;
const OT_SWAP_ROUND = FIRST_OVERTIME_ROUND + OVERTIME_BLOCK_ROUNDS;
const OT_SWAP_TICK = 6000;

function swapTicks(
  frames: { tick: number; ct: boolean; x: number; y: number }[],
): ReturnType<typeof makeTicks> {
  const buf = makeTicks(1, frames.length);
  frames.forEach((frame, frameIndex) => {
    buf.ticks[frameIndex] = frame.tick;
    buf.x[frameIndex] = frame.x;
    buf.y[frameIndex] = frame.y;
    buf.flags[frameIndex] = FLAG_PRESENT | FLAG_ALIVE | (frame.ct ? FLAG_CT : 0);
    buf.health[frameIndex] = FULL_HEALTH;
  });
  return buf;
}

/** One pawn who starts T, swaps at halftime, then swaps again in overtime. */
function swappingPlayerReplay() {
  return makeReplay({
    header: { map_name: "de_mirage", tick_rate: 64 },
    players: [makePlayer(0, "T", "selldown", 100)],
    ticks: swapTicks([
      { tick: FIRST_HALF_TICK, ct: false, x: 0, y: 0 },
      { tick: FIRST_HALF_TICK + 64, ct: false, x: 80, y: 0 },
      { tick: SECOND_HALF_TICK, ct: true, x: 0, y: 400 },
      { tick: SECOND_HALF_TICK + 64, ct: true, x: 80, y: 400 },
      { tick: OT_FIRST_TICK, ct: true, x: 0, y: 800 },
      { tick: OT_FIRST_TICK + 64, ct: true, x: 80, y: 800 },
      { tick: OT_SWAP_TICK, ct: false, x: 200, y: 0 },
      { tick: OT_SWAP_TICK + 64, ct: false, x: 280, y: 0 },
    ]),
    rounds: [
      makeRound({
        number: 1,
        start_tick: 0,
        freeze_end_tick: FIRST_HALF_TICK,
        end_tick: 400,
      }),
      makeRound({
        number: SECOND_HALF_ROUND,
        start_tick: 1900,
        freeze_end_tick: SECOND_HALF_TICK,
        end_tick: 2400,
      }),
      makeRound({
        number: FIRST_OVERTIME_ROUND,
        start_tick: 3900,
        freeze_end_tick: OT_FIRST_TICK,
        end_tick: 4400,
      }),
      makeRound({
        number: OT_SWAP_ROUND,
        start_tick: 5900,
        freeze_end_tick: OT_SWAP_TICK,
        end_tick: 6400,
      }),
    ],
  });
}

function trailRounds(overlay: { trails: { roundNumber: number }[] } | null): number[] {
  return overlay?.trails.map((trail) => trail.roundNumber) ?? [];
}

describe("useMatchPaths", () => {
  it("memoizes the Overall tree until the side or player filter changes", () => {
    const replay = hydrateTutorialReplay();
    const { result, rerender } = renderHook(
      (props: { selected: number | null }) =>
        useMatchPaths({
          replay,
          selected: props.selected,
          tick: 0,
          enabled: true,
          ...knobs,
        }),
      { initialProps: { selected: null as number | null } },
    );

    const first = result.current.overlay;
    expect(first?.branches[0]?.label).toBe("100% (10/10)");
    rerender({ selected: null });
    expect(result.current.overlay).toBe(first);

    act(() => {
      result.current.setSide("T");
    });
    expect(result.current.side).toBe("T");
    expect(result.current.overlay).not.toBe(first);
    expect(result.current.overlay?.trails.length).toBe(10);

    rerender({ selected: 0 });
    expect(result.current.overlay?.trails.length).toBe(2);
  });

  it("returns no overlay when disabled", () => {
    const { result } = renderHook(() =>
      useMatchPaths({
        replay: hydrateTutorialReplay(),
        selected: null,
        tick: 0,
        enabled: false,
        ...knobs,
      }),
    );
    expect(result.current.overlay).toBeNull();
  });

  it("uses the selected player's first-half side instead of the default CT filter", () => {
    const replay = swappingPlayerReplay();
    const { result } = renderHook(() =>
      useMatchPaths({
        replay,
        selected: 0,
        tick: FIRST_HALF_TICK,
        enabled: true,
        ...knobs,
      }),
    );

    expect(result.current.side).toBe("T");
    expect(trailRounds(result.current.overlay)).toEqual([1, OT_SWAP_ROUND]);
  });

  it("switches the selected player's tree after the halftime side swap", () => {
    const replay = swappingPlayerReplay();
    const { result, rerender } = renderHook(
      (props: { tick: number }) =>
        useMatchPaths({
          replay,
          selected: 0,
          tick: props.tick,
          enabled: true,
          ...knobs,
        }),
      { initialProps: { tick: FIRST_HALF_TICK } },
    );

    expect(trailRounds(result.current.overlay)).toEqual([1, OT_SWAP_ROUND]);
    rerender({ tick: SECOND_HALF_TICK });
    expect(result.current.side).toBe("CT");
    expect(trailRounds(result.current.overlay)).toEqual([SECOND_HALF_ROUND, FIRST_OVERTIME_ROUND]);
  });

  it("switches the selected player's tree after an overtime side swap", () => {
    const replay = swappingPlayerReplay();
    const { result, rerender } = renderHook(
      (props: { tick: number }) =>
        useMatchPaths({
          replay,
          selected: 0,
          tick: props.tick,
          enabled: true,
          ...knobs,
        }),
      { initialProps: { tick: OT_FIRST_TICK } },
    );

    expect(result.current.side).toBe("CT");
    expect(trailRounds(result.current.overlay)).toEqual([SECOND_HALF_ROUND, FIRST_OVERTIME_ROUND]);
    rerender({ tick: OT_SWAP_TICK });
    expect(result.current.side).toBe("T");
    expect(trailRounds(result.current.overlay)).toEqual([1, OT_SWAP_ROUND]);
  });

  it("keeps the Action-tab side filter when no player is selected", () => {
    const replay = swappingPlayerReplay();
    const { result, rerender } = renderHook(
      (props: { tick: number }) =>
        useMatchPaths({
          replay,
          selected: null,
          tick: props.tick,
          enabled: true,
          ...knobs,
        }),
      { initialProps: { tick: FIRST_HALF_TICK } },
    );

    expect(result.current.side).toBe("CT");
    expect(trailRounds(result.current.overlay)).toEqual([SECOND_HALF_ROUND, FIRST_OVERTIME_ROUND]);
    rerender({ tick: SECOND_HALF_TICK });
    expect(result.current.side).toBe("CT");
    expect(trailRounds(result.current.overlay)).toEqual([SECOND_HALF_ROUND, FIRST_OVERTIME_ROUND]);
  });
});
