import { describe, expect, it } from "vitest";
import { parseShareLocation, sharedUrl, teamInviteUrl } from "./shareLink";

describe("share links", () => {
  it("builds query links on the prerendered shared page", () => {
    expect(sharedUrl("playbook", "abc def", "https://cs2analyzer.whiskeyo.pl/")).toBe(
      "https://cs2analyzer.whiskeyo.pl/shared?playbook=abc%20def",
    );
    expect(sharedUrl("notes", "de_mirage|1", "https://cs2analyzer.whiskeyo.pl")).toBe(
      "https://cs2analyzer.whiskeyo.pl/shared?notes=de_mirage%7C1",
    );
  });

  it("reads the query first and the hash when the query is empty", () => {
    expect(parseShareLocation("?playbook=link-book", "#notes=ignored")).toEqual({
      kind: "playbook",
      slug: "link-book",
    });
    expect(parseShareLocation("", "#notes=team-note")).toEqual({
      kind: "notes",
      slug: "team-note",
    });
    expect(parseShareLocation("?rounds=slice-1", "")).toEqual({
      kind: "rounds",
      slug: "slice-1",
    });
    expect(parseShareLocation("", "")).toBeNull();
  });

  it("builds an invite link on the home page", () => {
    expect(teamInviteUrl("ab12", "http://127.0.0.1:5173")).toBe(
      "http://127.0.0.1:5173/?invite=ab12",
    );
  });
});
