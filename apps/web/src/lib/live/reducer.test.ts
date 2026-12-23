import { describe, expect, it } from "vitest";
import { parseServerEvent } from "./protocol";
import { emptyLiveRoomState, reduceLiveRoom } from "./reducer";

describe("live room reducer", () => {
  it("applies a snapshot and later playback, drawing, and ping updates", () => {
    const snapshot = parseServerEvent(
      JSON.stringify({
        kind: "room_snapshot",
        playback: { round: 1, tick: 64, playing: false, speed: 1 },
        drawings: [],
        drawing_round: 1,
        pings: [],
        participants: [
          {
            connection_id: "host",
            steam_id: "1",
            displayName: "Host",
            avatarUrl: null,
            isHost: true,
          },
        ],
        chat: [],
      }),
    );
    expect(snapshot).not.toBeNull();
    let state = reduceLiveRoom(emptyLiveRoomState(), snapshot!);
    expect(state.participants).toHaveLength(1);

    const playback = parseServerEvent(
      JSON.stringify({ kind: "playback", round: 2, tick: 900, playing: true, speed: 2 }),
    );
    state = reduceLiveRoom(state, playback!);
    expect(state.playback).toEqual({ round: 2, tick: 900, playing: true, speed: 2 });

    const drawings = parseServerEvent(
      JSON.stringify({
        kind: "drawings",
        round: 2,
        drawings: [{ type: "pen", color: "#fff", points: [{ x: 0.1, y: 0.2 }] }],
      }),
    );
    state = reduceLiveRoom(state, drawings!);
    expect(state.drawings).toHaveLength(1);

    const ping = parseServerEvent(JSON.stringify({ kind: "ping", ping: { x: 0.4, y: 0.6 } }));
    state = reduceLiveRoom(state, ping!);
    expect(state.pings[0]?.x).toBeCloseTo(0.4);

    const closed = parseServerEvent(JSON.stringify({ kind: "room_closed", reason: "host" }));
    state = reduceLiveRoom(state, closed!);
    expect(state.closed).toBe(true);
  });

  it("ignores unknown frames", () => {
    expect(parseServerEvent("{")).toBeNull();
    expect(parseServerEvent(JSON.stringify({ kind: "nope" }))).toBeNull();
  });
});
