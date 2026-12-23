import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { loadProject } from "@/lib/notes/projectStore";
import { newPlaybook } from "@/lib/playbook/pages";
import { deleteAllPlaybooks, loadAllPlaybooks } from "@/lib/playbook/playbookStore";
import { buildPlaybookPayload } from "./playbookSync";
import { importSharedNote, importSharedPlaybook } from "./importShared";
import { defaultColor, defaultPaletteId } from "@/lib/notes/projectStore";
import { DEFAULT_SUMMARY_FILTER } from "@/lib/notes/types";

describe("importShared", () => {
  beforeEach(async () => {
    await deleteAllPlaybooks();
  });

  it("saves a playbook copy with remapped photo bytes", async () => {
    const book = newPlaybook("de_mirage", "Link book", 1);
    const page = book.pages[0];
    if (!page) throw new Error("page");
    page.images = [
      {
        id: "img-1",
        name: "photo.png",
        mime: "image/png",
        x: 1,
        y: 2,
        title: "Window",
        description: "Aim high",
      },
    ];
    const payload = buildPlaybookPayload(book, { "img-1": "data:image/png;base64,AAAA" });
    const copy = await importSharedPlaybook(payload);
    expect(copy?.key).not.toBe(book.key);
    expect(copy?.title).toMatch(/copy/);
    expect(copy?.pages[0]?.images[0]?.title).toBe("Window");
    expect(copy?.pages[0]?.images[0]?.description).toBe("Aim high");
    const stored = await loadAllPlaybooks();
    expect(stored.some((row) => row.key === copy?.key)).toBe(true);
  });

  it("stores a note project and skips tutorial samples", async () => {
    const saved = await importSharedNote({
      schema: 4,
      key: "de_mirage|2|1|match.dem",
      savedAt: 1,
      fileName: "match.dem",
      mapName: "de_mirage",
      tick: 0,
      notes: [],
      summaryFilter: DEFAULT_SUMMARY_FILTER,
      floorMode: "auto",
      paletteId: defaultPaletteId(),
      color: defaultColor(),
    });
    expect(saved?.fileName).toBe("match.dem");
    expect((await loadProject("de_mirage|2|1|match.dem"))?.mapName).toBe("de_mirage");
    expect(
      await importSharedNote({
        schema: 4,
        key: "de_mirage|1|1|tutorial.dem",
        savedAt: 1,
        fileName: "tutorial.dem",
        mapName: "de_mirage",
        tick: 0,
        notes: [],
        summaryFilter: DEFAULT_SUMMARY_FILTER,
        floorMode: "auto",
        paletteId: defaultPaletteId(),
        color: defaultColor(),
      }),
    ).toBeNull();
  });
});
