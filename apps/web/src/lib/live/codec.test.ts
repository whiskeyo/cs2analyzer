import { describe, expect, it } from "vitest";
import { makeFreezeTicks, makeReplay } from "@/lib/testing/fixtures";
import { compressReplay, decompressReplay, deserializeReplay, serializeReplay } from "./codec";

describe("live replay codec", () => {
  it("round-trips typed tick buffers through JSON", () => {
    const ticks = makeFreezeTicks(2, 1, 128);
    ticks.x[0] = 12.5;
    ticks.yaw[1] = -90;
    const replay = makeReplay({ ticks, kills: [] });
    const restored = deserializeReplay(serializeReplay(replay));
    expect(restored.header.map_name).toBe(replay.header.map_name);
    expect(restored.ticks.ticks).toBeInstanceOf(Uint32Array);
    expect(restored.ticks.x).toBeInstanceOf(Float32Array);
    expect(Array.from(restored.ticks.ticks)).toEqual([128]);
    expect(restored.ticks.x[0]).toBeCloseTo(12.5);
    expect(restored.ticks.yaw[1]).toBeCloseTo(-90);
    expect(restored.players).toHaveLength(2);
  });

  it("round-trips gzip compression", async () => {
    const replay = makeReplay({ ticks: makeFreezeTicks(2, 1, 64) });
    const packed = await compressReplay(replay);
    expect(packed.byteLength).toBeGreaterThan(2);
    const restored = await decompressReplay(packed);
    expect(restored.ticks.frameCount).toBe(1);
    expect(restored.rounds[0]?.number).toBe(1);
  });
});
