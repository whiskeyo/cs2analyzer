import { describe, expect, it } from "vitest";
import { makeKill, makeReplay, makeRound, makeTicks } from "@/lib/testing/fixtures";
import { sliceReplayRounds } from "./sliceRounds";

describe("sliceReplayRounds", () => {
  it("keeps only the chosen rounds and their tick frames", () => {
    const ticks = makeTicks(1, 4);
    ticks.ticks.set([100, 200, 300, 400]);
    const replay = makeReplay({
      ticks,
      rounds: [
        makeRound({ number: 1, start_tick: 100, freeze_end_tick: 110, end_tick: 200 }),
        makeRound({ number: 2, start_tick: 201, freeze_end_tick: 210, end_tick: 400 }),
      ],
      kills: [makeKill(150, 0, 1), makeKill(350, 0, 1, { headshot: true })],
    });
    const sliced = sliceReplayRounds(replay, [2]);
    expect(sliced.rounds.map((round) => round.number)).toEqual([2]);
    expect(Array.from(sliced.ticks.ticks)).toEqual([300, 400]);
    expect(sliced.kills).toHaveLength(1);
    expect(sliced.kills[0]?.tick).toBe(350);
    expect(sliced.header.map_name).toBe(replay.header.map_name);
  });
});
