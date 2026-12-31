import { describe, expect, it } from "vitest";
import { LAYOUT_SCHEMA } from "@/lib/radar/layouts";
import type { MapPlaces } from "@/lib/match/sites";
import { ECO_MAX_EQUIPMENT, FORCE_BUY_MAX_EQUIPMENT, FULL_HEALTH } from "@/lib/shared/constants";
import {
  makeCallout,
  makePlayer,
  makeReplay,
  makeRound,
  makeTicks,
  UNIT_CALIBRATION,
} from "@/lib/testing/fixtures";
import type { LayoutCallout } from "@/lib/radar/layouts";
import type { TickBuffers } from "@/lib/replay/replayTypes";
import { FLAG_ALIVE, FLAG_CT, FLAG_PRESENT } from "@/lib/replay/replayTypes";
import {
  aggregateReplayGroupHits,
  formatGroupHitPercent,
  layoutGroupSampleLookupsCount,
  resetLayoutGroupSampleLookups,
} from "./groupHits";

function worldCenter(x: number, y: number, w: number, h: number): { x: number; y: number } {
  return {
    x: x + w / 2,
    y: UNIT_CALIBRATION.pos_y - (y + h / 2),
  };
}

function grouped(
  id: string,
  name: string,
  x: number,
  y: number,
  w: number,
  h: number,
  group?: string,
): LayoutCallout {
  const callout = makeCallout(id, name, x, y, w, h);
  return group ? { ...callout, group } : callout;
}

const TOP_MID = grouped("top", "Top Mid", 0, 0, 80, 80, "Mid");
const WINDOW = grouped("win", "Window", 100, 0, 80, 80, "Mid");
const A_SITE = grouped("as", "A Site", 0, 200, 80, 80, "A");
const PALACE = grouped("pal", "Palace", 100, 200, 80, 80, "A");
const B_SITE = grouped("bs", "B Site", 0, 400, 80, 80, "B");
const B_APPS = grouped("apps", "B Apps", 100, 400, 80, 80, "B");
const T_SPAWN = grouped("tsp", "T Spawn", 300, 0, 80, 80, "Others");
const TV = grouped("tv", "TV", 400, 0, 80, 80, "Others");
const CT_SPAWN = grouped("ctsp", "CT Spawn", 500, 0, 80, 80, "Spawns");
const T_SPAWN_ONLY = grouped("tsp2", "T Spawn", 600, 0, 80, 80, "Spawns");
const CONNECTOR = grouped("con", "Connector", 700, 0, 40, 40);

function nukeLikePlaces(): MapPlaces {
  return {
    layout: {
      schema: LAYOUT_SCHEMA,
      map: "de_mirage",
      groups: ["B", "A", "Mid", "Others", "Spawns"],
      callouts: [
        TOP_MID,
        WINDOW,
        A_SITE,
        PALACE,
        B_SITE,
        B_APPS,
        T_SPAWN,
        TV,
        CT_SPAWN,
        T_SPAWN_ONLY,
        CONNECTOR,
      ],
    },
    cal: UNIT_CALIBRATION,
  };
}

interface Slot {
  x: number;
  y: number;
  alive?: boolean;
  ct?: boolean;
  present?: boolean;
  equip?: number;
}

function ticksFromFrames(
  playerCount: number,
  frames: { tick: number; players: Slot[] }[],
): TickBuffers {
  const buf = makeTicks(playerCount, frames.length);
  frames.forEach((frame, frameIndex) => {
    buf.ticks[frameIndex] = frame.tick;
    frame.players.forEach((player, playerIndex) => {
      const slot = frameIndex * playerCount + playerIndex;
      buf.x[slot] = player.x;
      buf.y[slot] = player.y;
      if (player.present === false) return;
      let flags = FLAG_PRESENT;
      if (player.alive !== false) flags |= FLAG_ALIVE;
      if (player.ct !== false) flags |= FLAG_CT;
      buf.flags[slot] = flags;
      buf.health[slot] = player.alive === false ? 0 : FULL_HEALTH;
      buf.equip[slot] = player.equip ?? FORCE_BUY_MAX_EQUIPMENT;
    });
  });
  return buf;
}

function at(callout: LayoutCallout, opts: { alive?: boolean; ct?: boolean; equip?: number } = {}) {
  const region = callout.regions[0];
  if (!region || region.kind !== "polygon") throw new Error("expected a polygon callout");
  const xs = region.points.map((point) => point.x);
  const ys = region.points.map((point) => point.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const center = worldCenter(minX, minY, Math.max(...xs) - minX, Math.max(...ys) - minY);
  return { ...center, alive: opts.alive, ct: opts.ct, equip: opts.equip };
}

function shareSum(hits: { entries: { share: number }[] }): number {
  return hits.entries.reduce((sum, entry) => sum + entry.share, 0);
}

describe("aggregateReplayGroupHits", () => {
  const places = nukeLikePlaces();

  it("rolls fine callouts into layout groups and sums shares to 1", () => {
    const replay = makeReplay({
      header: { map_name: "de_mirage", tick_rate: 64 },
      players: [makePlayer(0, "CT", "Donk", 100), makePlayer(1, "T", "Enemy", 200)],
      ticks: ticksFromFrames(2, [
        { tick: 64, players: [at(A_SITE), at(B_SITE, { ct: false })] },
        { tick: 128, players: [at(PALACE), at(B_APPS, { ct: false })] },
        { tick: 192, players: [at(TOP_MID), at(CONNECTOR, { ct: false })] },
      ]),
      rounds: [makeRound({ number: 1, freeze_end_tick: 64, end_tick: 400 })],
    });

    const hits = aggregateReplayGroupHits(replay, places, { side: "CT" });
    expect(hits.roundCount).toBe(1);
    expect(hits.sampleCount).toBe(3);
    expect(hits.entries.map((entry) => entry.id)).toEqual(["B", "A", "Mid", "Others"]);
    expect(hits.entries.find((entry) => entry.id === "A")).toMatchObject({
      samples: 2,
      share: 2 / 3,
    });
    expect(hits.entries.find((entry) => entry.id === "Mid")).toMatchObject({
      samples: 1,
      share: 1 / 3,
    });
    expect(hits.entries.find((entry) => entry.id === "B")?.samples).toBe(0);
    expect(shareSum(hits)).toBeCloseTo(1);
    expect(formatGroupHitPercent(2, 3)).toBe("67%");
  });

  it("filters by side and ignores the other side", () => {
    const replay = makeReplay({
      header: { map_name: "de_mirage", tick_rate: 64 },
      players: [makePlayer(0, "CT", "Donk", 100), makePlayer(1, "T", "Enemy", 200)],
      ticks: ticksFromFrames(2, [
        { tick: 64, players: [at(A_SITE), at(B_SITE, { ct: false })] },
        { tick: 128, players: [at(PALACE), at(B_APPS, { ct: false })] },
      ]),
      rounds: [makeRound({ number: 1, freeze_end_tick: 64, end_tick: 400 })],
    });

    const ct = aggregateReplayGroupHits(replay, places, { side: "CT" });
    const terror = aggregateReplayGroupHits(replay, places, { side: "T" });
    expect(ct.entries.find((entry) => entry.id === "A")?.samples).toBe(2);
    expect(ct.entries.find((entry) => entry.id === "B")?.samples).toBe(0);
    expect(terror.entries.find((entry) => entry.id === "B")?.samples).toBe(2);
    expect(terror.entries.find((entry) => entry.id === "A")?.samples).toBe(0);
    expect(shareSum(ct)).toBeCloseTo(1);
    expect(shareSum(terror)).toBeCloseTo(1);
  });

  it("returns empty entries for an empty demo", () => {
    const replay = makeReplay({
      header: { map_name: "de_mirage", tick_rate: 64 },
      players: [makePlayer(0, "CT", "Donk", 100)],
      ticks: makeTicks(1, 0),
      rounds: [],
    });
    const hits = aggregateReplayGroupHits(replay, places, { side: "CT" });
    expect(hits.roundCount).toBe(0);
    expect(hits.sampleCount).toBe(0);
    expect(hits.entries).toEqual([]);
  });

  it("returns no groups when the map has no layout", () => {
    const replay = makeReplay({
      header: { map_name: "de_mirage", tick_rate: 64 },
      players: [makePlayer(0, "CT", "Donk", 100)],
      ticks: ticksFromFrames(1, [{ tick: 64, players: [at(A_SITE)] }]),
      rounds: [makeRound({ number: 1, freeze_end_tick: 64, end_tick: 400 })],
    });
    const hits = aggregateReplayGroupHits(replay, null, { side: "CT" });
    expect(hits.entries).toEqual([]);
    expect(hits.roundCount).toBe(1);
    expect(hits.sampleCount).toBe(0);
  });

  it("filters by buy type using freeze equipment", () => {
    const replay = makeReplay({
      header: { map_name: "de_mirage", tick_rate: 64 },
      players: [makePlayer(0, "CT", "Donk", 100)],
      ticks: ticksFromFrames(1, [
        { tick: 64, players: [at(A_SITE, { equip: FORCE_BUY_MAX_EQUIPMENT })] },
        { tick: 128, players: [at(PALACE, { equip: FORCE_BUY_MAX_EQUIPMENT })] },
        { tick: 500, players: [at(B_SITE, { equip: ECO_MAX_EQUIPMENT - 1 })] },
        { tick: 564, players: [at(B_APPS, { equip: ECO_MAX_EQUIPMENT - 1 })] },
        { tick: 900, players: [at(TOP_MID, { equip: FORCE_BUY_MAX_EQUIPMENT })] },
        { tick: 964, players: [at(WINDOW, { equip: FORCE_BUY_MAX_EQUIPMENT })] },
      ]),
      rounds: [
        makeRound({ number: 1, start_tick: 0, freeze_end_tick: 64, end_tick: 400 }),
        makeRound({ number: 2, start_tick: 450, freeze_end_tick: 500, end_tick: 800 }),
        makeRound({ number: 3, start_tick: 850, freeze_end_tick: 900, end_tick: 1200 }),
      ],
    });

    const pistol = aggregateReplayGroupHits(replay, places, { side: "CT", kind: "pistol" });
    const eco = aggregateReplayGroupHits(replay, places, { side: "CT", kind: "eco" });
    const full = aggregateReplayGroupHits(replay, places, { side: "CT", kind: "full" });
    const all = aggregateReplayGroupHits(replay, places, { side: "CT" });

    expect(pistol.roundCount).toBe(1);
    expect(pistol.entries.find((entry) => entry.id === "A")?.samples).toBe(2);
    expect(eco.roundCount).toBe(1);
    expect(eco.entries.find((entry) => entry.id === "B")?.samples).toBe(2);
    expect(full.roundCount).toBe(1);
    expect(full.entries.find((entry) => entry.id === "Mid")?.samples).toBe(2);
    expect(all.roundCount).toBe(3);
    expect(all.sampleCount).toBe(6);
    expect(shareSum(all)).toBeCloseTo(1);
  });

  it("filters to one player when asked", () => {
    const replay = makeReplay({
      header: { map_name: "de_mirage", tick_rate: 64 },
      players: [
        makePlayer(0, "CT", "One", 1),
        makePlayer(1, "CT", "Two", 2),
        makePlayer(2, "T", "Three", 3),
      ],
      ticks: ticksFromFrames(3, [
        {
          tick: 64,
          players: [at(A_SITE), at(TOP_MID), at(B_SITE, { ct: false })],
        },
        {
          tick: 128,
          players: [at(PALACE), at(WINDOW), at(B_APPS, { ct: false })],
        },
      ]),
      rounds: [makeRound({ number: 1, freeze_end_tick: 64, end_tick: 400 })],
    });

    const side = aggregateReplayGroupHits(replay, places, { side: "CT" });
    const one = aggregateReplayGroupHits(replay, places, { side: "CT", player: 0 });
    const two = aggregateReplayGroupHits(replay, places, { side: "CT", player: 1 });
    expect(side.sampleCount).toBe(4);
    expect(one.sampleCount).toBe(2);
    expect(one.entries.find((entry) => entry.id === "A")?.samples).toBe(2);
    expect(one.entries.find((entry) => entry.id === "Mid")?.samples).toBe(0);
    expect(two.entries.find((entry) => entry.id === "Mid")?.samples).toBe(2);
    expect(shareSum(one)).toBeCloseTo(1);
  });

  it("skips knife rounds and spawn-only groups", () => {
    const replay = makeReplay({
      header: { map_name: "de_mirage", tick_rate: 64 },
      players: [makePlayer(0, "CT", "Donk", 100)],
      ticks: ticksFromFrames(1, [
        { tick: 64, players: [at(CT_SPAWN)] },
        { tick: 200, players: [at(A_SITE)] },
      ]),
      rounds: [
        makeRound({
          number: 0,
          is_knife: true,
          start_tick: 0,
          freeze_end_tick: 64,
          end_tick: 100,
        }),
        makeRound({ number: 1, start_tick: 150, freeze_end_tick: 200, end_tick: 400 }),
      ],
    });
    const hits = aggregateReplayGroupHits(replay, places, { side: "CT" });
    expect(hits.roundCount).toBe(1);
    expect(hits.entries.find((entry) => entry.id === "A")?.samples).toBe(1);
    expect(hits.entries.find((entry) => entry.id === "Spawns")).toBeUndefined();
  });

  it("reuses grouped samples when the side or buy filter changes", () => {
    const replay = makeReplay({
      header: { map_name: "de_mirage", tick_rate: 64 },
      players: [makePlayer(0, "CT", "Donk", 100), makePlayer(1, "T", "Enemy", 200)],
      ticks: ticksFromFrames(2, [
        { tick: 64, players: [at(A_SITE), at(B_SITE, { ct: false })] },
        { tick: 128, players: [at(PALACE), at(B_APPS, { ct: false })] },
      ]),
      rounds: [makeRound({ number: 1, freeze_end_tick: 64, end_tick: 400 })],
    });
    resetLayoutGroupSampleLookups();
    aggregateReplayGroupHits(replay, places, { side: "CT" });
    const lookedUp = layoutGroupSampleLookupsCount();
    expect(lookedUp).toBeGreaterThan(0);
    aggregateReplayGroupHits(replay, places, { side: "T" });
    aggregateReplayGroupHits(replay, places, { side: "CT", kind: "pistol" });
    expect(layoutGroupSampleLookupsCount()).toBe(lookedUp);
  });
});
