import { inflateSync } from "node:zlib";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { newPlaybook, setPageImages } from "@/lib/playbook/pages";
import { PLAYBOOK_PDF_MARGIN } from "./constants";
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

/** 16×9 PNG so PDF layout can keep a screenshot aspect. */
const WIDE_PNG = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAABAAAAAJCAIAAAC0SDtlAAAAFElEQVR42mM4oaFBEmIY1TAoNAAADHGdgXhg4zAAAAAASUVORK5CYII=",
    "base64",
  ),
);

function decodePdfHex(hex: string): string {
  const clean = hex.replace(/\s+/g, "");
  let out = "";
  for (let i = 0; i + 1 < clean.length; i += 2) {
    out += String.fromCharCode(Number.parseInt(clean.slice(i, i + 2), 16));
  }
  return out;
}

function decodeUtf16BeHex(hex: string): string {
  const clean = hex.replace(/\s+/g, "");
  const units: number[] = [];
  for (let i = 0; i + 3 < clean.length; i += 4) {
    units.push(Number.parseInt(clean.slice(i, i + 4), 16));
  }
  return String.fromCharCode(...units);
}

function parseToUnicode(cmap: string): Map<number, string> {
  const map = new Map<number, string>();
  for (const pair of cmap.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
    map.set(Number.parseInt(pair[1] ?? "", 16), decodeUtf16BeHex(pair[2] ?? ""));
  }
  return map;
}

function decodeTj(hex: string, maps: Map<number, string>[]): string {
  const clean = hex.replace(/\s+/g, "");
  if (maps.length === 0 || clean.length % 4 !== 0) return decodePdfHex(clean);
  const outs: string[] = [];
  for (const map of maps) {
    let out = "";
    let mapped = 0;
    const total = clean.length / 4;
    for (let i = 0; i < clean.length; i += 4) {
      const cid = Number.parseInt(clean.slice(i, i + 4), 16);
      const ch = map.get(cid);
      if (ch == null) continue;
      out += ch;
      mapped += 1;
    }
    if (mapped === total && out !== "") outs.push(out);
  }
  if (outs.length > 0) return outs.join("\n");
  let out = "";
  let mapped = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const cid = Number.parseInt(clean.slice(i, i + 4), 16);
    const ch = maps.map((entry) => entry.get(cid)).find((value) => value != null);
    if (ch == null) continue;
    out += ch;
    mapped += 1;
  }
  return mapped > 0 ? out : decodePdfHex(clean);
}

function pdfDrawnText(bytes: Uint8Array): string {
  const raw = Buffer.from(bytes);
  const latin1 = raw.toString("latin1");
  const maps: Map<number, string>[] = [];
  const texts: string[] = [];
  const headerRe = /\/Length\s+(\d+)[\s\S]*?stream\r?\n/g;
  for (const match of latin1.matchAll(headerRe)) {
    const length = Number(match[1]);
    const start = (match.index ?? 0) + match[0].length;
    if (!Number.isFinite(length) || start + length > raw.length) continue;
    try {
      const inflated = inflateSync(raw.subarray(start, start + length)).toString("latin1");
      if (inflated.includes("beginbfchar") || inflated.includes("begincmap")) {
        maps.push(parseToUnicode(inflated));
      }
    } catch {
      // image / already-raw stream
    }
  }
  for (const match of latin1.matchAll(headerRe)) {
    const length = Number(match[1]);
    const start = (match.index ?? 0) + match[0].length;
    if (!Number.isFinite(length) || start + length > raw.length) continue;
    try {
      const inflated = inflateSync(raw.subarray(start, start + length)).toString("latin1");
      if (inflated.includes("beginbfchar") || inflated.includes("begincmap")) continue;
      if (!/(?:Tj|TJ)\b/.test(inflated)) continue;
      for (const hex of inflated.matchAll(/<([0-9A-Fa-f]+)>/g)) {
        texts.push(decodeTj(hex[1] ?? "", maps));
      }
    } catch {
      // image / already-raw stream
    }
  }
  return texts.join("\n");
}

function pdfPageContents(bytes: Uint8Array): string[] {
  const raw = Buffer.from(bytes);
  const latin1 = raw.toString("latin1");
  const pages: string[] = [];
  const headerRe = /\/Length\s+(\d+)[\s\S]*?stream\r?\n/g;
  for (const match of latin1.matchAll(headerRe)) {
    const length = Number(match[1]);
    const start = (match.index ?? 0) + match[0].length;
    if (!Number.isFinite(length) || start + length > raw.length) continue;
    try {
      const inflated = inflateSync(raw.subarray(start, start + length)).toString("latin1");
      if (inflated.includes("beginbfchar") || inflated.includes("begincmap")) continue;
      if (/(?:Tj|TJ|Do)\b/.test(inflated)) pages.push(inflated);
    } catch {
      // image / already-raw stream
    }
  }
  return pages;
}

function pdfImageBoxes(content: string): { x: number; y: number; width: number; height: number }[] {
  const boxes: { x: number; y: number; width: number; height: number }[] = [];
  const re =
    /1 0 0 1 ([\d.]+) ([\d.]+) cm\s+1 0 0 1 0 0 cm\s+([\d.]+) 0 0 ([\d.]+) 0 0 cm\s+1 0 0 1 0 0 cm\s+\/Image-[^\s]+ Do/g;
  for (const match of content.matchAll(re)) {
    boxes.push({
      x: Number(match[1]),
      y: Number(match[2]),
      width: Number(match[3]),
      height: Number(match[4]),
    });
  }
  return boxes;
}

function pdfPhotoPages(bytes: Uint8Array): string[] {
  return pdfPageContents(bytes).filter((content) => /1 -1 0[\d.\s]+Tm/.test(content));
}

function pdfTextYs(content: string): number[] {
  return [...content.matchAll(/1 0 0 1 [\d.]+ ([\d.]+) Tm/g)].map((match) => Number(match[1]));
}

describe("playbook PDF photo descriptions", () => {
  it("draws a multi-line photo description instead of the filename", async () => {
    let book = newPlaybook("de_mirage", "A execs");
    const page = book.pages[0]!;
    book = setPageImages(book, page.id, [
      {
        id: "img-1",
        name: "IMG_4021.png",
        mime: "image/png",
        x: 10,
        y: 20,
        description: "Stand at T spawn.\nJumpthrow the window smoke.",
      },
    ]);
    const bytes = await buildPlaybookPdf(
      playbookReport(book, EXPORTED_AT),
      { [page.id]: { upper: TINY_PNG } },
      "dark",
      { "img-1": TINY_PNG },
    );
    const text = pdfDrawnText(bytes);
    expect(text).toContain("Stand at T spawn.");
    expect(text).toContain("Jumpthrow the window smoke.");
    expect(text).not.toContain("IMG_4021.png");
  });

  it("wraps a long photo description onto later PDF pages", async () => {
    let book = newPlaybook("de_mirage", "A execs");
    const page = book.pages[0]!;
    const description = Array.from({ length: 80 }, (_, i) => `Throw note line ${i + 1}.`).join(
      "\n",
    );
    book = setPageImages(book, page.id, [
      {
        id: "img-1",
        name: "IMG_4021.png",
        mime: "image/png",
        x: 10,
        y: 20,
        description,
      },
    ]);
    const bytes = await buildPlaybookPdf(
      playbookReport(book, EXPORTED_AT),
      { [page.id]: { upper: TINY_PNG } },
      "dark",
      { "img-1": TINY_PNG },
    );
    const text = pdfDrawnText(bytes);
    expect(text).toContain("Throw note line 1.");
    expect(text).toContain("Throw note line 80.");
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBeGreaterThan(2);
  });

  it("draws a photo title and multi-line description above the screenshot", async () => {
    let book = newPlaybook("de_mirage", "A execs");
    const page = book.pages[0]!;
    book = setPageImages(book, page.id, [
      {
        id: "img-1",
        name: "IMG_4021.png",
        mime: "image/png",
        x: 10,
        y: 20,
        title: "Window smoke",
        description: "Stand at T spawn.\nJumpthrow the window smoke.",
      },
    ]);
    const bytes = await buildPlaybookPdf(
      playbookReport(book, EXPORTED_AT),
      { [page.id]: { upper: TINY_PNG } },
      "dark",
      { "img-1": WIDE_PNG },
    );
    const text = pdfDrawnText(bytes);
    expect(text).toContain("Window smoke");
    expect(text).toContain("Stand at T spawn.");
    expect(text).toContain("Jumpthrow the window smoke.");
    expect(text).not.toContain("IMG_4021.png");

    const photoPage = pdfPhotoPages(bytes).find((content) => pdfImageBoxes(content).length === 1);
    expect(photoPage).toBeDefined();
    const image = pdfImageBoxes(photoPage ?? "")[0]!;
    const textYs = pdfTextYs(photoPage ?? "").filter((y) => y > PLAYBOOK_PDF_MARGIN);
    expect(textYs.length).toBeGreaterThan(0);
    expect(Math.min(...textYs)).toBeGreaterThan(image.y + image.height);
  });

  it("falls back to the filename above the photo when title and description are empty", async () => {
    let book = newPlaybook("de_mirage", "A execs");
    const page = book.pages[0]!;
    book = setPageImages(book, page.id, [
      {
        id: "img-1",
        name: "window-lineup.png",
        mime: "image/png",
        x: 10,
        y: 20,
      },
    ]);
    const bytes = await buildPlaybookPdf(
      playbookReport(book, EXPORTED_AT),
      { [page.id]: { upper: TINY_PNG } },
      "dark",
      { "img-1": WIDE_PNG },
    );
    expect(pdfDrawnText(bytes)).toContain("window-lineup.png");
    const photoPage = pdfPhotoPages(bytes).find((content) => pdfImageBoxes(content).length === 1);
    const image = pdfImageBoxes(photoPage ?? "")[0]!;
    expect(
      Math.min(...pdfTextYs(photoPage ?? "").filter((y) => y > PLAYBOOK_PDF_MARGIN)),
    ).toBeGreaterThan(image.y + image.height);
  });

  it("fits two 16:9 screenshots with captions on one A4 photo page", async () => {
    let book = newPlaybook("de_mirage", "A execs");
    const page = book.pages[0]!;
    book = setPageImages(book, page.id, [
      {
        id: "img-1",
        name: "IMG_4021.png",
        mime: "image/png",
        x: 10,
        y: 20,
        title: "Window smoke",
        description: "Stand at T spawn.\nJumpthrow the window smoke.",
      },
      {
        id: "img-2",
        name: "IMG_4022.png",
        mime: "image/png",
        x: 30,
        y: 40,
        title: "Stairs smoke",
        description: "Stand on the box.\nLeft click when the smoke blooms.",
      },
    ]);
    const bytes = await buildPlaybookPdf(
      playbookReport(book, EXPORTED_AT),
      { [page.id]: { upper: TINY_PNG } },
      "dark",
      { "img-1": WIDE_PNG, "img-2": WIDE_PNG },
    );
    const text = pdfDrawnText(bytes);
    expect(text).toContain("Window smoke");
    expect(text).toContain("Stairs smoke");
    expect(text).toContain("Go back to strat");

    const twoUp = pdfPhotoPages(bytes).find((content) => pdfImageBoxes(content).length === 2);
    expect(twoUp).toBeDefined();
    for (const image of pdfImageBoxes(twoUp ?? "")) {
      expect(image.width / image.height).toBeCloseTo(16 / 9, 2);
    }
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(3);
  });

  it("starts the next photo on a later page when the first caption is long", async () => {
    let book = newPlaybook("de_mirage", "A execs");
    const page = book.pages[0]!;
    const description = Array.from({ length: 40 }, (_, i) => `Throw note line ${i + 1}.`).join(
      "\n",
    );
    book = setPageImages(book, page.id, [
      {
        id: "img-1",
        name: "IMG_4021.png",
        mime: "image/png",
        x: 10,
        y: 20,
        title: "Window smoke",
        description,
      },
      {
        id: "img-2",
        name: "IMG_4022.png",
        mime: "image/png",
        x: 30,
        y: 40,
        title: "Stairs smoke",
        description: "Stand on the box.",
      },
    ]);
    const bytes = await buildPlaybookPdf(
      playbookReport(book, EXPORTED_AT),
      { [page.id]: { upper: TINY_PNG } },
      "dark",
      { "img-1": WIDE_PNG, "img-2": WIDE_PNG },
    );
    const text = pdfDrawnText(bytes);
    expect(text).toContain("Throw note line 1.");
    expect(text).toContain("Throw note line 40.");
    expect(text).toContain("Stairs smoke");
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBeGreaterThan(3);
  });
});
