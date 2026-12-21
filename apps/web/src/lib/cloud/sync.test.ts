import { describe, expect, it } from "vitest";
import { defaultColor, defaultPaletteId } from "@/lib/notes/projectStore";
import { DEFAULT_SUMMARY_FILTER } from "@/lib/notes/types";
import { newPlaybook } from "@/lib/playbook/pages";
import { noteRequestBody, readNotePayload } from "./notesSync";
import { buildPlaybookPayload, playbookRequestBody, readPlaybookPayload } from "./playbookSync";

describe("note sync payload", () => {
  it("round-trips a review project and clears team_id unless visibility is team", () => {
    const project = readNotePayload({
      schema: 4,
      key: "de_mirage|2|1,2|match.dem",
      savedAt: 10,
      fileName: "match.dem",
      mapName: "de_mirage",
      tick: 64,
      notes: [
        {
          round: 1,
          note: {
            groups: [],
            drawings: [{ type: "text", color: "#fff", x: 1, y: 2, text: "hold apps" }],
            pieces: [],
            bookmarks: [{ color: "#fff", text: "exec", tick: 128 }],
          },
        },
      ],
      summaryFilter: DEFAULT_SUMMARY_FILTER,
      floorMode: "lower",
      paletteId: defaultPaletteId(),
      color: defaultColor(),
      scorecard: {
        teamA: "Alpha",
        teamB: "Beta",
        scoreA: 13,
        scoreB: 11,
        firstHalf: null,
        secondHalf: null,
        overtime: null,
      },
    });
    expect(project?.notes[0]?.note.drawings[0]).toMatchObject({ text: "hold apps" });
    expect(project?.floorMode).toBe("lower");
    expect(project?.scorecard?.scoreA).toBe(13);
    if (!project) throw new Error("project");
    expect(noteRequestBody(project, "private", "team-1").team_id).toBeNull();
    expect(noteRequestBody(project, "link", "team-1").team_id).toBeNull();
    expect(noteRequestBody(project, "team", "team-1").team_id).toBe("team-1");
    expect(readNotePayload(noteRequestBody(project, "team", "team-1").payload)?.key).toBe(
      project.key,
    );
  });
});

describe("playbook sync payload", () => {
  it("keeps photo title, description, and image data URLs", () => {
    const book = newPlaybook("de_inferno", "B exec", 1);
    const page = book.pages[0];
    if (!page) throw new Error("page");
    page.images = [
      {
        id: "img-1",
        name: "window.png",
        mime: "image/png",
        x: 10,
        y: 20,
        title: "Window smoke",
        description: "Stand in T spawn and aim at the window.",
      },
    ];
    page.body = "smoke ct, flash coffins";
    const images = { "img-1": "data:image/png;base64,AAAA" };
    const payload = buildPlaybookPayload(book, images);
    const read = readPlaybookPayload(payload);
    expect(read?.playbook.title).toBe("B exec");
    expect(read?.playbook.pages[0]?.body).toBe("smoke ct, flash coffins");
    expect(read?.playbook.pages[0]?.images[0]).toMatchObject({
      title: "Window smoke",
      description: "Stand in T spawn and aim at the window.",
    });
    expect(read?.images["img-1"]).toBe(images["img-1"]);
    const body = playbookRequestBody(book, images, "link", "team-1");
    expect(body.team_id).toBeNull();
    expect(body.client_id).toBe(book.key);
    expect(body.map_name).toBe("de_inferno");
    expect(playbookRequestBody(book, images, "team", "team-1").team_id).toBe("team-1");
  });
});
