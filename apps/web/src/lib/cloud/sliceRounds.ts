import type { Replay, Round, TickBuffers } from "@/lib/replay/replayTypes";

function roundEnd(round: Round): number {
  return round.playback_end_tick && round.playback_end_tick > 0
    ? round.playback_end_tick
    : round.end_tick;
}

function inSelectedRounds(tick: number, rounds: Round[]): boolean {
  return rounds.some((round) => tick >= round.start_tick && tick <= roundEnd(round));
}

function sliceTicks(ticks: TickBuffers, rounds: Round[]): TickBuffers {
  const keep: number[] = [];
  for (let frame = 0; frame < ticks.frameCount; frame += 1) {
    const tick = ticks.ticks[frame] ?? 0;
    if (inSelectedRounds(tick, rounds)) keep.push(frame);
  }
  const playerCount = ticks.playerCount;
  const frameCount = keep.length;
  const next: TickBuffers = {
    frameCount,
    playerCount,
    ticks: new Uint32Array(frameCount),
    x: new Float32Array(frameCount * playerCount),
    y: new Float32Array(frameCount * playerCount),
    z: new Float32Array(frameCount * playerCount),
    yaw: new Float32Array(frameCount * playerCount),
    health: new Uint8Array(frameCount * playerCount),
    armor: new Uint8Array(frameCount * playerCount),
    flags: new Uint8Array(frameCount * playerCount),
    money: new Uint16Array(frameCount * playerCount),
    equip: new Uint16Array(frameCount * playerCount),
    gear: new Uint16Array(frameCount * playerCount),
    primary: new Uint8Array(frameCount * playerCount),
    secondary: new Uint8Array(frameCount * playerCount),
    active: new Uint8Array(frameCount * playerCount),
    clip: new Uint8Array(frameCount * playerCount),
    reserve: new Uint16Array(frameCount * playerCount),
  };
  keep.forEach((frame, index) => {
    next.ticks[index] = ticks.ticks[frame] ?? 0;
    for (let player = 0; player < playerCount; player += 1) {
      const from = frame * playerCount + player;
      const to = index * playerCount + player;
      next.x[to] = ticks.x[from] ?? 0;
      next.y[to] = ticks.y[from] ?? 0;
      next.z[to] = ticks.z[from] ?? 0;
      next.yaw[to] = ticks.yaw[from] ?? 0;
      next.health[to] = ticks.health[from] ?? 0;
      next.armor[to] = ticks.armor[from] ?? 0;
      next.flags[to] = ticks.flags[from] ?? 0;
      next.money[to] = ticks.money[from] ?? 0;
      next.equip[to] = ticks.equip[from] ?? 0;
      next.gear[to] = ticks.gear[from] ?? 0;
      next.primary[to] = ticks.primary[from] ?? 0;
      next.secondary[to] = ticks.secondary[from] ?? 0;
      next.active[to] = ticks.active[from] ?? 0;
      next.clip[to] = ticks.clip[from] ?? 0;
      next.reserve[to] = ticks.reserve[from] ?? 0;
    }
  });
  return next;
}

/** Keep match metadata and only the chosen rounds' ticks and events. */
export function sliceReplayRounds(replay: Replay, roundNumbers: number[]): Replay {
  const wanted = new Set(roundNumbers);
  const rounds = replay.rounds.filter((round) => wanted.has(round.number));
  const ticks = sliceTicks(replay.ticks, rounds);
  const lastTick = ticks.ticks[ticks.frameCount - 1] ?? 0;
  const sliced: Replay = {
    header: {
      ...replay.header,
      playback_ticks: lastTick,
    },
    players: replay.players,
    rounds,
    grenades: replay.grenades.filter((item) => inSelectedRounds(item.start_tick, rounds)),
    shots: replay.shots.filter((item) => inSelectedRounds(item.tick, rounds)),
    kills: replay.kills.filter((item) => inSelectedRounds(item.tick, rounds)),
    hurts: replay.hurts.filter((item) => inSelectedRounds(item.tick, rounds)),
    blinds: replay.blinds.filter((item) => inSelectedRounds(item.tick, rounds)),
    bombEvents: replay.bombEvents.filter((item) => inSelectedRounds(item.tick, rounds)),
    buyEvents: replay.buyEvents.filter((item) => inSelectedRounds(item.tick, rounds)),
    ticks,
  };
  if (replay.controllerDump) {
    sliced.controllerDump = replay.controllerDump.filter((item) =>
      inSelectedRounds(item.tick, rounds),
    );
  }
  if (replay.roundScoreboard) {
    sliced.roundScoreboard = replay.roundScoreboard.filter((item) => wanted.has(item.round));
  }
  if (replay.match_info) sliced.match_info = replay.match_info;
  return sliced;
}
