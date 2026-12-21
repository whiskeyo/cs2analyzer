import type { PDFImage } from "pdf-lib";
import {
  PLAYBOOK_PDF_BODY_SIZE,
  PLAYBOOK_PDF_HEADING_SIZE,
  PLAYBOOK_PDF_LINE_GAP,
  PLAYBOOK_PDF_PHOTO_ASPECT_HEIGHT,
  PLAYBOOK_PDF_PHOTO_ASPECT_WIDTH,
  PLAYBOOK_PDF_PHOTO_BACK,
  PLAYBOOK_PDF_PHOTO_BACK_ARROW_SIZE,
  PLAYBOOK_PDF_PHOTO_CAPTION_LINES,
  PLAYBOOK_PDF_PHOTOS_PER_PAGE,
  PLAYBOOK_PDF_SECTION_GAP,
  PLAYBOOK_PDF_SMALL_SIZE,
} from "./constants";
import type { PdfLinkHit } from "./pdfLinks";
import { wrapPdfText } from "./pdfText";
import {
  centerOnContent,
  drawPlaybookPdfGap,
  drawPlaybookPdfLines,
  ensurePlaybookPdfSpace,
  playbookPdfLineHeight,
  type PlaybookPdfLayout,
  type PlaybookPdfWriter,
} from "./playbookPdfLayout";
import {
  drawPlaybookPdfPhotoBackArrow,
  playbookPdfPhotoBackPlacement,
} from "./playbookPdfPhotoBack";
import type { PlaybookReportPhoto } from "./playbookReport";

export interface PlaybookPdfPhotoDest {
  page: PlaybookPdfWriter["page"];
  y: number;
}

export interface PlaybookPdfPhotoNav {
  dests: Map<string, PlaybookPdfPhotoDest>;
  backHits: PdfLinkHit[];
}

/** Fit a 16:9 still so two captioned photos share one A4 page. */
export function playbookPdfPhotoMaxSize(layout: PlaybookPdfLayout): { maxW: number; maxH: number } {
  const pageH = layout.top - layout.bottom;
  const slotH = pageH / PLAYBOOK_PDF_PHOTOS_PER_PAGE;
  const captionReserve =
    playbookPdfLineHeight(PLAYBOOK_PDF_HEADING_SIZE) +
    PLAYBOOK_PDF_PHOTO_CAPTION_LINES * playbookPdfLineHeight(PLAYBOOK_PDF_BODY_SIZE) +
    PLAYBOOK_PDF_LINE_GAP +
    PLAYBOOK_PDF_SECTION_GAP;
  const sixteenNine =
    (layout.contentWidth * PLAYBOOK_PDF_PHOTO_ASPECT_HEIGHT) / PLAYBOOK_PDF_PHOTO_ASPECT_WIDTH;
  return {
    maxW: layout.contentWidth,
    maxH: Math.min(slotH - captionReserve, sixteenNine),
  };
}

function drawPhotoBack(
  writer: PlaybookPdfWriter,
  photoY: number,
  photoHeight: number,
  backHits: PdfLinkHit[],
): void {
  const backSize = PLAYBOOK_PDF_SMALL_SIZE;
  const backLabel = PLAYBOOK_PDF_PHOTO_BACK;
  const labelWidth = writer.fonts.regular.widthOfTextAtSize(backLabel, backSize);
  const back = playbookPdfPhotoBackPlacement(
    { y: photoY, height: photoHeight },
    labelWidth,
    backSize,
  );
  writer.page.drawText(backLabel, {
    x: back.textX,
    y: back.textY,
    size: backSize,
    font: writer.fonts.regular,
    color: writer.colors.muted,
    rotate: writer.degrees(90),
  });
  drawPlaybookPdfPhotoBackArrow(
    writer.page,
    back.arrowX,
    back.arrowY,
    PLAYBOOK_PDF_PHOTO_BACK_ARROW_SIZE,
    writer.colors.muted,
  );
  backHits.push({
    page: writer.page,
    x: back.x,
    y: back.y,
    width: back.width,
    height: back.height,
  });
}

function photoCopy(photo: PlaybookReportPhoto): {
  title: string;
  body: string;
  bodySize: number;
  muted: boolean;
} {
  const title = photo.title?.trim() ?? "";
  const description = photo.description?.trim() ?? "";
  if (description !== "") {
    return {
      title,
      body: description,
      bodySize: PLAYBOOK_PDF_BODY_SIZE,
      muted: false,
    };
  }
  if (title !== "") {
    return { title, body: "", bodySize: PLAYBOOK_PDF_BODY_SIZE, muted: false };
  }
  return {
    title: "",
    body: photo.name,
    bodySize: PLAYBOOK_PDF_SMALL_SIZE,
    muted: true,
  };
}

export function drawPlaybookPdfPhotos(
  writer: PlaybookPdfWriter,
  photos: readonly PlaybookReportPhoto[],
  embedded: ReadonlyMap<string, PDFImage>,
): PlaybookPdfPhotoNav {
  const dests = new Map<string, PlaybookPdfPhotoDest>();
  const backHits: PdfLinkHit[] = [];
  const slot = playbookPdfPhotoMaxSize(writer.layout);
  const pageH = writer.layout.top - writer.layout.bottom;
  for (const photo of photos) {
    const image = embedded.get(photo.id);
    if (!image) continue;
    const dims = image.scaleToFit(slot.maxW, slot.maxH);
    const copy = photoCopy(photo);
    const titleLines =
      copy.title === ""
        ? []
        : wrapPdfText(
            writer.fonts.bold,
            copy.title,
            PLAYBOOK_PDF_HEADING_SIZE,
            writer.layout.contentWidth,
          );
    const bodyLines =
      copy.body === ""
        ? []
        : wrapPdfText(writer.fonts.regular, copy.body, copy.bodySize, writer.layout.contentWidth);
    const titleH = titleLines.length * playbookPdfLineHeight(PLAYBOOK_PDF_HEADING_SIZE);
    const bodyH = bodyLines.length * playbookPdfLineHeight(copy.bodySize);
    const headerH = titleH + bodyH;
    const headerGap = headerH > 0 ? PLAYBOOK_PDF_LINE_GAP : 0;
    const blockH = headerH + headerGap + dims.height;
    if (blockH <= pageH) {
      ensurePlaybookPdfSpace(writer, blockH);
    } else {
      const keepH =
        (titleLines.length > 0 ? playbookPdfLineHeight(PLAYBOOK_PDF_HEADING_SIZE) : 0) +
        (bodyLines.length > 0 ? playbookPdfLineHeight(copy.bodySize) : 0);
      ensurePlaybookPdfSpace(
        writer,
        Math.max(keepH, playbookPdfLineHeight(PLAYBOOK_PDF_SMALL_SIZE)),
      );
    }
    dests.set(photo.id, { page: writer.page, y: writer.y });
    if (titleLines.length > 0) {
      drawPlaybookPdfLines(
        writer,
        titleLines,
        PLAYBOOK_PDF_HEADING_SIZE,
        writer.fonts.bold,
        writer.colors.ink,
      );
    }
    if (bodyLines.length > 0) {
      drawPlaybookPdfLines(
        writer,
        bodyLines,
        copy.bodySize,
        writer.fonts.regular,
        copy.muted ? writer.colors.muted : writer.colors.ink,
      );
    }
    if (headerGap > 0) drawPlaybookPdfGap(writer, headerGap);
    if (writer.y - dims.height < writer.layout.bottom) {
      writer.page = writer.addPage();
      writer.y = writer.layout.top;
    }
    const photoY = writer.y - dims.height;
    writer.page.drawImage(image, {
      x: centerOnContent(writer.layout.left, writer.layout.contentWidth, dims.width),
      y: photoY,
      width: dims.width,
      height: dims.height,
    });
    writer.y -= dims.height;
    drawPhotoBack(writer, photoY, dims.height, backHits);
    drawPlaybookPdfGap(writer, PLAYBOOK_PDF_LINE_GAP);
  }
  return { dests, backHits };
}
