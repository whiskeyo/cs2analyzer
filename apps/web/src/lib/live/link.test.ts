import { describe, expect, it } from "vitest";
import { liveUrl, parseLiveLocation } from "./link";

describe("live room links", () => {
  it("builds a query link on the prerendered live page", () => {
    expect(liveUrl("room-1", "https://cs2analyzer.whiskeyo.pl/")).toBe(
      "https://cs2analyzer.whiskeyo.pl/live?room=room-1",
    );
  });

  it("reads the query first and the hash when the query is empty", () => {
    expect(parseLiveLocation("?room=abc", "#room=ignored")).toBe("abc");
    expect(parseLiveLocation("", "#room=from-hash")).toBe("from-hash");
    expect(parseLiveLocation("", "")).toBeNull();
  });
});
