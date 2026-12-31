import { regulationHalfRosters } from "@/lib/match/pistol";
import { roundKindForSide, type RoundKind } from "@/lib/parse/roundTags";
import { samplePlayers } from "@/lib/replay/sample";
import type { Replay, Side } from "@/lib/replay/replayTypes";
import { tickRate } from "@/lib/shared/constants";
import type { PathBranchOptions } from "./pathBranches";
import {
  overlayFromTrails,
  playerDeathInRound,
  sampleForwardTrail,
  trailStopTick,
  type HabitsTrail,
  type SeriesOverlay,
} from "./seriesOverlay";
import { steamColor } from "./seriesSteamColor";

export interface ReplayOverlayFilter {
  side: Side;
  kind?: RoundKind | "all";
  player?: number | null;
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

function roundWindowSec(replay: Replay, freeze: number, endTick: number): number {
  const tps = tickRate(replay);
  if (endTick <= freeze) return 0;
  return (endTick - freeze) / tps;
}

/**
 * Freeze-to-end player runs for one demo. Each matching round is one scoped
 * run per selected player (or every pawn on the chosen side).
 */
export function buildReplayOverlay(
  replay: Replay,
  filter: ReplayOverlayFilter,
  branchOptions?: Partial<PathBranchOptions>,
): SeriesOverlay {
  const trails: HabitsTrail[] = [];
  const steamTints = new Map<string, string>();
  const kind = filter.kind && filter.kind !== "all" ? filter.kind : null;
  const playerFilter = filter.player ?? null;
  const halfRosters = kind ? regulationHalfRosters(replay) : null;
  const tps = tickRate(replay);
  let roundCount = 0;
  let windowSec = 0;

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
    windowSec = Math.max(windowSec, roundWindowSec(replay, freeze, round.end_tick));
    const stop = trailStopTick(replay, round, round.end_tick);
    for (const player of players) {
      const meta = replay.players[player];
      const death = playerDeathInRound(replay, player, round, freeze, stop);
      const trailUntil = death ? Math.min(death.tick, stop) : stop;
      const points = sampleForwardTrail(replay, player, freeze, trailUntil);
      const deathAt = death ? { x: death.x, y: death.y } : null;
      const deathTick = death ? death.tick : null;
      const last = points.at(-1);
      const survivedAt = death || !last ? null : { x: last.x, y: last.y };
      const survivedTick = death || !last ? null : round.end_tick;
      if (points.length < 2 && !deathAt) continue;
      const sid = meta?.steam_id ?? 0;
      trails.push({
        demoId: "replay",
        roundNumber: round.number,
        jumpTick: freeze,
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

  return overlayFromTrails(trails, [], roundCount, windowSec, branchOptions);
}
