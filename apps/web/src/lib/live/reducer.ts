import type {
  LiveChatMessage,
  LiveDrawing,
  LiveParticipant,
  LivePing,
  LivePlayback,
  ServerEvent,
} from "./protocol";
import { LIVE_MAX_CHAT_MESSAGES } from "@/lib/shared/constants";

export interface LiveRoomState {
  playback: LivePlayback;
  drawings: LiveDrawing[];
  drawingRound: number;
  pings: LivePing[];
  participants: LiveParticipant[];
  chat: LiveChatMessage[];
  closed: boolean;
  closedReason: string | null;
}

export const EMPTY_PLAYBACK: LivePlayback = {
  round: 0,
  tick: 0,
  playing: false,
  speed: 1,
};

export function emptyLiveRoomState(): LiveRoomState {
  return {
    playback: EMPTY_PLAYBACK,
    drawings: [],
    drawingRound: 0,
    pings: [],
    participants: [],
    chat: [],
    closed: false,
    closedReason: null,
  };
}

function pushChat(chat: LiveChatMessage[], message: LiveChatMessage): LiveChatMessage[] {
  if (chat.some((item) => item.id === message.id)) return chat;
  const next = [...chat, message];
  if (next.length <= LIVE_MAX_CHAT_MESSAGES) return next;
  return next.slice(next.length - LIVE_MAX_CHAT_MESSAGES);
}

/** Apply one server event to the live room snapshot the UI reads. */
export function reduceLiveRoom(state: LiveRoomState, event: ServerEvent): LiveRoomState {
  switch (event.kind) {
    case "room_snapshot":
      return {
        playback: event.playback,
        drawings: event.drawings,
        drawingRound: event.drawing_round,
        pings: event.pings,
        participants: event.participants,
        chat: event.chat.slice(-LIVE_MAX_CHAT_MESSAGES),
        closed: false,
        closedReason: null,
      };
    case "playback":
      return {
        ...state,
        playback: {
          round: event.round,
          tick: event.tick,
          playing: event.playing,
          speed: event.speed,
        },
      };
    case "drawings":
      return { ...state, drawings: event.drawings, drawingRound: event.round };
    case "drawings_cleared":
      return { ...state, drawings: [], drawingRound: event.round };
    case "ping":
      return { ...state, pings: [...state.pings, event.ping] };
    case "participant_joined":
      if (
        state.participants.some((item) => item.connection_id === event.participant.connection_id)
      ) {
        return state;
      }
      return { ...state, participants: [...state.participants, event.participant] };
    case "participant_left":
      return {
        ...state,
        participants: state.participants.filter(
          (item) => item.connection_id !== event.connection_id,
        ),
      };
    case "chat_message":
      return { ...state, chat: pushChat(state.chat, event.message) };
    case "room_closed":
      return { ...state, closed: true, closedReason: event.reason };
  }
}
