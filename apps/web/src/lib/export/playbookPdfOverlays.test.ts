import { inflateSync } from "node:zlib";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { emptyNote } from "@/lib/notes/note";
import { COLOR_PRESETS } from "@/lib/notes/palettes";
import type { NoteRadarFx } from "@/lib/notes/types";
import { newPlaybook } from "@/lib/playbook/pages";
import { UNIT_CALIBRATION } from "@/lib/testing/fixtures";
import { PLAYBOOK_PDF_RADAR_SIZE } from "./constants";
import { buildPlaybookPdf } from "./pdfDocument";
import { playbookReport } from "./playbookReport";

const EXPORTED_AT = Date.UTC(2026, 8, 12, 15, 0, 0);

/** 1×1 PNG (red). */
const TINY_PNG = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  ),
);

function pdfInflatedText(bytes: Uint8Array): string {
  const raw = Buffer.from(bytes);
  const latin1 = raw.toString("latin1");
  const headerRe = /\/Length\s+(\d+)[\s\S]*?stream\r?\n/g;
  const chunks: string[] = [latin1];
  for (const match of latin1.matchAll(headerRe)) {
    const length = Number(match[1]);
    const start = (match.index ?? 0) + match[0].length;
    if (!Number.isFinite(length) || start + length > raw.length) continue;
    try {
      chunks.push(inflateSync(raw.subarray(start, start + length)).toString("latin1"));
    } catch {
      // image / font stream
    }
  }
  return chunks.join("\n");
}

function pdfContentStreams(bytes: Uint8Array): string {
  const raw = Buffer.from(bytes);
  const latin1 = raw.toString("latin1");
  const headerRe = /\/Length\s+(\d+)[\s\S]*?stream\r?\n/g;
  const chunks: string[] = [];
  for (const match of latin1.matchAll(headerRe)) {
    const length = Number(match[1]);
    const start = (match.index ?? 0) + match[0].length;
    if (!Number.isFinite(length) || start + length > raw.length) continue;
    try {
      const inflated = inflateSync(raw.subarray(start, start + length)).toString("latin1");
      if (inflated.includes("beginbfchar") || inflated.includes("begincmap")) continue;
      if (!/(?:\bRG\b|\bre\b|\bS\b|\bTj\b|\bW\b)/.test(inflated)) continue;
      chunks.push(inflated);
    } catch {
      // image / font stream
    }
  }
  return chunks.join("\n");
}

function emptyRadarFx(): NoteRadarFx {
  return {
    deaths: [],
    opening: null,
    tracers: [],
    trails: [],
    heatmap: [],
    summary: [],
    cone: null,
    hits: [],
    flashes: [],
  };
}

function overlayBook() {
  const book = newPlaybook("de_mirage", "A execs");
  const page = book.pages[0]!;
  const neon = COLOR_PRESETS[0]!.colors[2]!;
  page.note = {
    ...emptyNote(),
    drawings: [
      {
        type: "pen",
        color: neon,
        points: [
          { x: 80, y: 900 },
          { x: 140, y: 860 },
          { x: 200, y: 880 },
          { x: 260, y: 820 },
        ],
      },
      {
        type: "arrow",
        color: COLOR_PRESETS[1]!.colors[0]!,
        from: { x: 300, y: 700 },
        to: { x: 420, y: 640 },
      },
      { type: "text", color: "#ffe600", x: 500, y: 500, text: "A site" },
    ],
    pieces: [
      {
        id: "p1",
        kind: "pawn",
        x: 180,
        y: 780,
        yaw: 90,
        side: "T",
        color: COLOR_PRESETS[2]!.colors[0]!,
        label: "entry",
      },
      {
        id: "s1",
        kind: "smoke",
        x: 220,
        y: 740,
        trail: [
          { x: 120, y: 820 },
          { x: 170, y: 780 },
        ],
      },
      { id: "f1", kind: "flash", x: 260, y: 700, nadeStyle: "effect" },
      { id: "h1", kind: "he", x: 310, y: 680, nadeStyle: "effect" },
      { id: "m1", kind: "molotov", x: 360, y: 660, nadeStyle: "effect" },
      { id: "b1", kind: "bomb", x: 400, y: 620 },
    ],
    radarFx: {
      deaths: [],
      opening: null,
      tracers: [],
      trails: [
        {
          color: "#3dff6e",
          points: [
            { x: 90, y: 880 },
            { x: 150, y: 840 },
            { x: 210, y: 800 },
          ],
        },
      ],
      heatmap: [],
      summary: [],
      cone: null,
      hits: [],
      flashes: [],
    },
  };
  page.videos = [
    {
      id: "v1",
      videoId: "abcdefghijk",
      url: "https://www.youtube.com/watch?v=abcdefghijk",
      title: "Window lineup",
      x: 40,
      y: 980,
    },
  ];
  page.images = [
    {
      id: "img-1",
      name: "window-lineup.png",
      mime: "image/png",
      x: 60,
      y: 960,
    },
  ];
  return { book, pageId: page.id };
}

describe("playbook PDF vector overlays", () => {
  it("draws Pen strokes, arrows, and text as PDF paths instead of baking them into the still", async () => {
    const { book, pageId } = overlayBook();
    const bytes = await buildPlaybookPdf(
      playbookReport(book, EXPORTED_AT),
      { [pageId]: { upper: TINY_PNG } },
      "dark",
      { "img-1": TINY_PNG },
      UNIT_CALIBRATION,
    );
    const content = pdfContentStreams(bytes);
    expect(content).toMatch(/\bW\s+n\b/);
    expect(content).toMatch(/\bS\b/);
    expect(content).toMatch(/\b(c|v|y)\b/);
    expect(content).toMatch(/\bf\b/);
    const loaded = await PDFDocument.load(bytes);
    expect(loaded.getPageCount()).toBeGreaterThan(1);
  });

  it("emits native text for labels and keeps palette stroke colours", async () => {
    const { book, pageId } = overlayBook();
    const bytes = await buildPlaybookPdf(
      playbookReport(book, EXPORTED_AT),
      { [pageId]: { upper: TINY_PNG } },
      "dark",
      {},
      UNIT_CALIBRATION,
    );
    const content = pdfContentStreams(bytes);
    expect(content).toMatch(/Tj|TJ/);
    const neon = COLOR_PRESETS[0]!.colors[2]!;
    const want = {
      r: Number.parseInt(neon.slice(1, 3), 16) / 255,
      g: Number.parseInt(neon.slice(3, 5), 16) / 255,
      b: Number.parseInt(neon.slice(5, 7), 16) / 255,
    };
    const strokes = [...content.matchAll(/([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)\s+RG/g)];
    expect(
      strokes.some(
        (row) =>
          Math.abs(Number(row[1]) - want.r) < 0.002 &&
          Math.abs(Number(row[2]) - want.g) < 0.002 &&
          Math.abs(Number(row[3]) - want.b) < 0.002,
      ),
    ).toBe(true);
  });

  it("clips overlays to the radar still so edge strokes cannot leave the map frame", async () => {
    const { book, pageId } = overlayBook();
    book.pages[0]!.note.drawings = [
      {
        type: "pen",
        color: "#ffffff",
        points: [
          { x: -400, y: 1400 },
          { x: 1600, y: -400 },
        ],
      },
    ];
    const bytes = await buildPlaybookPdf(
      playbookReport(book, EXPORTED_AT),
      { [pageId]: { upper: TINY_PNG } },
      "dark",
      {},
      UNIT_CALIBRATION,
    );
    const content = pdfContentStreams(bytes);
    expect(content).toMatch(/\bq\b[\s\S]*\bre\b[\s\S]*\bW\s+n\b[\s\S]*\bQ\b/);
  });

  it("draws grenade trails, utility effects, pawns, bomb, and pins as vectors", async () => {
    const { book, pageId } = overlayBook();
    const bytes = await buildPlaybookPdf(
      playbookReport(book, EXPORTED_AT),
      { [pageId]: { upper: TINY_PNG } },
      "dark",
      { "img-1": TINY_PNG },
      UNIT_CALIBRATION,
    );
    const content = pdfContentStreams(bytes);
    expect(content).toMatch(/\bca\b|\bCA\b|\/GS/);
    expect(content).toMatch(/\bc\b/);
    expect((content.match(/\bS\b/g) ?? []).length).toBeGreaterThan(4);
    expect((content.match(/\bf\b/g) ?? []).length).toBeGreaterThan(4);
  });

  it("paints lower-floor overlays on the lower still", async () => {
    const book = newPlaybook("de_nuke", "Nuke execs");
    const page = book.pages[0]!;
    page.lowerNote = {
      ...emptyNote(),
      drawings: [
        {
          type: "pen",
          color: "#00f0ff",
          points: [
            { x: 100, y: 900 },
            { x: 180, y: 840 },
            { x: 240, y: 860 },
          ],
        },
      ],
    };
    const bytes = await buildPlaybookPdf(
      playbookReport(book, EXPORTED_AT),
      { [page.id]: { upper: TINY_PNG, lower: TINY_PNG } },
      "dark",
      {},
      { ...UNIT_CALIBRATION, lower_radar: "lower.png" },
    );
    const content = pdfContentStreams(bytes);
    expect(content).toMatch(/\bW\s+n\b/);
    expect(content).toMatch(/\bS\b/);
  });

  it("fills fx.cone with translucent ExtGState opacity instead of an opaque wedge", async () => {
    const book = newPlaybook("de_mirage", "Cone");
    const page = book.pages[0]!;
    page.note = {
      ...emptyNote(),
      radarFx: {
        ...emptyRadarFx(),
        cone: { x: 180, y: 780, yaw: 90, radius: 78, color: "rgba(91,159,214,0.18)" },
      },
    };
    const bytes = await buildPlaybookPdf(
      playbookReport(book, EXPORTED_AT),
      { [page.id]: { upper: TINY_PNG } },
      "dark",
      {},
      UNIT_CALIBRATION,
    );
    const text = pdfInflatedText(bytes);
    expect(text).toMatch(/\/Type\s+\/ExtGState[\s\S]*\/ca\s+0\.18\b/);
    expect(text).toMatch(/\/CA\s+0\.18\b/);
    expect(text).toMatch(/0\.3568627450980392\s+0\.6235294117647059\s+0\.8392156862745098\s+rg/);
  });

  it("scales kill-line dashes with the radar still width", async () => {
    const book = newPlaybook("de_mirage", "Kill dash");
    const page = book.pages[0]!;
    page.note = {
      ...emptyNote(),
      radarFx: {
        ...emptyRadarFx(),
        deaths: [
          {
            x: 200,
            y: 800,
            line: {
              from: { x: 120, y: 860 },
              to: { x: 200, y: 800 },
              color: "#5b9fd6",
              alpha: 0.85,
              lineWidth: 1.6,
            },
          },
        ],
      },
    };
    const bytes = await buildPlaybookPdf(
      playbookReport(book, EXPORTED_AT),
      { [page.id]: { upper: TINY_PNG } },
      "dark",
      {},
      UNIT_CALIBRATION,
    );
    const text = pdfInflatedText(bytes);
    const still = text.match(/([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)\s+re\s+W\s+n/);
    expect(still).not.toBeNull();
    const scale = Number(still![3]) / PLAYBOOK_PDF_RADAR_SIZE;
    const dash = text.match(/\[([0-9.]+)\s+([0-9.]+)\]\s+0\s+d/);
    expect(dash).not.toBeNull();
    expect(Number(dash![1])).toBeCloseTo(7 * scale, 5);
    expect(Number(dash![2])).toBeCloseTo(5 * scale, 5);
  });
});
