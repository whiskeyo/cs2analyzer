import { describe, expect, it } from "vitest";
import { UNIT_CALIBRATION } from "@/lib/testing/fixtures";
import { PLAYBOOK_PDF_RADAR_SIZE } from "./constants";
import { playbookPdfPinHit } from "./playbookPdfPins";
import {
  playbookPdfCanvasToPage,
  playbookPdfSnapshotScale,
  playbookPdfWorldToPage,
} from "./playbookPdfSpace";

const STILL = { x: 48, y: 200, width: 360, height: 360 };

describe("playbookPdfWorldToPage", () => {
  it("maps world XY onto the still with PDF Y-up, matching pin centres", () => {
    const world = { x: 0, y: 0 };
    const page = playbookPdfWorldToPage(world, UNIT_CALIBRATION, STILL);
    const hit = playbookPdfPinHit(world, UNIT_CALIBRATION, STILL);
    expect(page.x).toBeCloseTo(hit.x + hit.width / 2, 5);
    expect(page.y).toBeCloseTo(hit.y + hit.height / 2, 5);
    expect(page.x).toBeGreaterThan(STILL.x);
    expect(page.x).toBeLessThan(STILL.x + STILL.width);
    expect(page.y).toBeGreaterThan(STILL.y);
    expect(page.y).toBeLessThan(STILL.y + STILL.height);
  });

  it("keeps the snapshot identity view so a 720 still fills the placed box", () => {
    expect(playbookPdfSnapshotScale(STILL)).toBe(STILL.width / PLAYBOOK_PDF_RADAR_SIZE);
    const topLeft = playbookPdfCanvasToPage({ x: 0, y: 0 }, STILL);
    expect(topLeft.x).toBe(STILL.x);
    expect(topLeft.y).toBe(STILL.y + STILL.height);
    const bottomRight = playbookPdfCanvasToPage(
      { x: PLAYBOOK_PDF_RADAR_SIZE, y: PLAYBOOK_PDF_RADAR_SIZE },
      STILL,
    );
    expect(bottomRight.x).toBe(STILL.x + STILL.width);
    expect(bottomRight.y).toBe(STILL.y);
  });
});
