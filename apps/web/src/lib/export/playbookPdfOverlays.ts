import type { PDFFont, PDFPage } from "pdf-lib";
import { visibleDrawings } from "@/lib/notes/note";
import type { Note } from "@/lib/notes/types";
import { shouldShowPawnLegend, visiblePieces } from "@/lib/playbook/legend";
import type { MapCalibration } from "@/lib/replay/replayTypes";
import type { PlaybookPdfIcons } from "./playbookPdfIcons";
import { playbookPdfClipStill, playbookPdfUnclip } from "./playbookPdfInk";
import { paintArrow, paintPen, paintText } from "./playbookPdfOverlayDrawings";
import { paintRadarFx, paintRadarFxTop } from "./playbookPdfOverlayFx";
import { paintPiece } from "./playbookPdfOverlayPieces";
import { paintImagePin, paintLegend, paintYouTubePin } from "./playbookPdfOverlayPins";
import { canvasOf, type PlaybookPdfPainter } from "./playbookPdfPainter";
import { playbookPdfSnapshotScale, type PlaybookPdfStillRect } from "./playbookPdfSpace";
import type { PlaybookReportClip, PlaybookReportPhoto } from "./playbookReport";

export interface PlaybookPdfOverlayFloor {
  note: Note;
  photos: readonly PlaybookReportPhoto[];
  clips: readonly PlaybookReportClip[];
}

/** Draw playbook overlays as native PDF vectors on top of a map still. */
export function drawPlaybookPdfOverlays(
  page: PDFPage,
  still: PlaybookPdfStillRect,
  floor: PlaybookPdfOverlayFloor,
  cal: MapCalibration | undefined,
  font: PDFFont,
  bold: PDFFont,
  icons: PlaybookPdfIcons,
): void {
  const painter: PlaybookPdfPainter = {
    page,
    still,
    cal,
    scale: playbookPdfSnapshotScale(still),
    font,
    bold,
    icons,
  };
  playbookPdfClipStill(page, still);
  const photos = floor.photos;
  photos.forEach((photo, i) => {
    paintImagePin(painter, canvasOf(painter, photo.x, photo.y), photos.length < 2 ? null : i + 1);
  });
  for (const drawing of visibleDrawings(floor.note, null)) {
    if (drawing.type === "pen") paintPen(painter, drawing);
    else if (drawing.type === "arrow") paintArrow(painter, drawing);
    else paintText(painter, drawing);
  }
  if (floor.note.radarFx) paintRadarFx(painter, floor.note.radarFx, floor.note);
  const pieces = visiblePieces(floor.note);
  const hidePawnNames = shouldShowPawnLegend(pieces);
  for (const piece of pieces) paintPiece(painter, piece, hidePawnNames);
  if (floor.note.radarFx) paintRadarFxTop(painter, floor.note.radarFx);
  floor.clips.forEach((clip, i) => {
    paintYouTubePin(
      painter,
      canvasOf(painter, clip.x, clip.y),
      floor.clips.length < 2 ? null : i + 1,
    );
  });
  paintLegend(painter, floor.note);
  playbookPdfUnclip(page);
}
