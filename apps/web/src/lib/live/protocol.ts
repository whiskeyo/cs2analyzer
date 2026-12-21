export interface LivePlayback {
  round: number;
  tick: number;
  playing: boolean;
  speed: number;
}

export interface LiveParticipant {
  connection_id: string;
  steam_id: string | null;
  display_name: string;
  host: boolean;
}

export interface LivePing {
  x: number;
  y: number;
  at: number;
}

export type LiveDrawing = Record<string, unknown>;

export type ServerEvent =
  | {
      kind: "room_snapshot";
      playback: LivePlayback;
      drawings: LiveDrawing[];
      drawing_round: number;
      pings: LivePing[];
      participants: LiveParticipant[];
    }
  | ({ kind: "playback" } & LivePlayback)
  | { kind: "drawings"; round: number; drawings: LiveDrawing[] }
  | { kind: "drawings_cleared"; round: number }
  | { kind: "ping"; ping: LivePing }
  | { kind: "participant_joined"; participant: LiveParticipant }
  | { kind: "participant_left"; connection_id: string }
  | { kind: "room_closed"; reason: string };

export type ClientMessage =
  | ({ kind: "playback" } & LivePlayback)
  | { kind: "drawings"; round: number; drawings: LiveDrawing[] }
  | { kind: "clear_drawings"; round: number }
  | { kind: "ping"; ping: LivePing };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asPlayback(value: Record<string, unknown>): LivePlayback | null {
  if (
    typeof value.round !== "number" ||
    typeof value.tick !== "number" ||
    typeof value.playing !== "boolean" ||
    typeof value.speed !== "number"
  ) {
    return null;
  }
  return {
    round: value.round,
    tick: value.tick,
    playing: value.playing,
    speed: value.speed,
  };
}

function asParticipant(value: unknown): LiveParticipant | null {
  if (!isRecord(value)) return null;
  if (typeof value.connection_id !== "string" || typeof value.display_name !== "string") {
    return null;
  }
  return {
    connection_id: value.connection_id,
    steam_id: typeof value.steam_id === "string" ? value.steam_id : null,
    display_name: value.display_name,
    host: value.host === true,
  };
}

function asPing(value: unknown): LivePing | null {
  if (!isRecord(value)) return null;
  if (typeof value.x !== "number" || typeof value.y !== "number") return null;
  return {
    x: value.x,
    y: value.y,
    at: typeof value.at === "number" ? value.at : Date.now(),
  };
}

function asDrawings(value: unknown): LiveDrawing[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isRecord);
}

/** Parse one WebSocket text frame from the room. Unknown kinds are ignored. */
export function parseServerEvent(raw: string): ServerEvent | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
  if (!isRecord(parsed) || typeof parsed.kind !== "string") return null;
  switch (parsed.kind) {
    case "room_snapshot": {
      const playback = isRecord(parsed.playback) ? asPlayback(parsed.playback) : null;
      if (!playback) return null;
      const participants = Array.isArray(parsed.participants)
        ? parsed.participants.map(asParticipant).filter((item) => item != null)
        : [];
      const pings = Array.isArray(parsed.pings)
        ? parsed.pings.map(asPing).filter((item) => item != null)
        : [];
      return {
        kind: "room_snapshot",
        playback,
        drawings: asDrawings(parsed.drawings),
        drawing_round: typeof parsed.drawing_round === "number" ? parsed.drawing_round : 0,
        pings,
        participants,
      };
    }
    case "playback": {
      const playback = asPlayback(parsed);
      return playback ? { kind: "playback", ...playback } : null;
    }
    case "drawings":
      return {
        kind: "drawings",
        round: typeof parsed.round === "number" ? parsed.round : 0,
        drawings: asDrawings(parsed.drawings),
      };
    case "drawings_cleared":
      return {
        kind: "drawings_cleared",
        round: typeof parsed.round === "number" ? parsed.round : 0,
      };
    case "ping": {
      const ping = asPing(parsed.ping);
      return ping ? { kind: "ping", ping } : null;
    }
    case "participant_joined": {
      const participant = asParticipant(parsed.participant);
      return participant ? { kind: "participant_joined", participant } : null;
    }
    case "participant_left":
      return typeof parsed.connection_id === "string"
        ? { kind: "participant_left", connection_id: parsed.connection_id }
        : null;
    case "room_closed":
      return {
        kind: "room_closed",
        reason: typeof parsed.reason === "string" ? parsed.reason : "closed",
      };
    default:
      return null;
  }
}
