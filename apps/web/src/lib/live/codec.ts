/**
 * Serialize a parsed Replay for a live room.
 *
 * Tick buffers are TypedArrays. `JSON.stringify` turns those into objects with
 * numeric keys, so the payload stores plain number arrays and restores the
 * TypedArrays after gzip. The compressed bytes stay in backend RAM; this module
 * never writes a `.dem` or a parsed payload to disk.
 */

import { decodeList, decodeObject, PayloadError } from "@/lib/parse/decode";
import type {
  Blind,
  BombEvent,
  BuyEvent,
  ControllerDump,
  GrenadeThrow,
  Hurt,
  Kill,
  MatchHeader,
  MatchInfo,
  Player,
  Replay,
  Round,
  RoundScoreboard,
  Shot,
  TickBuffers,
} from "@/lib/replay/replayTypes";
import { ticksFromArrays } from "@/lib/tutorial/hydrateCore";

const GZIP_MAGIC_0 = 0x1f;
const GZIP_MAGIC_1 = 0x8b;

interface TickJson {
  frameCount: number;
  playerCount: number;
  ticks: number[];
  x: number[];
  y: number[];
  z: number[];
  yaw: number[];
  health: number[];
  armor: number[];
  flags: number[];
  money: number[];
  equip: number[];
  gear: number[];
  primary: number[];
  secondary: number[];
  active: number[];
  clip: number[];
  reserve: number[];
}

interface ReplayJson {
  header: MatchHeader;
  players: Player[];
  rounds: Round[];
  grenades: GrenadeThrow[];
  shots: Shot[];
  kills: Kill[];
  hurts: Hurt[];
  blinds: Blind[];
  bombEvents: BombEvent[];
  buyEvents: BuyEvent[];
  ticks: TickJson;
  controllerDump?: ControllerDump[];
  roundScoreboard?: RoundScoreboard[];
  match_info?: MatchInfo;
}

function numbers(values: ArrayLike<number>): number[] {
  return Array.from(values);
}

function ticksToJson(ticks: TickBuffers): TickJson {
  return {
    frameCount: ticks.frameCount,
    playerCount: ticks.playerCount,
    ticks: numbers(ticks.ticks),
    x: numbers(ticks.x),
    y: numbers(ticks.y),
    z: numbers(ticks.z),
    yaw: numbers(ticks.yaw),
    health: numbers(ticks.health),
    armor: numbers(ticks.armor),
    flags: numbers(ticks.flags),
    money: numbers(ticks.money),
    equip: numbers(ticks.equip),
    gear: numbers(ticks.gear),
    primary: numbers(ticks.primary),
    secondary: numbers(ticks.secondary),
    active: numbers(ticks.active),
    clip: numbers(ticks.clip),
    reserve: numbers(ticks.reserve),
  };
}

/** JSON text for one parsed replay, with tick buffers as number arrays. */
export function serializeReplay(replay: Replay): string {
  const body: ReplayJson = {
    header: replay.header,
    players: replay.players,
    rounds: replay.rounds,
    grenades: replay.grenades,
    shots: replay.shots,
    kills: replay.kills,
    hurts: replay.hurts,
    blinds: replay.blinds,
    bombEvents: replay.bombEvents,
    buyEvents: replay.buyEvents,
    ticks: ticksToJson(replay.ticks),
  };
  if (replay.controllerDump) body.controllerDump = replay.controllerDump;
  if (replay.roundScoreboard) body.roundScoreboard = replay.roundScoreboard;
  if (replay.match_info) body.match_info = replay.match_info;
  return JSON.stringify(body);
}

function asTickJson(value: unknown): TickJson {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new PayloadError('Live payload is missing "ticks".');
  }
  const ticks = value as Record<string, unknown>;
  if (typeof ticks.frameCount !== "number" || typeof ticks.playerCount !== "number") {
    throw new PayloadError('Live payload "ticks" is missing frameCount or playerCount.');
  }
  const keys = [
    "ticks",
    "x",
    "y",
    "z",
    "yaw",
    "health",
    "armor",
    "flags",
    "money",
    "equip",
    "gear",
    "primary",
    "secondary",
    "active",
    "clip",
    "reserve",
  ] as const;
  for (const key of keys) {
    if (!Array.isArray(ticks[key])) {
      throw new PayloadError(`Live payload "ticks.${key}" is not an array.`);
    }
  }
  return ticks as unknown as TickJson;
}

/** Rebuild a Replay from the JSON produced by `serializeReplay`. */
export function deserializeReplay(json: string): Replay {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json) as unknown;
  } catch {
    throw new PayloadError("Live payload is not valid JSON.");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new PayloadError("Live payload must be a JSON object.");
  }
  const body = parsed as Record<string, unknown>;
  const replay: Replay = {
    header: decodeObject<MatchHeader>("header", JSON.stringify(body.header)),
    players: decodeList<Player>("players", JSON.stringify(body.players)),
    rounds: decodeList<Round>("rounds", JSON.stringify(body.rounds)),
    grenades: decodeList<GrenadeThrow>("grenades", JSON.stringify(body.grenades)),
    shots: decodeList<Shot>("shots", JSON.stringify(body.shots)),
    kills: decodeList<Kill>("kills", JSON.stringify(body.kills)),
    hurts: decodeList<Hurt>("hurts", JSON.stringify(body.hurts)),
    blinds: decodeList<Blind>("blinds", JSON.stringify(body.blinds)),
    bombEvents: decodeList<BombEvent>("bombEvents", JSON.stringify(body.bombEvents)),
    buyEvents: decodeList<BuyEvent>("buyEvents", JSON.stringify(body.buyEvents)),
    ticks: ticksFromArrays(asTickJson(body.ticks)),
  };
  if (body.controllerDump !== undefined) {
    replay.controllerDump = decodeList<ControllerDump>(
      "controllerDump",
      JSON.stringify(body.controllerDump),
    );
  }
  if (body.roundScoreboard !== undefined) {
    replay.roundScoreboard = decodeList<RoundScoreboard>(
      "roundScoreboard",
      JSON.stringify(body.roundScoreboard),
    );
  }
  if (body.match_info !== undefined) {
    replay.match_info = decodeObject<MatchInfo>("matchInfo", JSON.stringify(body.match_info));
  }
  return replay;
}

function ownedBytes(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy;
}

async function readStream(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function isGzip(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && bytes[0] === GZIP_MAGIC_0 && bytes[1] === GZIP_MAGIC_1;
}

/** Gzip the serialized replay. Falls back to raw UTF-8 JSON when CompressionStream is missing. */
export async function compressReplay(replay: Replay): Promise<Uint8Array> {
  const json = serializeReplay(replay);
  const raw = new TextEncoder().encode(json);
  if (typeof CompressionStream !== "function") return raw;
  const stream = new Blob([ownedBytes(raw)]).stream().pipeThrough(new CompressionStream("gzip"));
  return readStream(stream);
}

/** Undo `compressReplay`. Accepts gzip bytes or the raw JSON fallback. */
export async function decompressReplay(bytes: Uint8Array): Promise<Replay> {
  let jsonBytes = bytes;
  if (isGzip(bytes)) {
    if (typeof DecompressionStream !== "function") {
      throw new PayloadError("This browser cannot decompress the live demo payload.");
    }
    const stream = new Blob([ownedBytes(bytes)])
      .stream()
      .pipeThrough(new DecompressionStream("gzip"));
    jsonBytes = await readStream(stream);
  }
  return deserializeReplay(new TextDecoder().decode(jsonBytes));
}
