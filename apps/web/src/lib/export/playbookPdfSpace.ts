import { worldToScreen } from "@/lib/radar/maps";
import type { MapCalibration } from "@/lib/replay/replayTypes";
import { PLAYBOOK_PDF_RADAR_SIZE } from "./constants";

/** Same identity view the offscreen PDF still uses. */
export const PLAYBOOK_PDF_SNAPSHOT_VIEW = { scale: 1, ox: 0, oy: 0 };

export interface PlaybookPdfStillRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function playbookPdfSnapshotScale(
  still: PlaybookPdfStillRect,
  snapshotSize = PLAYBOOK_PDF_RADAR_SIZE,
): number {
  return still.width / snapshotSize;
}

/** Snapshot canvas pixels (Y-down) onto the placed PDF still (Y-up). */
export function playbookPdfCanvasToPage(
  screen: { x: number; y: number },
  still: PlaybookPdfStillRect,
  snapshotSize = PLAYBOOK_PDF_RADAR_SIZE,
): { x: number; y: number } {
  const scaleX = still.width / snapshotSize;
  const scaleY = still.height / snapshotSize;
  return {
    x: still.x + screen.x * scaleX,
    y: still.y + still.height - screen.y * scaleY,
  };
}

export function playbookPdfWorldToPage(
  world: { x: number; y: number },
  cal: MapCalibration | undefined,
  still: PlaybookPdfStillRect,
  snapshotSize = PLAYBOOK_PDF_RADAR_SIZE,
): { x: number; y: number } {
  const screen = worldToScreen(
    cal,
    snapshotSize,
    snapshotSize,
    PLAYBOOK_PDF_SNAPSHOT_VIEW,
    world.x,
    world.y,
  );
  return playbookPdfCanvasToPage(screen, still, snapshotSize);
}
