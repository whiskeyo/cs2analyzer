import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { LAYOUT_SCHEMA } from "@/lib/radar/layouts";
import type { MapPlaces } from "@/lib/match/sites";
import { FORCE_BUY_MAX_EQUIPMENT, FULL_HEALTH } from "@/lib/shared/constants";
import {
  makeCallout,
  makePlayer,
  makeReplay,
  makeRound,
  makeTicks,
  UNIT_CALIBRATION,
} from "@/lib/testing/fixtures";
import type { LayoutCallout } from "@/lib/radar/layouts";
import { FLAG_ALIVE, FLAG_CT, FLAG_PRESENT } from "@/lib/replay/replayTypes";
import { formatGroupHitPercent } from "@/lib/match/groupHits";
import { MatchGroupHits } from "./MatchGroupHits";

function worldCenter(x: number, y: number, w: number, h: number): { x: number; y: number } {
  return { x: x + w / 2, y: UNIT_CALIBRATION.pos_y - (y + h / 2) };
}

function grouped(
  id: string,
  name: string,
  x: number,
  y: number,
  w: number,
  h: number,
  group: string,
): LayoutCallout {
  return { ...makeCallout(id, name, x, y, w, h), group };
}

const A_SITE = grouped("as", "A Site", 0, 200, 80, 80, "A");
const B_SITE = grouped("bs", "B Site", 0, 400, 80, 80, "B");
const TOP_MID = grouped("top", "Top Mid", 0, 0, 80, 80, "Mid");

function places(): MapPlaces {
  return {
    layout: {
      schema: LAYOUT_SCHEMA,
      map: "de_mirage",
      groups: ["A", "Mid", "B"],
      callouts: [A_SITE, TOP_MID, B_SITE],
    },
    cal: UNIT_CALIBRATION,
  };
}

function at(callout: LayoutCallout, ct: boolean) {
  const region = callout.regions[0];
  if (!region || region.kind !== "polygon") throw new Error("expected a polygon callout");
  const xs = region.points.map((point) => point.x);
  const ys = region.points.map((point) => point.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  return { ...worldCenter(minX, minY, Math.max(...xs) - minX, Math.max(...ys) - minY), ct };
}

function replayWithSides() {
  const frames = [
    { tick: 64, players: [at(A_SITE, true), at(TOP_MID, true), at(B_SITE, false)] },
    { tick: 128, players: [at(A_SITE, true), at(TOP_MID, true), at(TOP_MID, false)] },
    { tick: 192, players: [at(A_SITE, true), at(B_SITE, true), at(B_SITE, false)] },
  ];
  const ticks = makeTicks(3, frames.length);
  frames.forEach((frame, frameIndex) => {
    ticks.ticks[frameIndex] = frame.tick;
    frame.players.forEach((player, playerIndex) => {
      const slot = frameIndex * 3 + playerIndex;
      ticks.x[slot] = player.x;
      ticks.y[slot] = player.y;
      ticks.flags[slot] = FLAG_PRESENT | FLAG_ALIVE | (player.ct ? FLAG_CT : 0);
      ticks.health[slot] = FULL_HEALTH;
      ticks.equip[slot] = FORCE_BUY_MAX_EQUIPMENT;
    });
  });
  return makeReplay({
    header: { map_name: "de_mirage", tick_rate: 64 },
    players: [makePlayer(0, "CT", "Alice"), makePlayer(1, "CT", "Bob"), makePlayer(2, "T", "Cara")],
    ticks,
    rounds: [makeRound({ number: 1, freeze_end_tick: 64, end_tick: 400 })],
  });
}

describe("MatchGroupHits", () => {
  it("shows CT layout-group shares and switches to T", async () => {
    render(<MatchGroupHits replay={replayWithSides()} places={places()} selected={null} />);

    expect(screen.getByText(/time this side spent in each layout group/)).toBeInTheDocument();
    const list = screen.getByRole("list", { name: "Layout group hits" });
    expect(list).toHaveTextContent("A");
    expect(list).toHaveTextContent(formatGroupHitPercent(3, 6));
    expect(list).toHaveTextContent(formatGroupHitPercent(2, 6));

    await userEvent.click(screen.getByRole("button", { name: "T" }));
    const terror = screen.getByRole("list", { name: "Layout group hits" });
    expect(terror).toHaveTextContent("B");
    expect(terror).toHaveTextContent(formatGroupHitPercent(2, 3));
    expect(terror).toHaveTextContent("Mid");
  });

  it("filters to the selected player", () => {
    render(<MatchGroupHits replay={replayWithSides()} places={places()} selected={0} />);
    expect(screen.getByText(/time this player spent in each layout group/)).toBeInTheDocument();
    const list = screen.getByRole("list", { name: "Layout group hits" });
    expect(list).toHaveTextContent("A");
    expect(list).toHaveTextContent("100%");
    expect(list).toHaveTextContent("0%");
  });

  it("uses the provided side for a selected player on T", () => {
    render(<MatchGroupHits replay={replayWithSides()} places={places()} selected={2} side="T" />);
    expect(screen.getByRole("heading", { name: "Cara · T" })).toBeInTheDocument();
    const list = screen.getByRole("list", { name: "Layout group hits" });
    expect(list).toHaveTextContent("B");
    expect(list).toHaveTextContent(formatGroupHitPercent(2, 3));
  });

  it("keeps side and buy filters when the map has no layout groups", () => {
    render(<MatchGroupHits replay={replayWithSides()} places={null} selected={null} />);
    expect(screen.getByRole("toolbar", { name: "Layout group side" })).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Layout group hits" })).not.toBeInTheDocument();
  });

  it("hides Overall fork meta until the radar toggle is on", () => {
    render(
      <MatchGroupHits
        replay={replayWithSides()}
        places={places()}
        selected={null}
        overlay={{
          trails: [
            {
              demoId: "replay",
              roundNumber: 1,
              jumpTick: 0,
              tps: 64,
              steamId: 1,
              playerName: "Alice",
              color: "#fff",
              points: [
                { x: 0, y: 0, z: 0, tick: 0, yaw: 0 },
                { x: 400, y: 0, z: 0, tick: 64, yaw: 0 },
              ],
              deathAt: null,
              deathTick: null,
              survivedAt: null,
              survivedTick: null,
            },
          ],
          branches: [],
          branchOptions: { mergeDistance: 50, minShare: 0.05, stepDistance: 100 },
          nades: [],
          roundCount: 1,
          windowSec: 20,
        }}
      />,
    );
    expect(screen.queryByText(/Overall forks for this side/)).not.toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Layout group hits" })).toBeInTheDocument();
  });

  it("reports Overall runs that min share left off the tree", () => {
    render(
      <MatchGroupHits
        replay={replayWithSides()}
        places={places()}
        selected={null}
        showPathMeta
        overlay={{
          trails: [
            {
              demoId: "replay",
              roundNumber: 1,
              jumpTick: 0,
              tps: 64,
              steamId: 1,
              playerName: "Alice",
              color: "#fff",
              points: [
                { x: 0, y: 0, z: 0, tick: 0, yaw: 0 },
                { x: 400, y: 0, z: 0, tick: 64, yaw: 0 },
              ],
              deathAt: null,
              deathTick: null,
              survivedAt: null,
              survivedTick: null,
            },
            {
              demoId: "replay",
              roundNumber: 1,
              jumpTick: 0,
              tps: 64,
              steamId: 2,
              playerName: "Bob",
              color: "#fff",
              points: [
                { x: 0, y: 0, z: 0, tick: 0, yaw: 0 },
                { x: 0, y: 800, z: 0, tick: 64, yaw: 0 },
              ],
              deathAt: null,
              deathTick: null,
              survivedAt: null,
              survivedTick: null,
            },
          ],
          branches: [
            {
              points: [
                { x: 0, y: 0 },
                { x: 400, y: 0 },
              ],
              runCount: 1,
              totalRuns: 2,
              share: 0.5,
              label: "50% (1/2)",
              labelAt: { x: 200, y: 0 },
            },
          ],
          branchOptions: { mergeDistance: 50, minShare: 0.05, stepDistance: 100 },
          nades: [],
          roundCount: 1,
          windowSec: 20,
        }}
      />,
    );
    expect(screen.getByText(/1 runs sit off the drawn forks/)).toBeInTheDocument();
  });
});
