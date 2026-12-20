import { PLAYBOOK_IMAGE_PIN_HEIGHT, PLAYBOOK_IMAGE_PIN_WIDTH } from "@/lib/playbook/images";
import type { MapCalibration } from "@/lib/replay/replayTypes";
import { PLAYBOOK_PDF_PIN_HIT_MIN, PLAYBOOK_PDF_RADAR_SIZE } from "./constants";
import { playbookPdfWorldToPage, type PlaybookPdfStillRect } from "./playbookPdfSpace";

export function playbookPdfPinHit(
  world: { x: number; y: number },
  cal: MapCalibration | undefined,
  still: PlaybookPdfStillRect,
  snapshotSize = PLAYBOOK_PDF_RADAR_SIZE,
  pin = { width: PLAYBOOK_IMAGE_PIN_WIDTH, height: PLAYBOOK_IMAGE_PIN_HEIGHT },
): { x: number; y: number; width: number; height: number } {
  const center = playbookPdfWorldToPage(world, cal, still, snapshotSize);
  const scaleX = still.width / snapshotSize;
  const scaleY = still.height / snapshotSize;
  const width = Math.max(pin.width * scaleX, PLAYBOOK_PDF_PIN_HIT_MIN);
  const height = Math.max(pin.height * scaleY, PLAYBOOK_PDF_PIN_HIT_MIN);
  return { x: center.x - width / 2, y: center.y - height / 2, width, height };
}
