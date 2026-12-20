import type { Piece } from "@/lib/notes/types";
import {
  isGrenadePieceKind,
  pawnColor,
  PLAYBOOK_DEAD_PAWN_ALPHA,
  PLAYBOOK_PAWN_SIZE,
} from "@/lib/playbook/pieces";
import { PLAYBOOK_NADE_BOUNCE_DOT_MAX, PLAYBOOK_NADE_TRAIL_OPACITY } from "@/lib/playbook/paint";
import { NADE_FLIGHT_ICON_SIZE, nadeEffectZoom } from "@/lib/radar/draw";
import { NADE_COLORS } from "@/lib/radar/radarFx";
import { NADE_LINGER_RADIUS } from "@/lib/radar/radarFrame";
import {
  OVERLAY_CHEVRON_OUTLINE,
  overlayMarkerSize,
  overlayStrokeWidth,
} from "@/lib/radar/overlayStroke";
import type { GrenadeKind } from "@/lib/replay/replayTypes";
import { darkenHexColor } from "@/lib/shared/color";
import {
  playbookPdfFillCircle,
  playbookPdfFillPolygon,
  playbookPdfParseColor,
  playbookPdfStrokeCircle,
  playbookPdfStrokePolygon,
  playbookPdfStrokePolyline,
} from "./playbookPdfInk";
import {
  canvasOf,
  pageOf,
  pageWorld,
  px,
  rotateCanvas,
  type PlaybookPdfPainter,
} from "./playbookPdfPainter";
import { drawPlaybookPdfSvgIcon } from "./playbookPdfSvg";
import { pdfSafeText } from "./pdfText";

const C4_RADIUS = 14;
const C4_ICON = 18;
const C4_RING_WIDTH = 2.4;
const C4_FALLBACK_SIZE = 9;
const PAWN_NAME_OFFSET = 20;
const PAWN_NAME_SIZE = 10;
const C4_CARRY_SIZE = 12;
const C4_CARRY_DX = 10;
const C4_CARRY_DY = 6;
const NADE_BACKDROP_PAD = 3;
const NADE_BACKDROP_ALPHA = 0.72;
const NADE_BACKDROP_DARKEN = 0.45;
const HE_BURST_PROGRESS_HE = 0.2;
const HE_BURST_PROGRESS_FLASH = 0.4;
const HE_TRAIL_WIDTH = 2.2;
const NADE_TRAIL_WIDTH = 1.8;
const NADE_BOUNCE_DOT = 3;
const NADE_BOUNCE_ALPHA = 0.85;
const NADE_FALLBACK_DOT = 4;
const HE_FALLBACK_HALF = 3.4;
const PAWN_NAME_INK = "#e8eef4";
const PAWN_OUTLINE = "#0b0e12";
const C4_FILL = "#161208";
const C4_RING = "#f5d76e";
const NADE_ICON_INK = "#ffffff";

export function paintNadeTrail(
  painter: PlaybookPdfPainter,
  points: readonly { x: number; y: number }[],
  land: { x: number; y: number },
  kind: GrenadeKind,
): void {
  if (points.length === 0) return;
  const color = playbookPdfParseColor(NADE_COLORS[kind]);
  const path = [...points, land].map((pt) => pageWorld(painter, pt.x, pt.y));
  playbookPdfStrokePolyline(
    painter.page,
    path,
    color.color,
    px(painter, overlayStrokeWidth(kind === "he" ? HE_TRAIL_WIDTH : NADE_TRAIL_WIDTH)),
    PLAYBOOK_NADE_TRAIL_OPACITY,
  );
  if (points.length > 1 && points.length <= PLAYBOOK_NADE_BOUNCE_DOT_MAX) {
    for (const pt of points.slice(1)) {
      playbookPdfFillCircle(
        painter.page,
        pageWorld(painter, pt.x, pt.y),
        px(painter, NADE_BOUNCE_DOT),
        color.color,
        NADE_BOUNCE_ALPHA,
      );
    }
  }
}

export function paintHeBurst(
  painter: PlaybookPdfPainter,
  at: { x: number; y: number },
  color: string,
  progress: number,
): void {
  const t = Math.min(1, Math.max(0, progress));
  const zoom = nadeEffectZoom(1, null);
  const r = (12 + t * 22) * zoom;
  const ink = playbookPdfParseColor(color);
  const page = pageOf(painter, at);
  playbookPdfFillCircle(painter.page, page, px(painter, r * 0.55), ink.color, 0.28 * (1 - t));
  playbookPdfStrokeCircle(
    painter.page,
    page,
    px(painter, r),
    ink.color,
    px(painter, 2),
    0.85 * (1 - t * 0.65),
  );
  playbookPdfStrokeCircle(
    painter.page,
    page,
    px(painter, r * 0.62),
    ink.color,
    px(painter, 1.3),
    0.45 * (1 - t),
  );
  const spike = r + 6 * zoom;
  const inner = r * 0.35;
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 + t * 0.2;
    playbookPdfStrokePolyline(
      painter.page,
      [
        pageOf(painter, {
          x: at.x + Math.cos(a) * inner,
          y: at.y + Math.sin(a) * inner,
        }),
        pageOf(painter, {
          x: at.x + Math.cos(a) * spike,
          y: at.y + Math.sin(a) * spike,
        }),
      ],
      ink.color,
      px(painter, 1.6),
      0.9 * (1 - t * 0.5),
    );
  }
}

export function paintNadeEffect(
  painter: PlaybookPdfPainter,
  at: { x: number; y: number },
  kind: GrenadeKind,
): void {
  const color = NADE_COLORS[kind];
  if (kind === "he" || kind === "flash") {
    paintHeBurst(
      painter,
      at,
      color,
      kind === "flash" ? HE_BURST_PROGRESS_FLASH : HE_BURST_PROGRESS_HE,
    );
    return;
  }
  const radius = NADE_LINGER_RADIUS[kind] * nadeEffectZoom(1, null);
  const ink = playbookPdfParseColor(color);
  const page = pageOf(painter, at);
  playbookPdfFillCircle(painter.page, page, px(painter, radius), ink.color, 0.22);
  playbookPdfStrokeCircle(
    painter.page,
    page,
    px(painter, radius),
    ink.color,
    px(painter, 1.4),
    0.4,
  );
}

export function paintNadeIcon(
  painter: PlaybookPdfPainter,
  at: { x: number; y: number },
  kind: GrenadeKind,
): void {
  const color = NADE_COLORS[kind];
  const icon = painter.icons.nades[kind];
  const page = pageOf(painter, at);
  if (icon) {
    const scale = NADE_FLIGHT_ICON_SIZE / Math.max(icon.viewWidth, icon.viewHeight);
    const w = icon.viewWidth * scale;
    const h = icon.viewHeight * scale;
    const r = Math.max(w, h) / 2 + NADE_BACKDROP_PAD;
    playbookPdfFillCircle(
      painter.page,
      page,
      px(painter, r),
      playbookPdfParseColor(darkenHexColor(color, NADE_BACKDROP_DARKEN)).color,
      NADE_BACKDROP_ALPHA,
    );
    drawPlaybookPdfSvgIcon(
      painter.page,
      icon,
      page,
      px(painter, NADE_FLIGHT_ICON_SIZE),
      playbookPdfParseColor(NADE_ICON_INK).color,
    );
    return;
  }
  if (kind === "he") {
    const s = HE_FALLBACK_HALF;
    playbookPdfFillPolygon(
      painter.page,
      [
        pageOf(painter, { x: at.x, y: at.y - s * Math.SQRT2 }),
        pageOf(painter, { x: at.x + s * Math.SQRT2, y: at.y }),
        pageOf(painter, { x: at.x, y: at.y + s * Math.SQRT2 }),
        pageOf(painter, { x: at.x - s * Math.SQRT2, y: at.y }),
      ],
      playbookPdfParseColor(color).color,
    );
    return;
  }
  playbookPdfFillCircle(
    painter.page,
    page,
    px(painter, NADE_FALLBACK_DOT),
    playbookPdfParseColor(color).color,
  );
}

export function paintC4(painter: PlaybookPdfPainter, at: { x: number; y: number }): void {
  const page = pageOf(painter, at);
  playbookPdfFillCircle(
    painter.page,
    page,
    px(painter, C4_RADIUS),
    playbookPdfParseColor(C4_FILL).color,
  );
  playbookPdfStrokeCircle(
    painter.page,
    page,
    px(painter, C4_RADIUS),
    playbookPdfParseColor(C4_RING).color,
    px(painter, C4_RING_WIDTH),
  );
  if (painter.icons.c4) {
    drawPlaybookPdfSvgIcon(
      painter.page,
      painter.icons.c4,
      page,
      px(painter, C4_ICON),
      playbookPdfParseColor(NADE_ICON_INK).color,
    );
    return;
  }
  const size = px(painter, C4_FALLBACK_SIZE);
  const label = "C4";
  const width = painter.bold.widthOfTextAtSize(label, size);
  painter.page.drawText(label, {
    x: page.x - width / 2,
    y: page.y - size * 0.35,
    size,
    font: painter.bold,
    color: playbookPdfParseColor(C4_RING).color,
  });
}

export function paintPawn(painter: PlaybookPdfPainter, piece: Piece, hideName: boolean): void {
  const at = canvasOf(painter, piece.x, piece.y);
  const color = playbookPdfParseColor(piece.color ?? pawnColor(piece.side));
  const alpha = piece.alive === false ? PLAYBOOK_DEAD_PAWN_ALPHA : 1;
  const size = overlayMarkerSize(PLAYBOOK_PAWN_SIZE);
  const local = [
    { x: size + 2, y: 0 },
    { x: -size * 0.7, y: size * 0.7 },
    { x: -size * 0.35, y: 0 },
    { x: -size * 0.7, y: -size * 0.7 },
  ];
  const canvasPts = local.map((pt) => rotateCanvas(at, pt, piece.yaw ?? 0));
  const pagePts = canvasPts.map((pt) => pageOf(painter, pt));
  playbookPdfStrokePolygon(
    painter.page,
    pagePts,
    playbookPdfParseColor(PAWN_OUTLINE).color,
    px(painter, overlayStrokeWidth(OVERLAY_CHEVRON_OUTLINE)),
    alpha,
  );
  playbookPdfFillPolygon(painter.page, pagePts, color.color, alpha);
  const name = hideName ? "" : (piece.label?.trim() ?? "");
  if (name) {
    const label = pdfSafeText(name);
    const fontSize = px(painter, PAWN_NAME_SIZE);
    const width = painter.font.widthOfTextAtSize(label, fontSize);
    const pos = pageOf(painter, { x: at.x, y: at.y + PAWN_NAME_OFFSET });
    painter.page.drawText(label, {
      x: pos.x - width / 2,
      y: pos.y - fontSize * 0.35,
      size: fontSize,
      font: painter.font,
      color: playbookPdfParseColor(PAWN_NAME_INK).color,
      opacity: alpha,
    });
  }
  if (piece.carriesC4) {
    const iconAt = pageOf(painter, {
      x: at.x + C4_CARRY_DX,
      y: at.y - C4_CARRY_DY + C4_CARRY_SIZE / 2,
    });
    if (painter.icons.c4) {
      drawPlaybookPdfSvgIcon(
        painter.page,
        painter.icons.c4,
        iconAt,
        px(painter, C4_CARRY_SIZE),
        playbookPdfParseColor(NADE_ICON_INK).color,
        alpha,
      );
    }
  }
}

export function paintPiece(
  painter: PlaybookPdfPainter,
  piece: Piece,
  hidePawnNames: boolean,
): void {
  if (piece.kind === "pawn") {
    paintPawn(painter, piece, hidePawnNames);
    return;
  }
  const at = canvasOf(painter, piece.x, piece.y);
  if (piece.kind === "bomb") {
    paintC4(painter, at);
    return;
  }
  if (!isGrenadePieceKind(piece.kind)) return;
  if (piece.trail && piece.trail.length > 0) {
    paintNadeTrail(painter, piece.trail, { x: piece.x, y: piece.y }, piece.kind);
  }
  if (piece.nadeStyle === "effect") {
    paintNadeEffect(painter, at, piece.kind);
    return;
  }
  paintNadeIcon(painter, at, piece.kind);
}
