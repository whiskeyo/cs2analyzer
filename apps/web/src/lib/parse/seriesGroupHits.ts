import type { MapPlaces } from "@/lib/match/sites";
import { placesReady } from "@/lib/match/sites";
import {
  addPlayerGroupSamples,
  hitsFromCounts,
  listedGroups,
  samplesForReplay,
  type GroupHits as SeriesGroupHits,
  type ReplayRoundSamples,
} from "@/lib/match/groupHits";
import { matchingTags, type SeriesFilter } from "@/lib/parse/seriesAnalysis";
import type { DemoSeries } from "@/lib/parse/session";
import { playerTeamNameAt } from "@/lib/parse/seriesRoster";
import type { RoundTag } from "@/lib/parse/roundTags";
import { samplePlayers } from "@/lib/replay/sample";
import type { Replay } from "@/lib/replay/replayTypes";

export type {
  GroupHitEntry as SeriesGroupHitEntry,
  GroupHits as SeriesGroupHits,
  GroupSampleScan,
} from "@/lib/match/groupHits";
export {
  countRoundGroupSamples,
  firstFrameAfter,
  firstFrameAtOrAfter,
  formatGroupHitPercent,
  layoutGroupSampleLookupsCount,
  resetLayoutGroupSampleLookups,
} from "@/lib/match/groupHits";

function focalSidePlayers(replay: Replay, tag: RoundTag, focal: ReadonlySet<string>): number[] {
  const wantCt = tag.sideForFocal === "CT";
  const indexes: number[] = [];
  for (const player of samplePlayers(replay, tag.freezeEndTick)) {
    if (!player.present || player.ct !== wantCt) continue;
    const team = playerTeamNameAt(replay, player.index, tag.freezeEndTick);
    if (!team || !focal.has(team)) continue;
    indexes.push(player.index);
  }
  return indexes;
}

let groupedDemos: {
  demos: DemoSeries["demos"];
  places: MapPlaces;
  byDemoId: Map<string, ReplayRoundSamples>;
} | null = null;

function samplesForDemos(series: DemoSeries, places: MapPlaces): Map<string, ReplayRoundSamples> {
  if (groupedDemos && groupedDemos.demos === series.demos && groupedDemos.places === places) {
    return groupedDemos.byDemoId;
  }
  const byDemoId = new Map<string, ReplayRoundSamples>();
  for (const demo of series.demos) {
    byDemoId.set(demo.id, samplesForReplay(demo.replay, places));
  }
  groupedDemos = { demos: series.demos, places, byDemoId };
  return byDemoId;
}

/**
 * Share of time the focal side spent in each layout filter group.
 * Fine callouts roll up (both Mid rooms count as Mid). Ungrouped rooms and team spawns are ignored.
 */
export function aggregateSeriesGroupHits(
  series: DemoSeries,
  filter: SeriesFilter,
  places: MapPlaces | null,
): SeriesGroupHits {
  const listed = listedGroups(places);
  const listedIds = new Set(listed.map((group) => group.id));
  const counts = new Map<string, number>();
  const focal = new Set(series.focalTeamNames);
  let roundCount = 0;
  let sampleCount = 0;
  const grouped = placesReady(places) ? samplesForDemos(series, places) : null;

  for (const demo of series.demos) {
    const tags = series.tagsByDemo.get(demo.id) ?? [];
    const byRound = grouped?.get(demo.id)?.byRound;
    for (const tag of matchingTags(tags, filter)) {
      roundCount += 1;
      if (!byRound || listedIds.size === 0) continue;
      const players = focalSidePlayers(demo.replay, tag, focal);
      const byPlayer = byRound.get(tag.roundNumber);
      if (!byPlayer) continue;
      for (const player of players) {
        sampleCount += addPlayerGroupSamples(byPlayer.get(player), listedIds, counts);
      }
    }
  }

  return hitsFromCounts(listed, counts, roundCount, sampleCount);
}
