import { inflateSync } from "node:zlib";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { newPlaybook, setPageImages } from "@/lib/playbook/pages";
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
});
