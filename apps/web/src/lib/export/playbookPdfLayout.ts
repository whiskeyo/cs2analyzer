import type { PDFFont, PDFPage, RGB } from "pdf-lib";
import { PLAYBOOK_PDF_LINE_GAP, PLAYBOOK_PDF_MARGIN, PLAYBOOK_PDF_SECTION_GAP } from "./constants";

export interface PlaybookPdfFonts {
  regular: PDFFont;
  bold: PDFFont;
}

export interface PlaybookPdfPalette {
  bg: RGB;
  ink: RGB;
  muted: RGB;
}

export interface PlaybookPdfLayout {
  width: number;
  height: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
  contentWidth: number;
}

export interface PlaybookPdfWriter {
  page: PDFPage;
  y: number;
  fonts: PlaybookPdfFonts;
  colors: PlaybookPdfPalette;
  layout: PlaybookPdfLayout;
  footer: string;
  footerUri: string;
  PDFString: (typeof import("pdf-lib"))["PDFString"];
  degrees: (typeof import("pdf-lib"))["degrees"];
  addPage: () => PDFPage;
}

export function playbookPdfLineHeight(size: number): number {
  return size + PLAYBOOK_PDF_LINE_GAP;
}

export function makePlaybookPdfLayout(width: number, height: number): PlaybookPdfLayout {
  const left = PLAYBOOK_PDF_MARGIN;
  const right = width - PLAYBOOK_PDF_MARGIN;
  return {
    width,
    height,
    left,
    right,
    top: height - PLAYBOOK_PDF_MARGIN,
    bottom: PLAYBOOK_PDF_MARGIN,
    contentWidth: right - left,
  };
}

export function ensurePlaybookPdfSpace(writer: PlaybookPdfWriter, needed: number): void {
  if (writer.y - needed >= writer.layout.bottom) return;
  writer.page = writer.addPage();
  writer.y = writer.layout.top;
}

export function drawPlaybookPdfLines(
  writer: PlaybookPdfWriter,
  lines: string[],
  size: number,
  font: PDFFont,
  color: RGB,
): void {
  const height = playbookPdfLineHeight(size);
  for (const line of lines) {
    ensurePlaybookPdfSpace(writer, height);
    if (line !== "") {
      writer.page.drawText(line, {
        x: writer.layout.left,
        y: writer.y - size,
        size,
        font,
        color,
      });
    }
    writer.y -= height;
  }
}

export function drawPlaybookPdfGap(
  writer: PlaybookPdfWriter,
  gap = PLAYBOOK_PDF_SECTION_GAP,
): void {
  writer.y -= gap;
}

export function centerOnContent(left: number, contentWidth: number, width: number): number {
  return left + (contentWidth - width) / 2;
}
