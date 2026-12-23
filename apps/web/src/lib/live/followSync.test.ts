import { describe, expect, it } from "vitest";
import { followHostAction } from "./followSync";

describe("followHostAction", () => {
  it("keeps a playing guest running when a heartbeat is close to the host tick", () => {
    expect(
      followHostAction(
        { tick: 1200, playing: true, speed: 1 },
        { round: 2, tick: 1210, playing: true, speed: 1 },
      ),
    ).toEqual({ type: "none" });
  });

  it("starts playback without pausing when the host is playing", () => {
    expect(
      followHostAction(
        { tick: 100, playing: false, speed: 1 },
        { round: 2, tick: 140, playing: true, speed: 1 },
      ),
    ).toEqual({ type: "play", tick: 140, speed: 1, seek: true });
  });

  it("pauses only when the host pauses", () => {
    expect(
      followHostAction(
        { tick: 400, playing: true, speed: 1 },
        { round: 2, tick: 400, playing: false, speed: 1 },
      ),
    ).toEqual({ type: "pause", tick: 400, speed: 1 });
  });
});
