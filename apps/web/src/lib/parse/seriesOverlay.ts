import { NADE_COLORS } from "@/lib/radar/radarFx";
import { grenadeRoundLastTick, samplePlayer, samplePlayers } from "@/lib/replay/sample";
import type { DemoSeries } from "@/lib/parse/session";
import type { GrenadeKind, GrenadeThrow, Kill, Replay, Round } from "@/lib/replay/replayTypes";
import { FLAG_PRESENT } from "@/lib/replay/replayTypes";
import { inKnifeRound } from "@/lib/stats/stats";
import { tickRate } from "@/lib/shared/constants";
import {
  SERIES_HABITS_WINDOW_MAX_SECONDS,
  SERIES_HABITS_WINDOW_MIN_SECONDS,
  SERIES_HABITS_WINDOW_SECONDS,
} from "@/lib/shared/constants";
import { SERIES_TRAIL_WINDOW_STORAGE_KEY } from "@/lib/shared/storageKeys";
import { matchingTags, type SeriesFilter } from "./seriesAnalysis";
import type { RoundTag } from "./roundTags";
import { playerIdentityKey, playerTeamNameAt } from "./seriesRoster";
import {
  buildPathBranches,
  clampPathBranchOptions,
  type PathBranch,
  type PathBranchOptions,
} from "./pathBranches";
import { steamColor } from "./seriesSteamColor";

export type SeriesOverlayDisplay = "trails" | "overall";

export interface HabitsTrailPoint {
  x: number;
  y: number;
  z: number;
  tick: number;
  yaw: number;
}

export interface HabitsTrail {
  demoId: string;
  roundNumber: number;
  jumpTick: number;
  tps: number;
  steamId: number;
  playerName: string;
  color: string;
  points: HabitsTrailPoint[];
  /** Death location when the player was eliminated before round end. */
  deathAt: { x: number; y: number } | null;
  deathTick: number | null;
  /** Last in-round position when the player survived; no line into the next freeze. */
  survivedAt: { x: number; y: number } | null;
  survivedTick: number | null;
}

export interface HabitsNade {
  kind: GrenadeKind;
  color: string;
  grenade: GrenadeThrow;
  freezeEndTick: number;
  roundEndTick: number;
  tps: number;
  demoId?: string;
  roundNumber?: number;
  steamId?: number;
}

/** Util kinds toggled on the aggregated habits overlay. */
export type HabitsNadeKind = "smoke" | "molotov" | "flash" | "he";

export type HabitsNadeFilter = Record<HabitsNadeKind, boolean>;

export const DEFAULT_HABITS_NADE_FILTER: HabitsNadeFilter = {
  smoke: true,
  molotov: true,
  flash: true,
  he: true,
};

export function habitsNadeVisible(kind: GrenadeKind, filter: HabitsNadeFilter): boolean {
  if (kind === "decoy") return false;
  if (kind === "incendiary") return filter.molotov;
  return filter[kind as HabitsNadeKind] ?? false;
}

export function filterHabitsNades(nades: HabitsNade[], filter: HabitsNadeFilter): HabitsNade[] {
  return nades.filter((nade) => habitsNadeVisible(nade.kind, filter));
}

export interface SeriesOverlay {
  trails: HabitsTrail[];
  /** Aggregated Overall path tree (heatmap replacement). */
  branches: PathBranch[];
  /** Knobs used to build `branches` (playhead clip must reuse these). */
  branchOptions: PathBranchOptions;
  nades: HabitsNade[];
  roundCount: number;
  /** Max freeze-relative seconds across matched rounds (full round length). */
  windowSec: number;
}

/** Seconds from freeze end through round end for one tagged round. */
export function bucketWindowSecForTag(replay: Replay, tag: RoundTag): number {
  const round = replay.rounds.find((r) => r.number === tag.roundNumber);
  if (!round) return SERIES_HABITS_WINDOW_SECONDS;
  const tps = tickRate(replay);
  const freeze = tag.freezeEndTick;
  if (round.end_tick <= freeze) return SERIES_HABITS_WINDOW_MIN_SECONDS;
  return Math.max(SERIES_HABITS_WINDOW_MIN_SECONDS, (round.end_tick - freeze) / tps);
}

/** Longest freeze-relative span among rounds in a habits bucket. */
export function bucketWindowSecForFilter(series: DemoSeries, filter: SeriesFilter): number {
  let max = SERIES_HABITS_WINDOW_MIN_SECONDS;
  for (const demo of series.demos) {
    const tags = series.tagsByDemo.get(demo.id) ?? [];
    for (const tag of matchingTags(tags, filter)) {
      max = Math.max(max, bucketWindowSecForTag(demo.replay, tag));
    }
  }
  return max;
}

export function playerDeathInRound(
  replay: Replay,
  player: number,
  round: Round,
  fromTick: number,
  untilTick: number,
): Kill | null {
  let best: Kill | null = null;
  for (const k of replay.kills) {
    if (k.victim !== player) continue;
    if (k.tick < fromTick || k.tick > untilTick) continue;
    if (k.tick < round.start_tick || k.tick > round.end_tick) continue;
    if (!best || k.tick < best.tick) best = k;
  }
  return best;
}

export function clampSeriesTrailWindowSec(value: number): number {
  if (!Number.isFinite(value)) return SERIES_HABITS_WINDOW_SECONDS;
  return Math.min(
    SERIES_HABITS_WINDOW_MAX_SECONDS,
    Math.max(SERIES_HABITS_WINDOW_MIN_SECONDS, Math.round(value)),
  );
}

/** One-time localStorage read before IndexedDB settings own this field. */
export function loadHabitsTrailWindowSec(): number {
  try {
    const raw = localStorage.getItem(SERIES_TRAIL_WINDOW_STORAGE_KEY);
    if (raw == null) return SERIES_HABITS_WINDOW_SECONDS;
    return clampSeriesTrailWindowSec(Number(raw));
  } catch {
    return SERIES_HABITS_WINDOW_SECONDS;
  }
}

function playerOnFocalTeam(
  replay: Replay,
  player: number,
  tick: number,
  focal: ReadonlySet<string>,
): boolean {
  const team = playerTeamNameAt(replay, player, tick);
  return Boolean(team && focal.has(team));
}

function focalSidePlayersAtFreeze(
  replay: Replay,
  tag: RoundTag,
  focal: ReadonlySet<string>,
): number[] {
  const wantCt = tag.sideForFocal === "CT";
  const players = samplePlayers(replay, tag.freezeEndTick);
  return players
    .filter((p) => p.present && p.ct === wantCt)
    .map((p) => p.index)
    .filter((player) => playerOnFocalTeam(replay, player, tag.freezeEndTick, focal));
}

/**
 * Focal-team players on the selected habits side/buy.
 * Same org as the team picker (`focalTeamNames`), not every pawn on that side.
 */
export function overlayRoster(
  series: DemoSeries,
  filter: SeriesFilter,
): { key: string; name: string }[] {
  const focal = new Set(series.focalTeamNames);
  const byKey = new Map<string, string>();
  for (const demo of series.demos) {
    const tags = series.tagsByDemo.get(demo.id) ?? [];
    for (const tag of matchingTags(tags, filter)) {
      for (const player of focalSidePlayersAtFreeze(demo.replay, tag, focal)) {
        const key = playerIdentityKey(demo.replay, player);
        if (byKey.has(key)) continue;
        byKey.set(key, demo.replay.players[player]?.name ?? "?");
      }
    }
  }
  return [...byKey.entries()]
    .map(([key, name]) => ({ key, name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function throwerOnFocalTeam(
  replay: Replay,
  tag: RoundTag,
  thrower: number,
  focal: ReadonlySet<string>,
): boolean {
  if (thrower < 0) return false;
  const wantCt = tag.sideForFocal === "CT";
  const snap = samplePlayer(replay, thrower, tag.freezeEndTick);
  if (!snap?.present || snap.ct !== wantCt) return false;
  return playerOnFocalTeam(replay, thrower, tag.freezeEndTick, focal);
}

/** Inclusive last tick to sample: this round only, never the next freeze/spawn. */
export function trailStopTick(replay: Replay, round: Round, windowUntil: number): number {
  let stop = Math.min(windowUntil, round.end_tick);
  for (const other of replay.rounds) {
    if (other.start_tick <= round.start_tick) continue;
    const lastBeforeNext = other.start_tick - 1;
    if (lastBeforeNext < stop) stop = lastBeforeNext;
  }
  return stop;
}

export function sampleForwardTrail(
  replay: Replay,
  player: number,
  fromTick: number,
  untilTick: number,
): HabitsTrailPoint[] {
  const buf = replay.ticks;
  const pc = buf.playerCount;
  if (pc === 0 || player < 0 || player >= pc) return [];
  const out: HabitsTrailPoint[] = [];
  for (let f = 0; f < buf.frameCount; f++) {
    const t = buf.ticks[f];
    if (t < fromTick || t > untilTick) continue;
    const i = f * pc + player;
    if ((buf.flags[i] & FLAG_PRESENT) === 0) continue;
    out.push({
      x: buf.x[i],
      y: buf.y[i],
      z: buf.z[i],
      tick: t,
      yaw: buf.yaw[i],
    });
  }
  return out;
}

export function overlayFromTrails(
  trails: HabitsTrail[],
  nades: HabitsNade[],
  roundCount: number,
  windowSec: number,
  branchOptions?: Partial<PathBranchOptions>,
): SeriesOverlay {
  const options = clampPathBranchOptions(branchOptions);
  return {
    trails,
    branches: buildPathBranches(trails, options),
    branchOptions: options,
    nades,
    roundCount,
    windowSec,
  };
}

function habitsNadesInTaggedRound(
  replay: Replay,
  tag: RoundTag,
  windowSeconds: number,
  playerKey: string | null,
  demoId: string,
  focal: ReadonlySet<string>,
): HabitsNade[] {
  const tps = tickRate(replay);
  const until = tag.freezeEndTick + Math.round(tps * windowSeconds);
  const round = replay.rounds.find((r) => r.number === tag.roundNumber);
  if (!round) return [];

  const out: HabitsNade[] = [];
  for (const g of replay.grenades) {
    if (g.start_tick < tag.freezeEndTick || g.start_tick > until) continue;
    if (
      g.start_tick < round.start_tick ||
      g.start_tick > grenadeRoundLastTick(replay.rounds, round)
    ) {
      continue;
    }
    if (inKnifeRound(replay, g.start_tick)) continue;
    if (!throwerOnFocalTeam(replay, tag, g.thrower, focal)) continue;
    if (playerKey != null && playerIdentityKey(replay, g.thrower) !== playerKey) continue;
    if (g.points.length === 0) continue;
    out.push({
      kind: g.kind,
      color: NADE_COLORS[g.kind] ?? "#fff",
      grenade: g,
      freezeEndTick: tag.freezeEndTick,
      roundEndTick: round.end_tick,
      tps,
      demoId,
      roundNumber: tag.roundNumber,
      steamId: replay.players[g.thrower]?.steam_id ?? 0,
    });
  }
  return out;
}

/** Freeze-relative tick for habits overlay nade rendering at a playhead. */
export function habitsNadeViewTick(nade: HabitsNade, playSec: number): number {
  return nade.freezeEndTick + Math.round(nade.tps * playSec);
}

function lerpNumber(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Shortest-path lerp on CS2 eye yaw (degrees). Same unwrap as replay `samplePlayer`. */
function lerpYaw(a: number, b: number, t: number): number {
  let delta = b - a;
  while (delta > 180) delta -= 360;
  while (delta < -180) delta += 360;
  return a + delta * t;
}

/** Fractional freeze-relative tick. Tutorial `tickStride` 6 is ~10 Hz; the playhead is not. */
export function habitsPlayheadTick(jumpTick: number, tps: number, playSec: number): number {
  return jumpTick + tps * playSec;
}

function interpolateHabitsPoint(
  from: HabitsTrailPoint,
  to: HabitsTrailPoint,
  untilTick: number,
): HabitsTrailPoint {
  const span = to.tick - from.tick;
  const t = span === 0 ? 0 : (untilTick - from.tick) / span;
  return {
    x: lerpNumber(from.x, to.x, t),
    y: lerpNumber(from.y, to.y, t),
    z: lerpNumber(from.z, to.z, t),
    tick: untilTick,
    yaw: lerpYaw(from.yaw, to.yaw, t),
  };
}

/**
 * Samples at or before `untilTick`, plus a lerped head when the playhead sits
 * between sparse stride snapshots. One-point freeze heads stay put; nothing is
 * invented past the last sample (death / trail end).
 */
export function clipHabitsTrailPoints(
  points: HabitsTrailPoint[],
  untilTick: number,
): HabitsTrailPoint[] {
  if (points.length === 0) return [];
  let lastAtOrBefore = -1;
  for (let i = 0; i < points.length; i++) {
    if (points[i].tick <= untilTick) lastAtOrBefore = i;
    else break;
  }
  if (lastAtOrBefore < 0) return [points[0]];
  const kept = points.slice(0, lastAtOrBefore + 1);
  const last = points[lastAtOrBefore];
  const next = points[lastAtOrBefore + 1];
  if (!next || last.tick === untilTick) return kept;
  return [...kept, interpolateHabitsPoint(last, next, untilTick)];
}

/** Freeze-relative player paths and util arcs for one habits filter bucket. */
export function buildSeriesOverlay(
  series: DemoSeries,
  filter: SeriesFilter,
  playerKey: string | null = null,
  windowSeconds?: number,
  branchOptions?: Partial<PathBranchOptions>,
): SeriesOverlay {
  const windowSec = windowSeconds ?? bucketWindowSecForFilter(series, filter);
  const trails: HabitsTrail[] = [];
  const nades: HabitsNade[] = [];
  const steamTints = new Map<string, string>();
  const focal = new Set(series.focalTeamNames);
  let roundCount = 0;

  for (const demo of series.demos) {
    const tags = series.tagsByDemo.get(demo.id) ?? [];
    const matched = matchingTags(tags, filter);
    const tps = tickRate(demo.replay);

    for (const tag of matched) {
      roundCount += 1;
      const round = demo.replay.rounds.find((r) => r.number === tag.roundNumber);
      if (!round) continue;
      const until = tag.freezeEndTick + Math.round(tps * windowSec);
      nades.push(
        ...habitsNadesInTaggedRound(demo.replay, tag, windowSec, playerKey, demo.id, focal),
      );
      for (const player of focalSidePlayersAtFreeze(demo.replay, tag, focal)) {
        const meta = demo.replay.players[player];
        const key = playerIdentityKey(demo.replay, player);
        if (playerKey != null && key !== playerKey) continue;
        const sid = meta?.steam_id ?? 0;
        const stop = trailStopTick(demo.replay, round, until);
        const death = playerDeathInRound(demo.replay, player, round, tag.freezeEndTick, stop);
        const trailUntil = death ? Math.min(death.tick, stop) : stop;
        const points = sampleForwardTrail(demo.replay, player, tag.freezeEndTick, trailUntil);
        const deathAt = death ? { x: death.x, y: death.y } : null;
        const deathTick = death ? death.tick : null;
        const last = points.at(-1);
        const survivedAt = death || !last ? null : { x: last.x, y: last.y };
        const survivedTick = death || !last ? null : round.end_tick;
        if (points.length < 2 && !deathAt) continue;
        trails.push({
          demoId: demo.id,
          roundNumber: tag.roundNumber,
          jumpTick: tag.freezeEndTick,
          tps,
          steamId: sid,
          playerName: meta?.name ?? "?",
          color: steamColor(sid, steamTints),
          points,
          deathAt,
          deathTick,
          survivedAt,
          survivedTick,
        });
      }
    }
  }

  return overlayFromTrails(trails, nades, roundCount, windowSec, branchOptions);
}

function clipTrailsForPlaySec(trails: HabitsTrail[], playSec: number): HabitsTrail[] {
  const out: HabitsTrail[] = [];
  for (const trail of trails) {
    const until = habitsPlayheadTick(trail.jumpTick, trail.tps, playSec);
    const points = clipHabitsTrailPoints(trail.points, until);
    const showDeath = trail.deathAt != null && trail.deathTick != null && trail.deathTick <= until;
    const showSurvived =
      !showDeath &&
      trail.survivedAt != null &&
      trail.survivedTick != null &&
      trail.survivedTick <= until;
    // Keep a freeze-only head so arrows exist at playSec 0 (one sampled tick).
    if (points.length < 1 && !showDeath) continue;
    out.push({
      ...trail,
      points,
      deathAt: showDeath ? trail.deathAt : null,
      deathTick: showDeath ? trail.deathTick : null,
      survivedAt: showSurvived ? trail.survivedAt : null,
      survivedTick: showSurvived ? trail.survivedTick : null,
    });
  }
  return out;
}

function clipNadesForPlaySec(nades: HabitsNade[], playSec: number): HabitsNade[] {
  return nades.filter((nade) => {
    const until = nade.freezeEndTick + Math.round(nade.tps * playSec);
    return nade.grenade.start_tick <= until;
  });
}

/** Visible slice of a full-window overlay at a freeze-relative playhead. */
export function overlayAtPlaySec(overlay: SeriesOverlay, playSec: number): SeriesOverlay {
  const trails = clipTrailsForPlaySec(overlay.trails, playSec);
  return overlayFromTrails(
    trails,
    clipNadesForPlaySec(overlay.nades, playSec),
    overlay.roundCount,
    overlay.windowSec,
    overlay.branchOptions,
  );
}

/** Screen-space hit test for jumping into a matched round from the habits overlay. */
export function habitsTrailAtScreen(
  overlay: SeriesOverlay,
  display: SeriesOverlayDisplay,
  screenX: number,
  screenY: number,
  toScreen: (x: number, y: number) => { x: number; y: number },
  radiusPx = 14,
  playSec?: number,
): HabitsTrail | null {
  if (display !== "trails") return null;
  const visible = playSec != null ? overlayAtPlaySec(overlay, playSec) : overlay;
  const r2 = radiusPx * radiusPx;
  let best: { trail: HabitsTrail; d2: number } | null = null;
  for (const trail of visible.trails) {
    for (const pt of trail.points) {
      const s = toScreen(pt.x, pt.y);
      const dx = s.x - screenX;
      const dy = s.y - screenY;
      const d2 = dx * dx + dy * dy;
      if (d2 <= r2 && (!best || d2 < best.d2)) best = { trail, d2 };
    }
  }
  return best?.trail ?? null;
}

/** Tick to land on when jumping from a habits arrow (head of the visible path). */
export function habitsArrowJumpTick(trail: HabitsTrail): number {
  return trail.points.at(-1)?.tick ?? trail.jumpTick;
}

/** Head-of-path hit test for habits player arrows (double-click to jump). */
export function habitsArrowAtScreen(
  overlay: SeriesOverlay,
  showArrows: boolean,
  screenX: number,
  screenY: number,
  toScreen: (x: number, y: number) => { x: number; y: number },
  radiusPx = 16,
  playSec?: number,
): HabitsTrail | null {
  if (!showArrows) return null;
  const visible = playSec != null ? overlayAtPlaySec(overlay, playSec) : overlay;
  const r2 = radiusPx * radiusPx;
  let best: { trail: HabitsTrail; d2: number } | null = null;
  for (const trail of visible.trails) {
    const head = trail.points.at(-1);
    if (!head) continue;
    const s = toScreen(head.x, head.y);
    const dx = s.x - screenX;
    const dy = s.y - screenY;
    const d2 = dx * dx + dy * dy;
    if (d2 <= r2 && (!best || d2 < best.d2)) best = { trail, d2 };
  }
  return best?.trail ?? null;
}
