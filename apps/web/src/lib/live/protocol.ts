export interface LivePlayback {
  round: number;
  tick: number;
  playing: boolean;
  speed: number;
}

export interface LiveParticipant {
  connection_id: string;
  steam_id: string | null;
  displayName: string;
  avatarUrl: string | null;
  isHost: boolean;
}

export interface LivePing {
  x: number;
  y: number;
  at: number;
}

export interface LiveChatMessage {
  id: string;
  connection_id: string;
  displayName: string;
  avatarUrl: string | null;
  isHost: boolean;
  text: string;
  sentAt: number;
  round: number | null;
  tick: number | null;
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
      chat: LiveChatMessage[];
    }
  | ({ kind: "playback" } & LivePlayback)
  | { kind: "drawings"; round: number; drawings: LiveDrawing[] }
  | { kind: "drawings_cleared"; round: number }
  | { kind: "ping"; ping: LivePing }
  | { kind: "participant_joined"; participant: LiveParticipant }
  | { kind: "participant_left"; connection_id: string; participant: LiveParticipant | null }
  | { kind: "chat_message"; message: LiveChatMessage }
  | { kind: "room_closed"; reason: string };

export type ClientMessage =
  | ({ kind: "playback" } & LivePlayback)
  | { kind: "drawings"; round: number; drawings: LiveDrawing[] }
  | { kind: "clear_drawings"; round: number }
  | { kind: "ping"; ping: LivePing }
  | {
      kind: "chat_message";
      text: string;
      round: number | null;
      tick: number | null;
    };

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
  const displayName =
    typeof value.displayName === "string"
      ? value.displayName
      : typeof value.display_name === "string"
        ? value.display_name
        : null;
  if (typeof value.connection_id !== "string" || displayName == null) {
    return null;
  }
  const avatarUrl =
    typeof value.avatarUrl === "string"
      ? value.avatarUrl
      : typeof value.avatar_url === "string"
        ? value.avatar_url
        : null;
  return {
    connection_id: value.connection_id,
    steam_id: typeof value.steam_id === "string" ? value.steam_id : null,
    displayName,
    avatarUrl,
    isHost: value.isHost === true || value.host === true,
  };
}

function asChat(value: unknown): LiveChatMessage | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== "string" || typeof value.connection_id !== "string") return null;
  if (typeof value.displayName !== "string" || typeof value.text !== "string") return null;
  if (typeof value.sentAt !== "number") return null;
  return {
    id: value.id,
    connection_id: value.connection_id,
    displayName: value.displayName,
    avatarUrl: typeof value.avatarUrl === "string" ? value.avatarUrl : null,
    isHost: value.isHost === true,
    text: value.text,
    sentAt: value.sentAt,
    round: typeof value.round === "number" ? value.round : null,
    tick: typeof value.tick === "number" ? value.tick : null,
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
      const chat = Array.isArray(parsed.chat)
        ? parsed.chat.map(asChat).filter((item) => item != null)
        : [];
      return {
        kind: "room_snapshot",
        playback,
        drawings: asDrawings(parsed.drawings),
        drawing_round: typeof parsed.drawing_round === "number" ? parsed.drawing_round : 0,
        pings,
        participants,
        chat,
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
        ? {
            kind: "participant_left",
            connection_id: parsed.connection_id,
            participant: asParticipant(parsed.participant),
          }
        : null;
    case "chat_message": {
      const message = asChat(parsed.message);
      return message ? { kind: "chat_message", message } : null;
    }
    case "room_closed":
      return {
        kind: "room_closed",
        reason: typeof parsed.reason === "string" ? parsed.reason : "closed",
      };
    default:
      return null;
  }
}
