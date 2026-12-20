import {
  appendBezierCurve,
  closePath,
  lineTo,
  moveTo,
  PDFOperator,
  popGraphicsState,
  pushGraphicsState,
  scale,
  translate,
  type PDFPage,
  type RGB,
} from "pdf-lib";
import { playbookPdfFillPath } from "./playbookPdfInk";

export interface PlaybookPdfSvgIcon {
  viewWidth: number;
  viewHeight: number;
  paths: { d: string; evenOdd: boolean; opacity: number }[];
}

const COMMANDS = new Set(["A", "C", "H", "L", "M", "Q", "S", "T", "V", "Z"]);

interface PathCmd {
  cmd: string;
  args: number[];
}

function parsePath(path: string): PathCmd[] {
  const out: PathCmd[] = [];
  let cmd = "";
  let args: number[] = [];
  let cur = "";
  let decimals = false;
  const flushArg = () => {
    if (cur.length === 0) return;
    args.push(Number(cur));
    cur = "";
    decimals = false;
  };
  const flushCmd = () => {
    if (!cmd) return;
    flushArg();
    out.push({ cmd, args });
    args = [];
  };
  for (const ch of path) {
    const upper = ch.toUpperCase();
    if (COMMANDS.has(upper) && ch !== "e" && ch !== "E") {
      flushCmd();
      cmd = ch;
      continue;
    }
    if (ch === " " || ch === "," || ch === "\n" || ch === "\t") {
      flushArg();
      continue;
    }
    if (ch === "-" && cur.length > 0 && cur[cur.length - 1] !== "e") {
      flushArg();
      cur = "-";
      continue;
    }
    if (ch === "." && decimals) {
      flushArg();
      cur = ".";
      decimals = true;
      continue;
    }
    if (ch === ".") decimals = true;
    cur += ch;
  }
  flushCmd();
  return out;
}

function arity(cmd: string): number {
  switch (cmd.toUpperCase()) {
    case "A":
      return 7;
    case "C":
      return 6;
    case "H":
    case "V":
      return 1;
    case "M":
    case "L":
    case "T":
      return 2;
    case "Q":
    case "S":
      return 4;
    default:
      return 0;
  }
}

function expandCommands(cmds: PathCmd[]): PathCmd[] {
  const out: PathCmd[] = [];
  for (const row of cmds) {
    const n = arity(row.cmd);
    if (n === 0) {
      out.push(row);
      continue;
    }
    for (let i = 0; i + n <= row.args.length; i += n) {
      const cmd = i === 0 ? row.cmd : row.cmd === "M" ? "L" : row.cmd === "m" ? "l" : row.cmd;
      out.push({ cmd, args: row.args.slice(i, i + n) });
    }
  }
  return out;
}

function quadToCubic(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): [number, number, number, number, number, number] {
  return [
    x0 + (2 / 3) * (x1 - x0),
    y0 + (2 / 3) * (y1 - y0),
    x2 + (2 / 3) * (x1 - x2),
    y2 + (2 / 3) * (y1 - y2),
    x2,
    y2,
  ];
}

/** Convert an SVG path into PDF operators in SVG user space (Y-down). */
export function playbookPdfSvgPathOperators(path: string): PDFOperator[] {
  const ops: PDFOperator[] = [];
  let cx = 0;
  let cy = 0;
  let startX = 0;
  let startY = 0;
  let prevCx = 0;
  let prevCy = 0;
  let prevCmd = "";
  for (const row of expandCommands(parsePath(path))) {
    const rel = row.cmd === row.cmd.toLowerCase();
    const cmd = row.cmd.toUpperCase();
    const a = row.args;
    if (cmd === "M") {
      cx = rel ? cx + (a[0] ?? 0) : (a[0] ?? 0);
      cy = rel ? cy + (a[1] ?? 0) : (a[1] ?? 0);
      startX = cx;
      startY = cy;
      ops.push(moveTo(cx, cy));
    } else if (cmd === "L") {
      cx = rel ? cx + (a[0] ?? 0) : (a[0] ?? 0);
      cy = rel ? cy + (a[1] ?? 0) : (a[1] ?? 0);
      ops.push(lineTo(cx, cy));
    } else if (cmd === "H") {
      cx = rel ? cx + (a[0] ?? 0) : (a[0] ?? 0);
      ops.push(lineTo(cx, cy));
    } else if (cmd === "V") {
      cy = rel ? cy + (a[0] ?? 0) : (a[0] ?? 0);
      ops.push(lineTo(cx, cy));
    } else if (cmd === "C") {
      const x1 = rel ? cx + (a[0] ?? 0) : (a[0] ?? 0);
      const y1 = rel ? cy + (a[1] ?? 0) : (a[1] ?? 0);
      const x2 = rel ? cx + (a[2] ?? 0) : (a[2] ?? 0);
      const y2 = rel ? cy + (a[3] ?? 0) : (a[3] ?? 0);
      cx = rel ? cx + (a[4] ?? 0) : (a[4] ?? 0);
      cy = rel ? cy + (a[5] ?? 0) : (a[5] ?? 0);
      ops.push(appendBezierCurve(x1, y1, x2, y2, cx, cy));
      prevCx = x2;
      prevCy = y2;
    } else if (cmd === "S") {
      const x1 = prevCmd === "C" || prevCmd === "S" ? 2 * cx - prevCx : cx;
      const y1 = prevCmd === "C" || prevCmd === "S" ? 2 * cy - prevCy : cy;
      const x2 = rel ? cx + (a[0] ?? 0) : (a[0] ?? 0);
      const y2 = rel ? cy + (a[1] ?? 0) : (a[1] ?? 0);
      cx = rel ? cx + (a[2] ?? 0) : (a[2] ?? 0);
      cy = rel ? cy + (a[3] ?? 0) : (a[3] ?? 0);
      ops.push(appendBezierCurve(x1, y1, x2, y2, cx, cy));
      prevCx = x2;
      prevCy = y2;
    } else if (cmd === "Q") {
      const x1 = rel ? cx + (a[0] ?? 0) : (a[0] ?? 0);
      const y1 = rel ? cy + (a[1] ?? 0) : (a[1] ?? 0);
      const x2 = rel ? cx + (a[2] ?? 0) : (a[2] ?? 0);
      const y2 = rel ? cy + (a[3] ?? 0) : (a[3] ?? 0);
      const cubic = quadToCubic(cx, cy, x1, y1, x2, y2);
      ops.push(appendBezierCurve(cubic[0], cubic[1], cubic[2], cubic[3], cubic[4], cubic[5]));
      prevCx = x1;
      prevCy = y1;
      cx = x2;
      cy = y2;
    } else if (cmd === "Z") {
      ops.push(closePath());
      cx = startX;
      cy = startY;
    }
    prevCmd = cmd;
  }
  return ops;
}

export function parsePlaybookPdfSvg(svg: string): PlaybookPdfSvgIcon | null {
  const view = svg.match(/viewBox="([^"]+)"/);
  const parts =
    view?.[1]
      ?.trim()
      .split(/[\s,]+/)
      .map(Number) ?? [];
  const viewWidth = parts[2] ?? 0;
  const viewHeight = parts[3] ?? 0;
  if (!(viewWidth > 0) || !(viewHeight > 0)) return null;
  const paths: PlaybookPdfSvgIcon["paths"] = [];
  for (const match of svg.matchAll(/<path\b([^>]*)\/?>/g)) {
    const attrs = match[1] ?? "";
    const d = attrs.match(/\sd="([^"]+)"/)?.[1];
    if (!d) continue;
    const evenOdd = /fill-rule="evenodd"/.test(attrs) || /clip-rule="evenodd"/.test(attrs);
    const opacity = Number(attrs.match(/fill-opacity="([^"]+)"/)?.[1] ?? "1");
    paths.push({ d, evenOdd, opacity: Number.isFinite(opacity) ? opacity : 1 });
  }
  return paths.length > 0 ? { viewWidth, viewHeight, paths } : null;
}

export function drawPlaybookPdfSvgIcon(
  page: PDFPage,
  icon: PlaybookPdfSvgIcon,
  at: { x: number; y: number },
  size: number,
  color: RGB,
  opacity = 1,
): void {
  const scaleTo = size / Math.max(icon.viewWidth, icon.viewHeight);
  const w = icon.viewWidth * scaleTo;
  const h = icon.viewHeight * scaleTo;
  const originX = at.x - w / 2;
  const originY = at.y + h / 2;
  for (const path of icon.paths) {
    const ops = playbookPdfSvgPathOperators(path.d);
    page.pushOperators(pushGraphicsState(), translate(originX, originY), scale(scaleTo, -scaleTo));
    playbookPdfFillPath(page, ops, color, opacity * path.opacity, path.evenOdd);
    page.pushOperators(popGraphicsState());
  }
}
