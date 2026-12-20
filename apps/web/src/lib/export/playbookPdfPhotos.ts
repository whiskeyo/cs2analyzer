import type { PDFImage } from "pdf-lib";
import {
  PLAYBOOK_PDF_BODY_SIZE,
  PLAYBOOK_PDF_LINE_GAP,
  PLAYBOOK_PDF_PHOTO_BACK,
  PLAYBOOK_PDF_PHOTO_BACK_ARROW_SIZE,
  PLAYBOOK_PDF_PHOTO_MAX_HEIGHT,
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
  type PlaybookPdfWriter,
} from "./playbookPdfLayout";
import {
  drawPlaybookPdfPhotoBackArrow,
  playbookPdfPhotoBackPlacement,
} from "./playbookPdfPhotoBack";
import { playbookReportPhotoCaption, type PlaybookReportPhoto } from "./playbookReport";

export interface PlaybookPdfPhotoDest {
  page: PlaybookPdfWriter["page"];
  y: number;
}

export interface PlaybookPdfPhotoNav {
  dests: Map<string, PlaybookPdfPhotoDest>;
  backHits: PdfLinkHit[];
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

export function drawPlaybookPdfPhotos(
  writer: PlaybookPdfWriter,
  photos: readonly PlaybookReportPhoto[],
  embedded: ReadonlyMap<string, PDFImage>,
): PlaybookPdfPhotoNav {
  const dests = new Map<string, PlaybookPdfPhotoDest>();
  const backHits: PdfLinkHit[] = [];
  for (const photo of photos) {
    const image = embedded.get(photo.id);
    if (!image) continue;
    const dims = image.scaleToFit(writer.layout.contentWidth, PLAYBOOK_PDF_PHOTO_MAX_HEIGHT);
    const described = (photo.description?.trim() ?? "") !== "";
    const captionSize = described ? PLAYBOOK_PDF_BODY_SIZE : PLAYBOOK_PDF_SMALL_SIZE;
    const captionColor = described ? writer.colors.ink : writer.colors.muted;
    const caption = wrapPdfText(
      writer.fonts.regular,
      playbookReportPhotoCaption(photo),
      captionSize,
      writer.layout.contentWidth,
    );
    const captionH = Math.max(caption.length, 1) * playbookPdfLineHeight(captionSize);
    if (described) {
      ensurePlaybookPdfSpace(writer, dims.height + PLAYBOOK_PDF_LINE_GAP);
      dests.set(photo.id, { page: writer.page, y: writer.y });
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
      drawPlaybookPdfLines(writer, caption, captionSize, writer.fonts.regular, captionColor);
      drawPlaybookPdfGap(writer, PLAYBOOK_PDF_LINE_GAP);
      continue;
    }
    ensurePlaybookPdfSpace(writer, captionH + dims.height + PLAYBOOK_PDF_LINE_GAP);
    dests.set(photo.id, { page: writer.page, y: writer.y });
    drawPlaybookPdfLines(writer, caption, captionSize, writer.fonts.regular, captionColor);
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
