import {
  LIVE_MAX_PLAYBACK_SPEED,
  LIVE_MIN_PLAYBACK_SPEED,
  LIVE_PLAYBACK_DRIFT_TICKS,
} from "@/lib/shared/constants";
import type { LivePlayback } from "./protocol";

export interface LocalPlayback {
  tick: number;
  playing: boolean;
  speed: number;
}

export type FollowAction =
  | { type: "none" }
  | { type: "speed"; speed: number }
  | { type: "play"; tick: number; speed: number; seek: boolean }
  | { type: "pause"; tick: number; speed: number };

export function clampLiveSpeed(speed: number): number {
  if (!Number.isFinite(speed)) return 1;
  return Math.min(LIVE_MAX_PLAYBACK_SPEED, Math.max(LIVE_MIN_PLAYBACK_SPEED, speed));
}

/**
 * Decide how a following guest should react to a host playback update.
 * Heartbeats while the host is playing must not pause the guest, and small
 * drift is left alone so the local clock can run smoothly.
 */
export function followHostAction(local: LocalPlayback, host: LivePlayback): FollowAction {
  const speed = clampLiveSpeed(host.speed);
  const speedChanged = Math.abs(local.speed - speed) > 0.001;
  if (host.playing) {
    const drift = Math.abs(local.tick - host.tick);
    const seek = !local.playing || drift > LIVE_PLAYBACK_DRIFT_TICKS;
    if (!seek && local.playing && !speedChanged) return { type: "none" };
    return { type: "play", tick: host.tick, speed, seek };
  }
  if (!local.playing && Math.abs(local.tick - host.tick) < 1 && !speedChanged) {
    return { type: "none" };
  }
  return { type: "pause", tick: host.tick, speed };
}
