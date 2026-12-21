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
  LIVE_MAX_DRAWINGS,
  LIVE_MAX_PLAYBACK_SPEED,
  LIVE_MIN_PLAYBACK_SPEED,
  LIVE_PING_LINGER_MS,
  LIVE_PLAYBACK_SEND_MS,
} from "@/lib/shared/constants";
import { useApp } from "@/lib/state/appState";
import type { Drawing, Note } from "@/lib/notes/types";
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
import { liveUrl } from "./link";
import { parseServerEvent, type LiveDrawing, type LivePing } from "./protocol";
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
  startSession: (visibility: RoomVisibility, teamId: string | null) => Promise<void>;
  endSession: () => Promise<void>;
  joinRoom: (roomId: string) => Promise<void>;
  sendPing: (x: number, y: number) => void;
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
  startSession: async () => undefined,
  endSession: async () => undefined,
  joinRoom: async () => undefined,
  sendPing: () => undefined,
  overlayNote: (note) => note,
  visiblePings: [],
};

const LiveRoomContext = createContext<LiveRoomApi>(IDLE);

const LIVE_FILENAME = "live-session.dem";

function liveFile(): File {
  return new File([], LIVE_FILENAME);
}

function clampSpeed(speed: number): number {
  if (!Number.isFinite(speed)) return 1;
  return Math.min(LIVE_MAX_PLAYBACK_SPEED, Math.max(LIVE_MIN_PLAYBACK_SPEED, speed));
}

function drawingsFromNote(note: Note): LiveDrawing[] {
  return note.drawings.slice(0, LIVE_MAX_DRAWINGS).map((drawing) => ({ ...drawing }));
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
  const [now, setNow] = useState(() => Date.now());
  const socketRef = useRef<WebSocket | null>(null);
  const roleRef = useRef(role);
  roleRef.current = role;
  const followRef = useRef(follow);
  followRef.current = follow;
  const applyingRef = useRef(false);
  const lastSentRef = useRef("");
  const lastDrawingsRef = useRef("");

  const closeSocket = useCallback(() => {
    socketRef.current?.close();
    socketRef.current = null;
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
      });
    },
    [closeSocket],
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
        session.installDemo(loadedDemo(replay, LIVE_FILENAME, liveFile()));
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
    [auth.user, connectSocket, enabled, session],
  );

  const sendPing = useCallback((x: number, y: number) => {
    const socket = socketRef.current;
    if (!socket || roleRef.current !== "host") return;
    sendClientMessage(socket, {
      kind: "ping",
      ping: { x, y, at: Date.now() },
    });
  }, []);

  const setFollow = useCallback((next: boolean) => {
    setFollowState(next);
  }, []);

  useEffect(() => {
    if (role !== "guest" || !follow || state.closed || !session.replay) return;
    const next = state.playback;
    applyingRef.current = true;
    playback.setSpeed(clampSpeed(next.speed));
    playback.jump(next.tick, !next.playing);
    playback.setPlaying(next.playing);
    const timer = window.setTimeout(() => {
      applyingRef.current = false;
    }, 0);
    return () => window.clearTimeout(timer);
  }, [follow, playback, role, session.replay, state.closed, state.playback]);

  useEffect(() => {
    if (role !== "host" || !session.replay || state.closed) return;
    const socket = socketRef.current;
    if (!socket) return;
    const round =
      playback.activeRound?.number ?? currentRound(session.replay, playback.tick)?.number ?? 0;
    const message = {
      kind: "playback" as const,
      round,
      tick: Math.max(0, Math.floor(playback.tick)),
      playing: playback.playing,
      speed: clampSpeed(playback.speed),
    };
    const key = JSON.stringify(message);
    if (key === lastSentRef.current) return;
    const send = () => {
      lastSentRef.current = key;
      sendClientMessage(socket, message);
    };
    if (!playback.playing) {
      send();
      return;
    }
    const timer = window.setTimeout(send, LIVE_PLAYBACK_SEND_MS);
    return () => window.clearTimeout(timer);
  }, [
    playback.activeRound?.number,
    playback.playing,
    playback.speed,
    playback.tick,
    role,
    session.replay,
    state.closed,
  ]);

  useEffect(() => {
    if (role !== "host" || !session.replay || state.closed) return;
    const socket = socketRef.current;
    if (!socket) return;
    const round =
      playback.activeRound?.number ?? currentRound(session.replay, playback.tick)?.number ?? 0;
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
  }, [
    playback.activeRound?.number,
    playback.tick,
    review.notes,
    role,
    session.replay,
    state.closed,
  ]);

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
      startSession,
      endSession,
      joinRoom,
      sendPing,
      overlayNote,
      visiblePings,
    }),
    [
      busy,
      enabled,
      endSession,
      follow,
      joinError,
      joinPhase,
      joinRoom,
      joinUrl,
      overlayNote,
      role,
      room,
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
