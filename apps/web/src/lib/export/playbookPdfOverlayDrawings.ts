import type { Drawing } from "@/lib/notes/types";
import {
  OVERLAY_NOTE_ARROW_STROKE,
  OVERLAY_NOTE_PEN_STROKE,
  overlayStrokeWidth,
} from "@/lib/radar/overlayStroke";
import { simplifyStroke } from "@/lib/radar/strokes";
import { NOTE_TEXT_MAX_WIDTH } from "@/lib/shared/constants";
import {
  playbookPdfFillPolygon,
  playbookPdfFillRoundRect,
  playbookPdfParseColor,
  playbookPdfStrokePolyline,
  playbookPdfStrokeSmooth,
} from "./playbookPdfInk";
import { canvasOf, pageOf, pageWorld, px, type PlaybookPdfPainter } from "./playbookPdfPainter";
import { pdfSafeText, wrapPdfText } from "./pdfText";

const TEXT_PAD = 6;
const TEXT_LINE = 15;
const TEXT_SIZE = 12;
const ARROW_HEAD = 14;
const TEXT_RADIUS = 4;
const TEXT_BG = "#12181f";
const TEXT_BG_ALPHA = 0.92;
const TEXT_BORDER = 1.4;
const TEXT_MIN_INNER = 24;
const ARROW_HEAD_BACK = 0.55;
const ARROW_HEAD_SPREAD = 0.4;

export function paintPen(
  painter: PlaybookPdfPainter,
  drawing: Extract<Drawing, { type: "pen" }>,
): void {
  const pts = simplifyStroke(drawing.points).map((pt) => pageWorld(painter, pt.x, pt.y));
  const color = playbookPdfParseColor(drawing.color);
  playbookPdfStrokeSmooth(
    painter.page,
    pts,
    color.color,
    px(painter, overlayStrokeWidth(OVERLAY_NOTE_PEN_STROKE)),
    color.alpha,
  );
}

export function paintArrow(
  painter: PlaybookPdfPainter,
  drawing: Extract<Drawing, { type: "arrow" }>,
  strokeWidth = OVERLAY_NOTE_ARROW_STROKE,
): void {
  const a = canvasOf(painter, drawing.from.x, drawing.from.y);
  const b = canvasOf(painter, drawing.to.x, drawing.to.y);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const ang = Math.atan2(dy, dx);
  const head = ARROW_HEAD;
  const tip = {
    x: b.x - Math.cos(ang) * head * ARROW_HEAD_BACK,
    y: b.y - Math.sin(ang) * head * ARROW_HEAD_BACK,
  };
  const color = playbookPdfParseColor(drawing.color);
  playbookPdfStrokePolyline(
    painter.page,
    [pageOf(painter, a), pageOf(painter, tip)],
    color.color,
    px(painter, overlayStrokeWidth(strokeWidth)),
    color.alpha,
  );
  playbookPdfFillPolygon(
    painter.page,
    [
      pageOf(painter, b),
      pageOf(painter, {
        x: b.x - head * Math.cos(ang - ARROW_HEAD_SPREAD),
        y: b.y - head * Math.sin(ang - ARROW_HEAD_SPREAD),
      }),
      pageOf(painter, {
        x: b.x - head * Math.cos(ang + ARROW_HEAD_SPREAD),
        y: b.y - head * Math.sin(ang + ARROW_HEAD_SPREAD),
      }),
    ],
    color.color,
    color.alpha,
  );
}

export function paintText(
  painter: PlaybookPdfPainter,
  drawing: Extract<Drawing, { type: "text" }>,
): void {
  const screen = canvasOf(painter, drawing.x, drawing.y);
  const size = px(painter, TEXT_SIZE);
  const pad = px(painter, TEXT_PAD);
  const line = px(painter, TEXT_LINE);
  const wrapW =
    drawing.box_w == null
      ? px(painter, NOTE_TEXT_MAX_WIDTH)
      : Math.max(px(painter, 1), drawing.box_w * painter.scale - pad * 2);
  const lines = wrapPdfText(painter.font, pdfSafeText(drawing.text), size, wrapW);
  let inner = px(painter, TEXT_MIN_INNER);
  for (const row of lines) {
    inner = Math.max(inner, painter.font.widthOfTextAtSize(row || " ", size));
  }
  const contentW = Math.min(wrapW, inner) + pad * 2;
  const contentH = Math.max(1, lines.length) * line + pad * 2;
  const boxW = drawing.box_w != null ? drawing.box_w * painter.scale : contentW;
  const boxH = drawing.box_h != null ? drawing.box_h * painter.scale : contentH;
  const center = pageOf(painter, screen);
  const x = center.x - boxW / 2;
  const y = center.y - boxH / 2;
  const ink = playbookPdfParseColor(drawing.color);
  playbookPdfFillRoundRect(
    painter.page,
    x,
    y,
    boxW,
    boxH,
    px(painter, TEXT_RADIUS),
    playbookPdfParseColor(TEXT_BG).color,
    TEXT_BG_ALPHA,
    ink.color,
    px(painter, TEXT_BORDER),
  );
  lines.forEach((row, i) => {
    painter.page.drawText(row, {
      x: x + pad,
      y: y + boxH - pad - size - i * line,
      size,
      font: painter.font,
      color: ink.color,
    });
  });
}
