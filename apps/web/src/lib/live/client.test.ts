import { describe, expect, it } from "vitest";
import { roomSocketUrl } from "./client";

describe("live room client", () => {
  it("turns the API origin into a room WebSocket URL", () => {
    expect(roomSocketUrl("abc", "http://127.0.0.1:8080/")).toBe("ws://127.0.0.1:8080/ws/rooms/abc");
    expect(roomSocketUrl("abc", "https://api.example.test")).toBe(
      "wss://api.example.test/ws/rooms/abc",
    );
  });
});
