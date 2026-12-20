import {
  PLAYBOOK_IMAGE_PIN_FRAME,
  PLAYBOOK_IMAGE_PIN_HEIGHT,
  PLAYBOOK_IMAGE_PIN_INDEX_BG,
  PLAYBOOK_IMAGE_PIN_INDEX_INK,
  PLAYBOOK_IMAGE_PIN_INDEX_SIZE,
  PLAYBOOK_IMAGE_PIN_LAND,
  PLAYBOOK_IMAGE_PIN_SKY,
  PLAYBOOK_IMAGE_PIN_STROKE,
  PLAYBOOK_IMAGE_PIN_SUN,
  PLAYBOOK_IMAGE_PIN_WIDTH,
} from "@/lib/playbook/images";
import { notePawnLegend } from "@/lib/playbook/legend";
import {
  PLAYBOOK_LEGEND_BG,
  PLAYBOOK_LEGEND_BORDER,
  PLAYBOOK_LEGEND_FONT_SIZE,
  PLAYBOOK_LEGEND_GAP,
  PLAYBOOK_LEGEND_INSET,
  PLAYBOOK_LEGEND_PAD_X,
  PLAYBOOK_LEGEND_PAD_Y,
  PLAYBOOK_LEGEND_ROW,
  PLAYBOOK_LEGEND_SWATCH,
  PLAYBOOK_LEGEND_TEXT,
} from "@/lib/playbook/paint";
import {
  YOUTUBE_PIN_HEIGHT,
  YOUTUBE_PIN_WIDTH,
  YOUTUBE_PLAY,
  YOUTUBE_RED,
} from "@/lib/playbook/videos";
import type { Note } from "@/lib/notes/types";
import { PLAYBOOK_PDF_RADAR_SIZE } from "./constants";
import {
  playbookPdfFillCircle,
  playbookPdfFillPolygon,
  playbookPdfFillRect,
  playbookPdfFillRoundRect,
  playbookPdfParseColor,
} from "./playbookPdfInk";
import { pageOf, px, type PlaybookPdfPainter } from "./playbookPdfPainter";
import { pdfSafeText } from "./pdfText";

const IMAGE_PIN_RADIUS = 2;
const YOUTUBE_PIN_RADIUS = 3;
const LEGEND_RADIUS = 6;
const IMAGE_PIN_STROKE_WIDTH = 1.2;
const IMAGE_PIN_INSET = 1.6;
const IMAGE_PIN_SUN_R = 1.45;
const PIN_BADGE_R = 4;
const PIN_BADGE_INSET = 1;
const YOUTUBE_PLAY_LEFT = 2.2;
const YOUTUBE_PLAY_RIGHT = 3.6;
const YOUTUBE_PLAY_HALF = 3.2;

export function paintImagePin(
  painter: PlaybookPdfPainter,
  at: { x: number; y: number },
  index: number | null,
): void {
  const w = PLAYBOOK_IMAGE_PIN_WIDTH;
  const h = PLAYBOOK_IMAGE_PIN_HEIGHT;
  const x = at.x - w / 2;
  const y = at.y - h / 2;
  const tl = pageOf(painter, { x, y });
  const br = pageOf(painter, { x: x + w, y: y + h });
  playbookPdfFillRoundRect(
    painter.page,
    tl.x,
    br.y,
    br.x - tl.x,
    tl.y - br.y,
    px(painter, IMAGE_PIN_RADIUS),
    playbookPdfParseColor(PLAYBOOK_IMAGE_PIN_FRAME).color,
    1,
    playbookPdfParseColor(PLAYBOOK_IMAGE_PIN_STROKE).color,
    px(painter, IMAGE_PIN_STROKE_WIDTH),
  );
  const inset = IMAGE_PIN_INSET;
  const photoX = x + inset;
  const photoY = y + inset;
  const photoW = w - inset * 2;
  const photoH = h - inset * 2;
  const ptl = pageOf(painter, { x: photoX, y: photoY });
  const pbr = pageOf(painter, { x: photoX + photoW, y: photoY + photoH });
  playbookPdfFillRect(
    painter.page,
    ptl.x,
    pbr.y,
    pbr.x - ptl.x,
    ptl.y - pbr.y,
    playbookPdfParseColor(PLAYBOOK_IMAGE_PIN_SKY).color,
  );
  playbookPdfFillCircle(
    painter.page,
    pageOf(painter, { x: photoX + photoW * 0.74, y: photoY + photoH * 0.3 }),
    px(painter, IMAGE_PIN_SUN_R),
    playbookPdfParseColor(PLAYBOOK_IMAGE_PIN_SUN).color,
  );
  playbookPdfFillPolygon(
    painter.page,
    [
      pageOf(painter, { x: photoX, y: photoY + photoH }),
      pageOf(painter, { x: photoX + photoW * 0.34, y: photoY + photoH * 0.38 }),
      pageOf(painter, { x: photoX + photoW * 0.54, y: photoY + photoH * 0.62 }),
      pageOf(painter, { x: photoX + photoW, y: photoY + photoH * 0.22 }),
      pageOf(painter, { x: photoX + photoW, y: photoY + photoH }),
    ],
    playbookPdfParseColor(PLAYBOOK_IMAGE_PIN_LAND).color,
  );
  paintPinIndex(painter, x, y, w, h, index);
}

export function paintYouTubePin(
  painter: PlaybookPdfPainter,
  at: { x: number; y: number },
  index: number | null,
): void {
  const w = YOUTUBE_PIN_WIDTH;
  const h = YOUTUBE_PIN_HEIGHT;
  const x = at.x - w / 2;
  const y = at.y - h / 2;
  const tl = pageOf(painter, { x, y });
  const br = pageOf(painter, { x: x + w, y: y + h });
  playbookPdfFillRoundRect(
    painter.page,
    tl.x,
    br.y,
    br.x - tl.x,
    tl.y - br.y,
    px(painter, YOUTUBE_PIN_RADIUS),
    playbookPdfParseColor(YOUTUBE_RED).color,
  );
  playbookPdfFillPolygon(
    painter.page,
    [
      pageOf(painter, { x: at.x - YOUTUBE_PLAY_LEFT, y: at.y - YOUTUBE_PLAY_HALF }),
      pageOf(painter, { x: at.x + YOUTUBE_PLAY_RIGHT, y: at.y }),
      pageOf(painter, { x: at.x - YOUTUBE_PLAY_LEFT, y: at.y + YOUTUBE_PLAY_HALF }),
    ],
    playbookPdfParseColor(YOUTUBE_PLAY).color,
  );
  paintPinIndex(painter, x, y, w, h, index);
}

export function paintPinIndex(
  painter: PlaybookPdfPainter,
  pinX: number,
  pinY: number,
  pinW: number,
  pinH: number,
  index: number | null,
): void {
  if (index == null) return;
  const badgeR = PIN_BADGE_R;
  const at = pageOf(painter, {
    x: pinX + pinW - PIN_BADGE_INSET,
    y: pinY + pinH - PIN_BADGE_INSET,
  });
  playbookPdfFillCircle(
    painter.page,
    at,
    px(painter, badgeR),
    playbookPdfParseColor(PLAYBOOK_IMAGE_PIN_INDEX_BG).color,
  );
  const label = String(index);
  const size = px(painter, PLAYBOOK_IMAGE_PIN_INDEX_SIZE);
  const width = painter.bold.widthOfTextAtSize(label, size);
  painter.page.drawText(label, {
    x: at.x - width / 2,
    y: at.y - size * 0.35,
    size,
    font: painter.bold,
    color: playbookPdfParseColor(PLAYBOOK_IMAGE_PIN_INDEX_INK).color,
  });
}

export function paintLegend(painter: PlaybookPdfPainter, note: Note): void {
  const entries = notePawnLegend(note);
  if (entries.length === 0) return;
  const size = px(painter, PLAYBOOK_LEGEND_FONT_SIZE);
  let textW = 0;
  for (const entry of entries) {
    textW = Math.max(textW, painter.font.widthOfTextAtSize(pdfSafeText(entry.label), size));
  }
  const boxW =
    px(painter, PLAYBOOK_LEGEND_PAD_X) * 2 +
    px(painter, PLAYBOOK_LEGEND_SWATCH) +
    px(painter, PLAYBOOK_LEGEND_GAP) +
    textW;
  const boxH =
    px(painter, PLAYBOOK_LEGEND_PAD_Y) * 2 + entries.length * px(painter, PLAYBOOK_LEGEND_ROW);
  const canvasX = Math.max(
    0,
    Math.min(PLAYBOOK_LEGEND_INSET, PLAYBOOK_PDF_RADAR_SIZE - boxW / painter.scale),
  );
  const canvasY = Math.max(
    0,
    Math.min(PLAYBOOK_LEGEND_INSET, PLAYBOOK_PDF_RADAR_SIZE - boxH / painter.scale),
  );
  const tl = pageOf(painter, { x: canvasX, y: canvasY });
  playbookPdfFillRoundRect(
    painter.page,
    tl.x,
    tl.y - boxH,
    boxW,
    boxH,
    px(painter, LEGEND_RADIUS),
    playbookPdfParseColor(PLAYBOOK_LEGEND_BG).color,
    playbookPdfParseColor(PLAYBOOK_LEGEND_BG).alpha,
    playbookPdfParseColor(PLAYBOOK_LEGEND_BORDER).color,
    px(painter, 1),
  );
  entries.forEach((entry, i) => {
    const rowY =
      canvasY + PLAYBOOK_LEGEND_PAD_Y + i * PLAYBOOK_LEGEND_ROW + PLAYBOOK_LEGEND_ROW / 2;
    const swatchX = canvasX + PLAYBOOK_LEGEND_PAD_X + PLAYBOOK_LEGEND_SWATCH / 2;
    playbookPdfFillCircle(
      painter.page,
      pageOf(painter, { x: swatchX, y: rowY }),
      px(painter, PLAYBOOK_LEGEND_SWATCH / 2),
      playbookPdfParseColor(entry.color).color,
    );
    const label = pdfSafeText(entry.label);
    const pos = pageOf(painter, {
      x: swatchX + PLAYBOOK_LEGEND_SWATCH / 2 + PLAYBOOK_LEGEND_GAP,
      y: rowY,
    });
    painter.page.drawText(label, {
      x: pos.x,
      y: pos.y - size * 0.35,
      size,
      font: painter.font,
      color: playbookPdfParseColor(PLAYBOOK_LEGEND_TEXT).color,
    });
  });
}
