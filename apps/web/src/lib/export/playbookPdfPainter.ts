import type { PDFFont, PDFPage } from "pdf-lib";
import { yawToCanvas } from "@/lib/radar/draw";
import { worldToScreen } from "@/lib/radar/maps";
import type { MapCalibration } from "@/lib/replay/replayTypes";
import { PLAYBOOK_PDF_RADAR_SIZE } from "./constants";
import type { PlaybookPdfIcons } from "./playbookPdfIcons";
import {
  playbookPdfCanvasToPage,
  PLAYBOOK_PDF_SNAPSHOT_VIEW,
  type PlaybookPdfStillRect,
} from "./playbookPdfSpace";

export interface PlaybookPdfPainter {
  page: PDFPage;
  still: PlaybookPdfStillRect;
  cal: MapCalibration | undefined;
  scale: number;
  font: PDFFont;
  bold: PDFFont;
  icons: PlaybookPdfIcons;
}

export function canvasOf(
  painter: PlaybookPdfPainter,
  wx: number,
  wy: number,
): { x: number; y: number } {
  return worldToScreen(
    painter.cal,
    PLAYBOOK_PDF_RADAR_SIZE,
    PLAYBOOK_PDF_RADAR_SIZE,
    PLAYBOOK_PDF_SNAPSHOT_VIEW,
    wx,
    wy,
  );
}

export function pageOf(
  painter: PlaybookPdfPainter,
  canvas: { x: number; y: number },
): { x: number; y: number } {
  return playbookPdfCanvasToPage(canvas, painter.still);
}

export function pageWorld(
  painter: PlaybookPdfPainter,
  wx: number,
  wy: number,
): { x: number; y: number } {
  return pageOf(painter, canvasOf(painter, wx, wy));
}

export function px(painter: PlaybookPdfPainter, canvasPx: number): number {
  return canvasPx * painter.scale;
}

export function rotateCanvas(
  at: { x: number; y: number },
  local: { x: number; y: number },
  yaw: number,
): { x: number; y: number } {
  const ang = yawToCanvas(yaw);
  const cos = Math.cos(ang);
  const sin = Math.sin(ang);
  return {
    x: at.x + local.x * cos - local.y * sin,
    y: at.y + local.x * sin + local.y * cos,
  };
}
