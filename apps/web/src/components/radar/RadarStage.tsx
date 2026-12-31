import { useLocation } from "react-router";
import { useState } from "react";
import { SnapshotDialog } from "@/components/playbook/SnapshotDialog";
import { SnapshotToast, type SnapshotToastInfo } from "@/components/playbook/SnapshotToast";
import {
  addBookmark,
  analyzerNotesLive,
  clearRoundDrawings,
  makeBookmark,
  noteForAnalyzerBoard,
  updateRoundNote,
} from "@/lib/notes";
import { COLOR_PRESETS } from "@/lib/notes/palettes";
import { isAggregatedView } from "@/lib/parse/seriesMode";
import { snapshotFromAnalyzer } from "@/lib/playbook/snapshot";
import { analyzerPawnLegend } from "@/lib/radar/pawnLegend";
import { currentRound } from "@/lib/replay/sample";
import { tickRate } from "@/lib/shared/constants";
import { useApp } from "@/lib/state/appState";
import { useUserSettings } from "@/lib/settings/useUserSettings";
import { emitTutorialCoachAction } from "@/lib/tutorial/coachAction";
import { isTutorialAnalyzerPath } from "@/lib/tutorial/query";
import { useStatsTimelinePanel } from "@/components/app/StatsTimelinePanel";
import { Hud } from "./Hud";
import { KillFeed } from "./KillFeed";
import { MapToolbar } from "./MapToolbar";
import { NadeLegend } from "./NadeLegend";
import { PawnLegend } from "./PawnLegend";
import { RadarCanvas } from "./RadarCanvas";
import { SpectatorEconomy } from "./SpectatorEconomy";

/**
 * Wires the radar column to the app stores. `RadarCanvas` and the overlays stay
 * prop-driven so they can be rendered without a provider.
 */
export function RadarStage() {
  const { session, playback, review, view, cal, habits, matchPaths } = useApp();
  const { settings } = useUserSettings();
  const { pathname } = useLocation();
  const timeline = useStatsTimelinePanel();
  const tutorialSnapshot = isTutorialAnalyzerPath(pathname);
  const [snapshot, setSnapshot] = useState<ReturnType<typeof snapshotFromAnalyzer> | null>(null);
  const [toast, setToast] = useState<SnapshotToastInfo | null>(null);
  const replay = session.replay;
  if (!replay) return null;
  const { tick } = playback;
  const habitsOnly = habits.overlay != null;
  const pathOverlay = habitsOnly || !view.overallForks ? null : (matchPaths?.overlay ?? null);
  const radarOverlay = habits.overlay ?? pathOverlay;
  const aggregated = isAggregatedView(session.series, habits);
  const round = currentRound(replay, tick);
  const notesQuery = {
    aggregated,
    notesDemoId: review.notesDemoId ?? null,
    boardDemoId: session.demo?.id ?? null,
  };
  const notesLive = analyzerNotesLive(notesQuery);
  const boardNote = noteForAnalyzerBoard(review.notes, round?.number ?? 0, notesQuery);
  const pawnLegend = analyzerPawnLegend(session.series, habits, habits.overlay);

  return (
    <div className="radar-col">
      <MapToolbar
        review={{
          tool: view.tool,
          color: review.color,
          paletteId: review.paletteId,
          floorMode: review.floorMode,
          hasFloors: Boolean(cal?.lower_radar),
          canUndo: notesLive && review.canUndo,
          canRedo: notesLive && review.canRedo,
        }}
        view={{
          follow: view.follow,
          trails: view.trails,
          overallForks: view.overallForks,
          moment: view.moment,
          canFollow: view.selected != null,
        }}
        drawingsEnabled={notesLive}
        reviewActions={{
          onTool: (next) => {
            if (!notesLive && next !== "pan") return;
            view.setTool(next);
          },
          onColor: review.setColor,
          onPalette: (id) => {
            review.setPaletteId(id);
            const preset = COLOR_PRESETS.find((p) => p.id === id);
            if (preset && !(preset.colors as readonly string[]).includes(review.color)) {
              review.setColor(preset.colors[0]);
            }
          },
          onFloorMode: review.setFloorMode,
          onUndo: () => {
            if (!notesLive) return;
            review.undo();
          },
          onRedo: () => {
            if (!notesLive) return;
            review.redo();
          },
          onClear: () => {
            if (!notesLive) return;
            if (round == null) {
              review.commitNotes([]);
              return;
            }
            review.commitNotes(updateRoundNote(review.notes, round.number, clearRoundDrawings));
          },
          onStampBookmark: () => {
            if (!notesLive || !round) {
              return;
            }
            review.commitNotes(
              updateRoundNote(review.notes, round.number, (note) =>
                addBookmark(
                  note,
                  makeBookmark(
                    review.color,
                    tick,
                    view.moment,
                    round.end_tick,
                    tickRate(replay),
                    settings.noteMomentSec,
                  ),
                ),
              ),
            );
            emitTutorialCoachAction("draw");
          },
        }}
        viewActions={{
          onFollow: view.setFollow,
          onTrails: view.setTrails,
          onOverallForks: aggregated ? undefined : view.setOverallForks,
          onMoment: view.setMoment,
          onResetView: view.resetView,
        }}
        statsTimeline={aggregated ? undefined : { open: timeline.open, onToggle: timeline.toggle }}
        onSnapshot={() =>
          setSnapshot(
            snapshotFromAnalyzer({
              replay,
              tick,
              fileName: session.fileName,
              floor: review.floorMode,
              cal,
              mapName: replay.header.map_name,
              overlay: habits.overlay,
              playSec: habits.bucketPlaySec,
              nadeFilter: habits.nadeFilter,
              nadesOn: habits.nadesOn,
              series: session.series,
              bucket: habits.bucketOverlay,
              layers: view.layers,
              summaryFilter: review.summaryFilter,
              selected: view.selected,
              trails: view.trails,
              note: boardNote,
            }),
          )
        }
      />
      <div className="radar-stage">
        <RadarCanvas
          replay={replay}
          tick={tick}
          tickRef={playback.tickRef}
          cal={cal}
          selected={view.selected}
          onSelect={view.select}
          follow={view.follow}
          trails={view.trails}
          tool={notesLive ? view.tool : "pan"}
          color={review.color}
          note={boardNote}
          onNote={(next) => {
            if (!notesLive || round == null) return;
            review.commitNotes(updateRoundNote(review.notes, round.number, () => next));
            emitTutorialCoachAction("draw");
          }}
          onPan={() => view.setFollow(false)}
          onPause={() => playback.setPlaying(false)}
          moment={view.moment}
          momentSec={settings.noteMomentSec}
          layers={view.layers}
          summaryFilter={review.summaryFilter}
          viewEpoch={view.viewEpoch}
          floorMode={review.floorMode}
          habitsOverlay={radarOverlay}
          habitsOverlayDisplay={habitsOnly ? habits.overlayDisplay : "overall"}
          habitsShowTrails={habitsOnly ? habits.overlayTrails : pathOverlay != null}
          habitsShowArrows={habitsOnly ? habits.overlayArrows : false}
          habitsNadeFilter={habits.nadeFilter}
          habitsNadesOn={habitsOnly ? habits.nadesOn : false}
          habitsNadeOpacity={habits.nadeOpacity}
          habitsPlaySecRef={habitsOnly ? habits.bucketPlaySecRef : undefined}
          habitsOnly={habitsOnly}
          onHabitsJump={habitsOnly ? habits.playRound : undefined}
          radarGray={settings.radarGray}
        />
        <PawnLegend entries={pawnLegend} />
        {!habitsOnly && <Hud replay={replay} tick={tick} onTeamClick={view.selectReviewTeam} />}
        {view.layers.summary && (
          <NadeLegend filter={review.summaryFilter} onFilter={review.setSummaryFilter} />
        )}
        {!habitsOnly && (
          <SpectatorEconomy
            replay={replay}
            tick={tick}
            selected={view.selected}
            onSelect={view.select}
          />
        )}
        {!habitsOnly && <KillFeed replay={replay} tick={tick} onJump={playback.jump} />}
        {toast ? <SnapshotToast {...toast} onDismiss={() => setToast(null)} /> : null}
      </div>
      {snapshot ? (
        <SnapshotDialog
          mapName={snapshot.mapName}
          pieces={snapshot.pieces}
          groups={snapshot.groups}
          drawings={snapshot.drawings}
          radarFx={snapshot.radarFx}
          stratTitle={snapshot.stratTitle}
          floor={snapshot.floor}
          lockToTutorial={tutorialSnapshot}
          onClose={() => setSnapshot(null)}
          onSaved={(saved) => {
            setSnapshot(null);
            if (!tutorialSnapshot) setToast(saved);
          }}
        />
      ) : null}
    </div>
  );
}
