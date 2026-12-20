import {
  appendBezierCurve,
  appendQuadraticCurve,
  clip,
  closePath,
  endPath,
  fill,
  LineCapStyle,
  LineJoinStyle,
  lineTo,
  moveTo,
  PDFOperator,
  PDFOperatorNames,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  rgb,
  setDashPattern,
  setFillingRgbColor,
  setGraphicsState,
  setLineCap,
  setLineJoin,
  setLineWidth,
  setStrokingRgbColor,
  stroke,
  type PDFPage,
  type RGB,
} from "pdf-lib";
import type { PlaybookPdfStillRect } from "./playbookPdfSpace";

export interface PlaybookPdfRgba {
  color: RGB;
  alpha: number;
}

const fillEvenOdd = () => PDFOperator.of(PDFOperatorNames.FillEvenOdd);

export function playbookPdfParseColor(input: string): PlaybookPdfRgba {
  const hex = input.trim();
  if (hex.startsWith("#") && (hex.length === 7 || hex.length === 9)) {
    const r = Number.parseInt(hex.slice(1, 3), 16) / 255;
    const g = Number.parseInt(hex.slice(3, 5), 16) / 255;
    const b = Number.parseInt(hex.slice(5, 7), 16) / 255;
    const alpha = hex.length === 9 ? Number.parseInt(hex.slice(7, 9), 16) / 255 : 1;
    return { color: rgb(r, g, b), alpha };
  }
  const rgba = hex.match(
    /^rgba?\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)(?:\s*,\s*([0-9.]+))?\s*\)$/i,
  );
  if (rgba) {
    return {
      color: rgb(Number(rgba[1]) / 255, Number(rgba[2]) / 255, Number(rgba[3]) / 255),
      alpha: rgba[4] == null ? 1 : Number(rgba[4]),
    };
  }
  return { color: rgb(1, 1, 1), alpha: 1 };
}

function applyOpacity(page: PDFPage, opacity: number): void {
  if (opacity >= 1) return;
  const graphicsState = page.doc.context.obj({
    Type: "ExtGState",
    ca: opacity,
    CA: opacity,
  });
  const key = page.node.newExtGState("GS", graphicsState);
  page.pushOperators(setGraphicsState(key));
}

export function playbookPdfClipStill(page: PDFPage, still: PlaybookPdfStillRect): void {
  page.pushOperators(
    pushGraphicsState(),
    rectangle(still.x, still.y, still.width, still.height),
    clip(),
    endPath(),
  );
}

export function playbookPdfUnclip(page: PDFPage): void {
  page.pushOperators(popGraphicsState());
}

function beginStroke(page: PDFPage, color: RGB, width: number, opacity: number): void {
  page.pushOperators(
    pushGraphicsState(),
    setLineCap(LineCapStyle.Round),
    setLineJoin(LineJoinStyle.Round),
    setLineWidth(width),
    setStrokingRgbColor(color.red, color.green, color.blue),
  );
  applyOpacity(page, opacity);
}

export function playbookPdfStrokePolyline(
  page: PDFPage,
  points: readonly { x: number; y: number }[],
  color: RGB,
  width: number,
  opacity = 1,
  dash?: readonly number[],
): void {
  if (points.length < 2 || width <= 0) return;
  beginStroke(page, color, width, opacity);
  if (dash && dash.length > 0) {
    page.pushOperators(setDashPattern([...dash], 0));
  }
  page.pushOperators(moveTo(points[0]!.x, points[0]!.y));
  for (let i = 1; i < points.length; i++) {
    page.pushOperators(lineTo(points[i]!.x, points[i]!.y));
  }
  page.pushOperators(stroke(), popGraphicsState());
}

/** Quadratic midpoint stroke matching `drawSmoothLine`. */
export function playbookPdfStrokeSmooth(
  page: PDFPage,
  points: readonly { x: number; y: number }[],
  color: RGB,
  width: number,
  opacity = 1,
): void {
  if (points.length === 0 || width <= 0) return;
  if (points.length === 1) {
    playbookPdfFillCircle(page, points[0]!, width / 2, color, opacity);
    return;
  }
  if (points.length === 2) {
    playbookPdfStrokePolyline(page, points, color, width, opacity);
    return;
  }
  beginStroke(page, color, width, opacity);
  page.pushOperators(moveTo(points[0]!.x, points[0]!.y));
  for (let i = 1; i < points.length - 1; i++) {
    const midX = (points[i]!.x + points[i + 1]!.x) / 2;
    const midY = (points[i]!.y + points[i + 1]!.y) / 2;
    page.pushOperators(appendQuadraticCurve(points[i]!.x, points[i]!.y, midX, midY));
  }
  const last = points[points.length - 1]!;
  page.pushOperators(lineTo(last.x, last.y), stroke(), popGraphicsState());
}

export function playbookPdfFillPolygon(
  page: PDFPage,
  points: readonly { x: number; y: number }[],
  color: RGB,
  opacity = 1,
): void {
  if (points.length < 3) return;
  page.pushOperators(pushGraphicsState(), setFillingRgbColor(color.red, color.green, color.blue));
  applyOpacity(page, opacity);
  page.pushOperators(moveTo(points[0]!.x, points[0]!.y));
  for (let i = 1; i < points.length; i++) {
    page.pushOperators(lineTo(points[i]!.x, points[i]!.y));
  }
  page.pushOperators(closePath(), fill(), popGraphicsState());
}

export function playbookPdfStrokePolygon(
  page: PDFPage,
  points: readonly { x: number; y: number }[],
  color: RGB,
  width: number,
  opacity = 1,
): void {
  if (points.length < 2 || width <= 0) return;
  beginStroke(page, color, width, opacity);
  page.pushOperators(moveTo(points[0]!.x, points[0]!.y));
  for (let i = 1; i < points.length; i++) {
    page.pushOperators(lineTo(points[i]!.x, points[i]!.y));
  }
  page.pushOperators(closePath(), stroke(), popGraphicsState());
}

export function playbookPdfFillCircle(
  page: PDFPage,
  at: { x: number; y: number },
  radius: number,
  color: RGB,
  opacity = 1,
): void {
  if (radius <= 0) return;
  page.drawCircle({
    x: at.x,
    y: at.y,
    size: radius,
    color,
    opacity,
  });
}

export function playbookPdfStrokeCircle(
  page: PDFPage,
  at: { x: number; y: number },
  radius: number,
  color: RGB,
  width: number,
  opacity = 1,
): void {
  if (radius <= 0 || width <= 0) return;
  page.drawCircle({
    x: at.x,
    y: at.y,
    size: radius,
    borderColor: color,
    borderWidth: width,
    borderOpacity: opacity,
  });
}

export function playbookPdfFillRect(
  page: PDFPage,
  x: number,
  y: number,
  width: number,
  height: number,
  color: RGB,
  opacity = 1,
  borderColor?: RGB,
  borderWidth = 0,
): void {
  page.drawRectangle({
    x,
    y,
    width,
    height,
    color,
    opacity,
    borderColor,
    borderWidth,
    borderOpacity: 1,
  });
}

const ROUND_KAPPA = 0.5522847498;

function roundRectOperators(
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): PDFOperator[] {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  const k = r * ROUND_KAPPA;
  const right = x + width;
  const top = y + height;
  return [
    moveTo(x + r, y),
    lineTo(right - r, y),
    appendBezierCurve(right - r + k, y, right, y + r - k, right, y + r),
    lineTo(right, top - r),
    appendBezierCurve(right, top - r + k, right - r + k, top, right - r, top),
    lineTo(x + r, top),
    appendBezierCurve(x + r - k, top, x, top - r + k, x, top - r),
    lineTo(x, y + r),
    appendBezierCurve(x, y + r - k, x + r - k, y, x + r, y),
    closePath(),
  ];
}

/** PDF Y-up rounded rect. `x,y` is the bottom-left corner. */
export function playbookPdfFillRoundRect(
  page: PDFPage,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
  color: RGB,
  opacity = 1,
  borderColor?: RGB,
  borderWidth = 0,
): void {
  if (width <= 0 || height <= 0) return;
  const ops = roundRectOperators(x, y, width, height, radius);
  playbookPdfFillPath(page, ops, color, opacity);
  if (borderColor && borderWidth > 0) {
    beginStroke(page, borderColor, borderWidth, 1);
    page.pushOperators(...ops, stroke(), popGraphicsState());
  }
}

export function playbookPdfFillPath(
  page: PDFPage,
  operators: PDFOperator[],
  color: RGB,
  opacity = 1,
  evenOdd = false,
): void {
  if (operators.length === 0) return;
  page.pushOperators(pushGraphicsState(), setFillingRgbColor(color.red, color.green, color.blue));
  applyOpacity(page, opacity);
  page.pushOperators(...operators, evenOdd ? fillEvenOdd() : fill(), popGraphicsState());
}
