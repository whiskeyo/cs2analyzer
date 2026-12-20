import type { Note, NoteRadarFx } from "@/lib/notes/types";
import { yawToCanvas } from "@/lib/radar/draw";
import { NADE_COLORS } from "@/lib/radar/radarFx";
import { RADAR_STYLE } from "@/lib/radar/radarFrame";
import {
  OVERLAY_DEATH_STROKE,
  OVERLAY_REPLAY_TRAIL_STROKE,
  overlayStrokeWidth,
} from "@/lib/radar/overlayStroke";
import { darkenHexColor } from "@/lib/shared/color";
import {
  playbookPdfFillCircle,
  playbookPdfFillPolygon,
  playbookPdfParseColor,
  playbookPdfStrokeCircle,
  playbookPdfStrokePolyline,
} from "./playbookPdfInk";
import { paintArrow } from "./playbookPdfOverlayDrawings";
import { canvasOf, pageOf, pageWorld, px, type PlaybookPdfPainter } from "./playbookPdfPainter";

const TRACER_GLOW_LENGTH = 62;
const TRACER_CORE_LENGTH = 48;
const TRACER_GLOW_WIDTH = 2.6;
const TRACER_CORE_WIDTH = 1.4;
const OPENING_OUTLINE = 5;
const OPENING_STROKE = 3.2;
const OPENING_LABEL_SIZE = 11;
const OPENING_LABEL_DY = 8;
const FLASH_FILL = "#fff8c8";
const FLASH_RING = "#ffec96";
const DIAL_BACKDROP = "#12181f";
const DIAL_START = -Math.PI / 2;
const FLASH_DIAL_BASE = 10;
const TRAIL_ALPHA = 0.45;
const DEATH_MARK = 4;
const DEATH_ALPHA = 0.85;
const KILL_DOT = 3;
const KILL_DASH = [7, 5] as const;
const HIT_RING_WIDTH = 2.2;
const CONE_HALF = 0.55;
const CONE_STEPS = 10;
const DIAL_STEPS = 12;

export function paintRadarFx(painter: PlaybookPdfPainter, fx: NoteRadarFx, note: Note): void {
  const hidden = new Set(
    note.groups.filter((group) => group.hidden === true).map((group) => group.id),
  );
  for (const dot of fx.heatmap) {
    playbookPdfFillCircle(
      painter.page,
      pageWorld(painter, dot.x, dot.y),
      px(painter, dot.radius),
      playbookPdfParseColor(dot.color).color,
      RADAR_STYLE.heatmapAlpha,
    );
  }
  for (const disc of fx.summary) {
    const at = pageWorld(painter, disc.x, disc.y);
    const ink = playbookPdfParseColor(disc.color);
    playbookPdfFillCircle(painter.page, at, px(painter, disc.radius), ink.color, 0.2);
    playbookPdfStrokeCircle(
      painter.page,
      at,
      px(painter, disc.radius),
      ink.color,
      px(painter, 1.2),
      0.45,
    );
  }
  for (const tracer of fx.tracers) {
    const origin = canvasOf(painter, tracer.x, tracer.y);
    const rad = yawToCanvas(tracer.yaw);
    const dx = Math.cos(rad);
    const dy = Math.sin(rad);
    const ink = playbookPdfParseColor(RADAR_STYLE.tracerColor);
    playbookPdfStrokePolyline(
      painter.page,
      [
        pageOf(painter, origin),
        pageOf(painter, {
          x: origin.x + dx * TRACER_GLOW_LENGTH,
          y: origin.y + dy * TRACER_GLOW_LENGTH,
        }),
      ],
      ink.color,
      px(painter, TRACER_GLOW_WIDTH),
      tracer.fade * 0.28,
    );
    playbookPdfStrokePolyline(
      painter.page,
      [
        pageOf(painter, origin),
        pageOf(painter, {
          x: origin.x + dx * TRACER_CORE_LENGTH,
          y: origin.y + dy * TRACER_CORE_LENGTH,
        }),
      ],
      ink.color,
      px(painter, TRACER_CORE_WIDTH),
      tracer.fade * 0.95,
    );
  }
  for (const death of fx.deaths) {
    if (death.line) {
      const ink = playbookPdfParseColor(death.line.color);
      playbookPdfStrokePolyline(
        painter.page,
        [
          pageWorld(painter, death.line.from.x, death.line.from.y),
          pageWorld(painter, death.line.to.x, death.line.to.y),
        ],
        ink.color,
        px(painter, death.line.lineWidth),
        death.line.alpha,
        KILL_DASH.map((dash) => px(painter, dash)),
      );
      playbookPdfFillCircle(
        painter.page,
        pageWorld(painter, death.line.from.x, death.line.from.y),
        px(painter, KILL_DOT),
        ink.color,
        DEATH_ALPHA,
      );
    }
    const s = canvasOf(painter, death.x, death.y);
    const mark = playbookPdfParseColor(RADAR_STYLE.deathMarkColor);
    playbookPdfStrokePolyline(
      painter.page,
      [
        pageOf(painter, { x: s.x - DEATH_MARK, y: s.y - DEATH_MARK }),
        pageOf(painter, { x: s.x + DEATH_MARK, y: s.y + DEATH_MARK }),
      ],
      mark.color,
      px(painter, overlayStrokeWidth(OVERLAY_DEATH_STROKE)),
      DEATH_ALPHA,
    );
    playbookPdfStrokePolyline(
      painter.page,
      [
        pageOf(painter, { x: s.x + DEATH_MARK, y: s.y - DEATH_MARK }),
        pageOf(painter, { x: s.x - DEATH_MARK, y: s.y + DEATH_MARK }),
      ],
      mark.color,
      px(painter, overlayStrokeWidth(OVERLAY_DEATH_STROKE)),
      DEATH_ALPHA,
    );
  }
  if (fx.opening) {
    const from = canvasOf(painter, fx.opening.from.x, fx.opening.from.y);
    const to = canvasOf(painter, fx.opening.to.x, fx.opening.to.y);
    paintArrow(
      painter,
      {
        type: "arrow",
        color: darkenHexColor(fx.opening.color, 0.7),
        from: fx.opening.from,
        to: fx.opening.to,
      },
      OPENING_OUTLINE,
    );
    paintArrow(
      painter,
      {
        type: "arrow",
        color: fx.opening.color,
        from: fx.opening.from,
        to: fx.opening.to,
      },
      OPENING_STROKE,
    );
    const labelSize = px(painter, OPENING_LABEL_SIZE);
    const fk = pageOf(painter, { x: from.x, y: from.y - OPENING_LABEL_DY });
    const fd = pageOf(painter, { x: to.x, y: to.y - OPENING_LABEL_DY });
    const ink = playbookPdfParseColor(fx.opening.color);
    for (const [text, at] of [
      ["FK", fk],
      ["FD", fd],
    ] as const) {
      const width = painter.bold.widthOfTextAtSize(text, labelSize);
      painter.page.drawText(text, {
        x: at.x - width / 2,
        y: at.y,
        size: labelSize,
        font: painter.bold,
        color: ink.color,
      });
    }
  }
  for (const trail of fx.trails) {
    if (trail.groupId && hidden.has(trail.groupId)) continue;
    playbookPdfStrokePolyline(
      painter.page,
      trail.points.map((pt) => pageWorld(painter, pt.x, pt.y)),
      playbookPdfParseColor(trail.color).color,
      px(painter, overlayStrokeWidth(OVERLAY_REPLAY_TRAIL_STROKE)),
      TRAIL_ALPHA,
    );
  }
}

export function paintRadarFxTop(painter: PlaybookPdfPainter, fx: NoteRadarFx): void {
  if (fx.cone) {
    const s = canvasOf(painter, fx.cone.x, fx.cone.y);
    const ang = yawToCanvas(fx.cone.yaw);
    const pts = [{ x: s.x, y: s.y }];
    const steps = CONE_STEPS;
    for (let i = 0; i <= steps; i++) {
      const a = ang - CONE_HALF + (CONE_HALF * 2 * i) / steps;
      pts.push({
        x: s.x + Math.cos(a) * fx.cone.radius,
        y: s.y + Math.sin(a) * fx.cone.radius,
      });
    }
    const coneInk = playbookPdfParseColor(fx.cone.color);
    playbookPdfFillPolygon(
      painter.page,
      pts.map((pt) => pageOf(painter, pt)),
      coneInk.color,
      coneInk.alpha,
    );
  }
  for (const hit of fx.hits) {
    const at = pageWorld(painter, hit.x, hit.y);
    const mark = playbookPdfParseColor(RADAR_STYLE.deathMarkColor);
    playbookPdfFillCircle(
      painter.page,
      at,
      px(painter, hit.innerRadius),
      mark.color,
      hit.innerAlpha,
    );
    playbookPdfStrokeCircle(
      painter.page,
      at,
      px(painter, hit.ringRadius),
      mark.color,
      px(painter, HIT_RING_WIDTH),
      hit.ringAlpha,
    );
  }
  for (const flash of fx.flashes) {
    const at = pageWorld(painter, flash.x, flash.y);
    playbookPdfFillCircle(
      painter.page,
      at,
      px(painter, 11 + flash.intensity * 5),
      playbookPdfParseColor(FLASH_FILL).color,
      0.12 + flash.intensity * 0.38,
    );
    playbookPdfStrokeCircle(
      painter.page,
      at,
      px(painter, flash.pulseRadius),
      playbookPdfParseColor(FLASH_RING).color,
      px(painter, 2),
      0.45 + flash.intensity * 0.5,
    );
    paintFlashDial(painter, canvasOf(painter, flash.x, flash.y), flash.intensity, flash.left);
  }
}

export function paintFlashDial(
  painter: PlaybookPdfPainter,
  at: { x: number; y: number },
  intensity: number,
  left: number,
): void {
  const radius = FLASH_DIAL_BASE + intensity * 2;
  playbookPdfFillCircle(
    painter.page,
    pageOf(painter, at),
    px(painter, radius + 1.2),
    playbookPdfParseColor(DIAL_BACKDROP).color,
    DEATH_ALPHA,
  );
  playbookPdfStrokeCircle(
    painter.page,
    pageOf(painter, at),
    px(painter, radius),
    playbookPdfParseColor(NADE_COLORS.flash).color,
    px(painter, 1.3),
    0.35,
  );
  if (left <= 0) return;
  const sweep = left * Math.PI * 2;
  const steps = DIAL_STEPS;
  const pts = [pageOf(painter, at)];
  for (let i = 0; i <= steps; i++) {
    const a = DIAL_START + (sweep * i) / steps;
    pts.push(
      pageOf(painter, {
        x: at.x + Math.cos(a) * radius,
        y: at.y + Math.sin(a) * radius,
      }),
    );
  }
  playbookPdfFillPolygon(painter.page, pts, playbookPdfParseColor(NADE_COLORS.flash).color, 0.95);
}
