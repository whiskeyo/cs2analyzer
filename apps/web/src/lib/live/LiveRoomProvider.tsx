import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { CloudApiError } from "@/lib/cloud/client";
import { cloudEnabled } from "@/lib/cloud/config";
import { useAuth } from "@/lib/cloud/auth";
import { loadedDemo } from "@/lib/parse/session";
import { currentRound } from "@/lib/replay/sample";
import {
  LIVE_MAX_CHAT_TEXT_LEN,
  LIVE_MAX_DRAWINGS,
  LIVE_PLAYBACK_HEARTBEAT_MS,
  LIVE_PING_LINGER_MS,
} from "@/lib/shared/constants";
import { useApp } from "@/lib/state/appState";
import type { Drawing, Note } from "@/lib/notes/types";
import type { Playback } from "@/lib/playback/usePlayback";
import {
  closeRoom,
  createRoom,
  downloadRoomPayload,
  fetchRoom,
  roomSocketUrl,
  sendClientMessage,
  uploadRoomPayload,
  type RoomInfo,
  type RoomVisibility,
} from "./client";
import { compressReplay, decompressReplay } from "./codec";
import { clampLiveSpeed, followHostAction } from "./followSync";
import { liveUrl } from "./link";
import { parseServerEvent, type LiveDrawing, type LivePing, type LivePlayback } from "./protocol";
import { emptyLiveRoomState, reduceLiveRoom, type LiveRoomState } from "./reducer";

export type LiveRole = "idle" | "host" | "guest";

export type LiveJoinPhase =
  "idle" | "loading" | "ready" | "signin" | "denied" | "missing" | "off" | "error";

interface LiveRoomApi {
  enabled: boolean;
  role: LiveRole;
  room: RoomInfo | null;
  joinUrl: string;
  follow: boolean;
  setFollow: (follow: boolean) => void;
  state: LiveRoomState;
  joinPhase: LiveJoinPhase;
  joinError: string | null;
  busy: boolean;
  chatOpen: boolean;
  setChatOpen: (open: boolean) => void;
  startSession: (visibility: RoomVisibility, teamId: string | null) => Promise<void>;
  endSession: () => Promise<void>;
  joinRoom: (roomId: string) => Promise<void>;
  sendPing: (x: number, y: number) => void;
  sendChat: (text: string) => void;
  jumpToChat: (tick: number) => void;
  overlayNote: (note: Note) => Note;
  visiblePings: LivePing[];
}

const IDLE: LiveRoomApi = {
  enabled: false,
  role: "idle",
  room: null,
  joinUrl: "",
  follow: true,
  setFollow: () => undefined,
  state: emptyLiveRoomState(),
  joinPhase: "idle",
  joinError: null,
  busy: false,
  chatOpen: false,
  setChatOpen: () => undefined,
  startSession: async () => undefined,
  endSession: async () => undefined,
  joinRoom: async () => undefined,
  sendPing: () => undefined,
  sendChat: () => undefined,
  jumpToChat: () => undefined,
  overlayNote: (note) => note,
  visiblePings: [],
};

const LiveRoomContext = createContext<LiveRoomApi>(IDLE);

const LIVE_FILENAME = "live-session.dem";

function liveFile(): File {
  return new File([], LIVE_FILENAME);
}

function drawingsFromNote(note: Note): LiveDrawing[] {
  return note.drawings.slice(0, LIVE_MAX_DRAWINGS).map((drawing) => ({ ...drawing }));
}

function applyFollow(playback: Playback, host: LivePlayback): void {
  const action = followHostAction(
    {
      tick: playback.tickRef.current,
      playing: playback.playingRef.current,
      speed: playback.speed,
    },
    host,
  );
  if (action.type === "none") return;
  playback.setSpeed(action.speed);
  if (action.type === "play") {
    if (action.seek) playback.scrub(action.tick);
    playback.setPlaying(true);
    return;
  }
  if (action.type === "pause") {
    playback.jump(action.tick, true);
  }
}

export function LiveRoomProvider({ children }: { children: ReactNode }) {
  const enabled = cloudEnabled();
  const auth = useAuth();
  const { session, playback, review } = useApp();
  const [role, setRole] = useState<LiveRole>("idle");
  const [room, setRoom] = useState<RoomInfo | null>(null);
  const [follow, setFollowState] = useState(true);
  const [state, setState] = useState<LiveRoomState>(emptyLiveRoomState);
  const [joinPhase, setJoinPhase] = useState<LiveJoinPhase>("idle");
  const [joinError, setJoinError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const socketRef = useRef<WebSocket | null>(null);
  const roleRef = useRef(role);
  roleRef.current = role;
  const followRef = useRef(follow);
  followRef.current = follow;
  const applyingRef = useRef(false);
  const lastSentRef = useRef("");
  const lastDrawingsRef = useRef("");
  const lastHostFlagsRef = useRef({ playing: false, speed: 1, round: 0 });
  const playbackRef = useRef(playback);
  playbackRef.current = playback;
  const replayRef = useRef(session.replay);
  replayRef.current = session.replay;
  const closedRef = useRef(state.closed);
  closedRef.current = state.closed;
  const sessionRef = useRef(session);
  sessionRef.current = session;

  const closeSocket = useCallback(() => {
    socketRef.current?.close();
    socketRef.current = null;
  }, []);

  const applyGuestPlayback = useCallback((host: LivePlayback) => {
    if (roleRef.current !== "guest" || !followRef.current || closedRef.current) return;
    if (!replayRef.current) return;
    applyingRef.current = true;
    applyFollow(playbackRef.current, host);
    window.setTimeout(() => {
      applyingRef.current = false;
    }, 0);
  }, []);

  const connectSocket = useCallback(
    (roomId: string) => {
      closeSocket();
      const socket = new WebSocket(roomSocketUrl(roomId));
      socketRef.current = socket;
      socket.addEventListener("message", (event) => {
        if (typeof event.data !== "string") return;
        const parsed = parseServerEvent(event.data);
        if (!parsed) return;
        setState((prev) => reduceLiveRoom(prev, parsed));
        if (parsed.kind === "playback") {
          applyGuestPlayback(parsed);
        } else if (parsed.kind === "room_snapshot") {
          applyGuestPlayback(parsed.playback);
        }
      });
    },
    [applyGuestPlayback, closeSocket],
  );

  const startSession = useCallback(
    async (visibility: RoomVisibility, teamId: string | null) => {
      if (!enabled || !auth.user || !session.replay || !session.demo) return;
      setBusy(true);
      setJoinError(null);
      try {
        const replay = session.replay;
        const created = await createRoom({
          visibility,
          teamId,
          mapName: replay.header.map_name,
          matchLabel: `${replay.header.team_ct} vs ${replay.header.team_t}`,
        });
        const packed = await compressReplay(replay);
        await uploadRoomPayload(created.id, packed);
        const ready = { ...created, payload_ready: true, demo_meta: { ...created.demo_meta } };
        setRoom(ready);
        setRole("host");
        setFollowState(true);
        setState(emptyLiveRoomState());
        connectSocket(created.id);
        setJoinPhase("ready");
      } catch (error) {
        setJoinError(error instanceof Error ? error.message : "Could not start the live session.");
        setJoinPhase("error");
      } finally {
        setBusy(false);
      }
    },
    [auth.user, connectSocket, enabled, session.demo, session.replay],
  );

  const endSession = useCallback(async () => {
    const id = room?.id;
    closeSocket();
    if (id && roleRef.current === "host") {
      try {
        await closeRoom(id);
      } catch {
        // The room may already be gone; the local session still ends.
      }
    }
    setRole("idle");
    setRoom(null);
    setState(emptyLiveRoomState());
    setJoinPhase("idle");
    setChatOpen(false);
  }, [closeSocket, room?.id]);

  const joinRoom = useCallback(
    async (roomId: string) => {
      if (!enabled) {
        setJoinPhase("off");
        return;
      }
      setJoinPhase("loading");
      setJoinError(null);
      try {
        const response = await fetchRoom(roomId);
        if (response.status === 401) {
          setJoinPhase("signin");
          return;
        }
        if (response.status === 403) {
          setJoinPhase("denied");
          return;
        }
        if (!response.ok) {
          setJoinPhase("missing");
          return;
        }
        const info = (await response.json()) as RoomInfo;
        if (!info.payload_ready) {
          setJoinPhase("missing");
          return;
        }
        const packed = await downloadRoomPayload(roomId);
        const replay = await decompressReplay(packed);
        sessionRef.current.installDemo(loadedDemo(replay, LIVE_FILENAME, liveFile()));
        setRoom(info);
        setRole(auth.user?.steam_id === info.host_steam_id ? "host" : "guest");
        setFollowState(true);
        setState(emptyLiveRoomState());
        connectSocket(roomId);
        setJoinPhase("ready");
      } catch (error) {
        if (error instanceof CloudApiError && error.status === 401) {
          setJoinPhase("signin");
          return;
        }
        if (error instanceof CloudApiError && error.status === 403) {
          setJoinPhase("denied");
          return;
        }
        setJoinError(error instanceof Error ? error.message : "Could not open the live session.");
        setJoinPhase("error");
      }
    },
    [auth.user, connectSocket, enabled],
  );

  const sendPing = useCallback((x: number, y: number) => {
    const socket = socketRef.current;
    if (!socket || roleRef.current !== "host") return;
    sendClientMessage(socket, {
      kind: "ping",
      ping: { x, y, at: Date.now() },
    });
  }, []);

  const sendChat = useCallback((text: string) => {
    const socket = socketRef.current;
    if (!socket || roleRef.current === "idle") return;
    const clipped = text.trim().slice(0, LIVE_MAX_CHAT_TEXT_LEN);
    if (!clipped) return;
    const replay = replayRef.current;
    const local = playbackRef.current;
    const round = replay
      ? (local.activeRound?.number ?? currentRound(replay, local.tickRef.current)?.number ?? null)
      : null;
    sendClientMessage(socket, {
      kind: "chat_message",
      text: clipped,
      round,
      tick: Math.max(0, Math.floor(local.tickRef.current)),
    });
  }, []);

  const jumpToChat = useCallback((tick: number) => {
    playbackRef.current.jump(tick, true);
  }, []);

  const setFollow = useCallback(
    (next: boolean) => {
      setFollowState(next);
      followRef.current = next;
      if (next) applyGuestPlayback(state.playback);
    },
    [applyGuestPlayback, state.playback],
  );

  const sendHostPlayback = useCallback((immediate: boolean) => {
    if (roleRef.current !== "host" || closedRef.current) return;
    const socket = socketRef.current;
    const replay = replayRef.current;
    if (!socket || !replay) return;
    const local = playbackRef.current;
    const round =
      local.activeRound?.number ?? currentRound(replay, local.tickRef.current)?.number ?? 0;
    const message = {
      kind: "playback" as const,
      round,
      tick: Math.max(0, Math.floor(local.tickRef.current)),
      playing: local.playingRef.current,
      speed: clampLiveSpeed(local.speed),
    };
    const key = JSON.stringify(message);
    if (!immediate && key === lastSentRef.current) return;
    lastSentRef.current = key;
    sendClientMessage(socket, message);
  }, []);

  useEffect(() => {
    if (role !== "guest" || !follow || state.closed || !session.replay) return;
    applyGuestPlayback(state.playback);
  }, [applyGuestPlayback, follow, role, session.replay, state.closed, state.playback]);

  useEffect(() => {
    if (role !== "host" || !session.replay || state.closed) return;
    const round =
      playback.activeRound?.number ?? currentRound(session.replay, playback.tick)?.number ?? 0;
    const flags = lastHostFlagsRef.current;
    const flagsChanged =
      flags.playing !== playback.playing || flags.speed !== playback.speed || flags.round !== round;
    lastHostFlagsRef.current = { playing: playback.playing, speed: playback.speed, round };
    if (!playback.playing || flagsChanged) {
      sendHostPlayback(true);
    }
  }, [
    playback.activeRound?.number,
    playback.playing,
    playback.speed,
    playback.tick,
    role,
    sendHostPlayback,
    session.replay,
    state.closed,
  ]);

  useEffect(() => {
    if (role !== "host" || !playback.playing || state.closed) return;
    const timer = window.setInterval(() => sendHostPlayback(true), LIVE_PLAYBACK_HEARTBEAT_MS);
    return () => window.clearInterval(timer);
  }, [playback.playing, role, sendHostPlayback, state.closed]);

  useEffect(() => {
    if (role !== "host" || !session.replay || state.closed) return;
    const socket = socketRef.current;
    if (!socket) return;
    const round =
      playback.activeRound?.number ??
      currentRound(session.replay, playbackRef.current.tickRef.current)?.number ??
      0;
    const note = review.notes.find((item) => item.round === round)?.note;
    const drawings = note ? drawingsFromNote(note) : [];
    const key = JSON.stringify({ round, drawings });
    if (key === lastDrawingsRef.current) return;
    lastDrawingsRef.current = key;
    if (drawings.length === 0) {
      sendClientMessage(socket, { kind: "clear_drawings", round });
      return;
    }
    sendClientMessage(socket, { kind: "drawings", round, drawings });
  }, [playback.activeRound?.number, review.notes, role, session.replay, state.closed]);

  useEffect(() => {
    if (state.pings.length === 0) return;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [state.pings.length]);

  useEffect(() => () => closeSocket(), [closeSocket]);

  const overlayNote = useCallback(
    (note: Note): Note => {
      if (role !== "guest" || !follow || state.drawings.length === 0) return note;
      const extra = state.drawings.filter((item) => typeof item.type === "string") as Drawing[];
      if (extra.length === 0) return note;
      return { ...note, drawings: [...note.drawings, ...extra] };
    },
    [follow, role, state.drawings],
  );

  const visiblePings = useMemo(
    () => state.pings.filter((ping) => now - ping.at < LIVE_PING_LINGER_MS),
    [now, state.pings],
  );

  const joinUrl = room ? liveUrl(room.id, window.location.origin) : "";

  const value = useMemo<LiveRoomApi>(
    () => ({
      enabled,
      role,
      room,
      joinUrl,
      follow,
      setFollow,
      state,
      joinPhase,
      joinError,
      busy,
      chatOpen,
      setChatOpen,
      startSession,
      endSession,
      joinRoom,
      sendPing,
      sendChat,
      jumpToChat,
      overlayNote,
      visiblePings,
    }),
    [
      busy,
      chatOpen,
      enabled,
      endSession,
      follow,
      joinError,
      joinPhase,
      joinRoom,
      joinUrl,
      jumpToChat,
      overlayNote,
      role,
      room,
      sendChat,
      sendPing,
      setFollow,
      startSession,
      state,
      visiblePings,
    ],
  );

  if (!enabled) {
    return <LiveRoomContext.Provider value={IDLE}>{children}</LiveRoomContext.Provider>;
  }
  return <LiveRoomContext.Provider value={value}>{children}</LiveRoomContext.Provider>;
}

export function useLiveRoom(): LiveRoomApi {
  return useContext(LiveRoomContext);
}
