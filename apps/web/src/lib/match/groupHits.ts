import { calloutAtWorld, layoutGroupFilters } from "@/lib/radar/layouts";
import type { MapPlaces } from "@/lib/match/sites";
import { placesReady } from "@/lib/match/sites";
import { regulationHalfRosters } from "@/lib/match/pistol";
import { roundKindForSide, type RoundKind } from "@/lib/parse/roundTags";
import { branchShare, shareToPercent } from "@/lib/parse/pathBranches";
import { samplePlayers } from "@/lib/replay/sample";
import { FLAG_ALIVE, FLAG_PRESENT, type Replay, type Side } from "@/lib/replay/replayTypes";
import { SERIES_GROUP_HIT_STEP_SECONDS, tickRate } from "@/lib/shared/constants";

export interface GroupHitEntry {
  id: string;
  label: string;
  /** Alive samples inside this group (one-second steps). */
  samples: number;
  /** `samples / sampleCount` (0–1). Samples outside playable groups are excluded. */
  share: number;
}

export interface GroupHits {
  /** Layout-filter order (same chips as grenade groups), including zeros. Empty when no sample landed in a group. */
  entries: GroupHitEntry[];
  roundCount: number;
  /** Alive samples that landed in a playable layout group. */
  sampleCount: number;
}

/** Aggregated alias kept so series callers keep the existing name. */
export type SeriesGroupHits = GroupHits;
export type SeriesGroupHitEntry = GroupHitEntry;

export interface ReplayGroupHitsFilter {
  side: Side;
  /** Omit or pass `"all"` to include every competitive round on that side. */
  kind?: RoundKind | "all";
  /** Player slot. Null / omitted = every player on the side. */
  player?: number | null;
}

let layoutGroupSampleLookups = 0;

/** Test hook: polygon lookups performed while grouping samples. */
export function layoutGroupSampleLookupsCount(): number {
  return layoutGroupSampleLookups;
}

export function resetLayoutGroupSampleLookups(): void {
  layoutGroupSampleLookups = 0;
}

/** Team spawn rooms. "Outside CT Spawn" is a real area and still counts. */
function isTeamSpawnCallout(name: string): boolean {
  return /^(ct|t)\s+spawn$/i.test(name.trim());
}

/** Groups that contain a non-spawn callout, in layout filter order. */
function playableGroups(places: MapPlaces): { id: string; label: string }[] {
  return layoutGroupFilters(places.layout).filter((group) =>
    places.layout.callouts.some(
      (callout) => callout.group === group.id && !isTeamSpawnCallout(callout.name),
    ),
  );
}

function groupAt(places: MapPlaces, x: number, y: number, z: number): string | null {
  layoutGroupSampleLookups += 1;
  const callout = calloutAtWorld(places.layout, places.cal, x, y, z);
  if (!callout?.group || isTeamSpawnCallout(callout.name)) return null;
  return callout.group;
}

export type GroupSampleScan = "linear" | "binary";

/** First frame whose tick is >= `tick`. `length` when every frame is earlier. */
export function firstFrameAtOrAfter(ticks: Uint32Array, tick: number): number {
  let lo = 0;
  let hi = ticks.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((ticks[mid] ?? 0) < tick) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** First frame whose tick is > `tick`. `length` when every frame is at or before it. */
export function firstFrameAfter(ticks: Uint32Array, tick: number): number {
  let lo = 0;
  let hi = ticks.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((ticks[mid] ?? 0) <= tick) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function addPlayerSamples(
  replay: Replay,
  places: MapPlaces,
  player: number,
  wanted: ReadonlySet<string>,
  freezeEndTick: number,
  endTick: number,
  frameStart: number,
  frameEnd: number,
  stopAtRoundEnd: boolean,
  into: Map<string, number>,
): void {
  const buf = replay.ticks;
  const playerCount = buf.playerCount;
  if (player < 0 || player >= playerCount) return;
  const step = Math.max(1, Math.round(tickRate(replay) * SERIES_GROUP_HIT_STEP_SECONDS));
  let nextTick = freezeEndTick;
  for (let frame = frameStart; frame < frameEnd; frame++) {
    const tick = buf.ticks[frame] ?? 0;
    if (tick < freezeEndTick) continue;
    if (stopAtRoundEnd && tick > endTick) break;
    if (tick < nextTick) continue;
    const slot = frame * playerCount + player;
    const flags = buf.flags[slot] ?? 0;
    if ((flags & FLAG_PRESENT) === 0) {
      nextTick = tick + step;
      continue;
    }
    if ((flags & FLAG_ALIVE) === 0) break;
    nextTick = tick + step;
    const group = groupAt(places, buf.x[slot] ?? 0, buf.y[slot] ?? 0, buf.z[slot] ?? 0);
    if (!group || !wanted.has(group)) continue;
    into.set(group, (into.get(group) ?? 0) + 1);
  }
}

/**
 * Alive samples per layout group from freeze end through round end.
 * `linear` walks from frame 0 (the previous behavior). `binary` uses the sorted tick column.
 */
export function countRoundGroupSamples(
  replay: Replay,
  freezeEndTick: number,
  endTick: number,
  places: MapPlaces,
  players: readonly number[],
  wanted: ReadonlySet<string>,
  scan: GroupSampleScan,
): Map<string, number> {
  const hit = new Map<string, number>();
  if (players.length === 0 || wanted.size === 0) return hit;
  const buf = replay.ticks;
  if (buf.playerCount === 0 || buf.frameCount === 0) return hit;
  const frameStart = scan === "binary" ? firstFrameAtOrAfter(buf.ticks, freezeEndTick) : 0;
  const frameEnd = scan === "binary" ? firstFrameAfter(buf.ticks, endTick) : buf.frameCount;
  if (frameStart >= frameEnd) return hit;
  for (const player of players) {
    addPlayerSamples(
      replay,
      places,
      player,
      wanted,
      freezeEndTick,
      endTick,
      frameStart,
      frameEnd,
      scan === "linear",
      hit,
    );
  }
  return hit;
}

/** Per round, per player: group → alive samples. */
export interface ReplayRoundSamples {
  byRound: Map<number, Map<number, Map<string, number>>>;
}

let groupedPlaces: MapPlaces | null = null;
const groupedByReplay = new Map<Replay, ReplayRoundSamples>();

export function buildReplayRoundSamples(replay: Replay, places: MapPlaces): ReplayRoundSamples {
  const wanted = new Set(playableGroups(places).map((group) => group.id));
  const byRound = new Map<number, Map<number, Map<string, number>>>();
  if (wanted.size === 0) return { byRound };
  for (const round of replay.rounds) {
    if (round.is_knife) continue;
    const freeze = round.freeze_end_tick || round.start_tick;
    const present = samplePlayers(replay, freeze).filter((player) => player.present);
    const byPlayer = new Map<number, Map<string, number>>();
    for (const player of present) {
      byPlayer.set(
        player.index,
        countRoundGroupSamples(
          replay,
          freeze,
          round.end_tick,
          places,
          [player.index],
          wanted,
          "binary",
        ),
      );
    }
    byRound.set(round.number, byPlayer);
  }
  return { byRound };
}

/** Cached per replay + layout so side / buy / player filters do not rescan ticks. */
export function samplesForReplay(replay: Replay, places: MapPlaces): ReplayRoundSamples {
  if (groupedPlaces !== places) {
    groupedByReplay.clear();
    groupedPlaces = places;
  }
  const hit = groupedByReplay.get(replay);
  if (hit) return hit;
  const samples = buildReplayRoundSamples(replay, places);
  groupedByReplay.set(replay, samples);
  return samples;
}

/** `67%` — same rounding as Aggregated Overall path labels. */
export function formatGroupHitPercent(samples: number, sampleCount: number): string {
  return `${shareToPercent(branchShare(samples, sampleCount))}%`;
}

export function listedGroups(places: MapPlaces | null): { id: string; label: string }[] {
  return placesReady(places) ? playableGroups(places) : [];
}

export function hitsFromCounts(
  listed: { id: string; label: string }[],
  counts: Map<string, number>,
  roundCount: number,
  sampleCount: number,
): GroupHits {
  return {
    entries:
      sampleCount === 0
        ? []
        : listed.map((group) => {
            const samples = counts.get(group.id) ?? 0;
            return {
              id: group.id,
              label: group.label,
              samples,
              share: branchShare(samples, sampleCount),
            };
          }),
    roundCount,
    sampleCount,
  };
}

export function addPlayerGroupSamples(
  samples: Map<string, number> | undefined,
  listedIds: ReadonlySet<string>,
  counts: Map<string, number>,
): number {
  if (!samples) return 0;
  let added = 0;
  for (const [group, count] of samples) {
    if (!listedIds.has(group)) continue;
    counts.set(group, (counts.get(group) ?? 0) + count);
    added += count;
  }
  return added;
}

function sidePlayersAtFreeze(replay: Replay, freeze: number, side: Side): number[] {
  const wantCt = side === "CT";
  const indexes: number[] = [];
  for (const player of samplePlayers(replay, freeze)) {
    if (!player.present || player.ct !== wantCt) continue;
    indexes.push(player.index);
  }
  return indexes;
}

/**
 * Share of time one side spent in each layout filter group in a single demo.
 * Fine callouts roll up. Ungrouped rooms and team spawns are ignored.
 */
export function aggregateReplayGroupHits(
  replay: Replay,
  places: MapPlaces | null,
  filter: ReplayGroupHitsFilter,
): GroupHits {
  const listed = listedGroups(places);
  const listedIds = new Set(listed.map((group) => group.id));
  const counts = new Map<string, number>();
  let roundCount = 0;
  let sampleCount = 0;
  const grouped = placesReady(places) ? samplesForReplay(replay, places) : null;
  const kind = filter.kind && filter.kind !== "all" ? filter.kind : null;
  const playerFilter = filter.player ?? null;
  const halfRosters = kind ? regulationHalfRosters(replay) : null;

  for (const round of replay.rounds) {
    if (round.is_knife) continue;
    const freeze = round.freeze_end_tick || round.start_tick;
    if (kind && halfRosters && roundKindForSide(replay, round, filter.side, halfRosters) !== kind) {
      continue;
    }
    const players = sidePlayersAtFreeze(replay, freeze, filter.side).filter(
      (index) => playerFilter == null || index === playerFilter,
    );
    if (playerFilter != null && players.length === 0) continue;
    roundCount += 1;
    if (!grouped || listedIds.size === 0) continue;
    const byPlayer = grouped.byRound.get(round.number);
    if (!byPlayer) continue;
    for (const player of players) {
      sampleCount += addPlayerGroupSamples(byPlayer.get(player), listedIds, counts);
    }
  }

  return hitsFromCounts(listed, counts, roundCount, sampleCount);
}
