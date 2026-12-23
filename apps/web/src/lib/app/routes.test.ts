import { describe, expect, it } from "vitest";
import {
  canonicalLocation,
  isAnalyzerPath,
  isContactPath,
  isFaqPath,
  isHomePath,
  isLayoutsPath,
  isPlaybookPath,
  isRatingPath,
  normalizePath,
  ROUTES,
} from "./routes";

describe("normalizePath", () => {
  it("strips a trailing slash except on the root", () => {
    expect(normalizePath("/")).toBe("/");
    expect(normalizePath("/faq/")).toBe("/faq");
    expect(normalizePath("/rating/")).toBe("/rating");
    expect(normalizePath("/contact/")).toBe("/contact");
    expect(normalizePath("/analyzer/")).toBe("/analyzer");
    expect(normalizePath("")).toBe("/");
  });
});

describe("canonicalLocation", () => {
  it("drops a trailing slash and keeps the query and hash", () => {
    expect(canonicalLocation("/analyzer/", "?x=1", "#top")).toBe("/analyzer?x=1#top");
    expect(canonicalLocation("/tutorial/single/", "", "")).toBe("/tutorial/single");
    expect(canonicalLocation("/", "", "")).toBe("/");
    expect(canonicalLocation("/faq", "", "")).toBe("/faq");
  });
});

describe("route helpers", () => {
  it("recognizes home, Analyzer, Playbook, FAQ, Rating, Contact, and layouts paths", () => {
    expect(isHomePath("/")).toBe(true);
    expect(isHomePath("/analyzer")).toBe(false);
    expect(isAnalyzerPath("/analyzer")).toBe(true);
    expect(isAnalyzerPath("/tutorial")).toBe(false);
    expect(isAnalyzerPath("/")).toBe(false);
    expect(isPlaybookPath("/playbook")).toBe(true);
    expect(isPlaybookPath("/playbook/")).toBe(true);
    expect(isPlaybookPath("/")).toBe(false);
    expect(isFaqPath("/faq")).toBe(true);
    expect(isFaqPath("/faq/")).toBe(true);
    expect(isFaqPath("/")).toBe(false);
    expect(isRatingPath("/rating")).toBe(true);
    expect(isRatingPath("/rating/")).toBe(true);
    expect(isRatingPath("/faq")).toBe(false);
    expect(isContactPath("/contact")).toBe(true);
    expect(isContactPath("/contact/")).toBe(true);
    expect(isContactPath("/faq")).toBe(false);
    expect(isLayoutsPath("/layouts")).toBe(true);
    expect(isLayoutsPath("/")).toBe(false);
  });

  it("keeps Analyzer off the site root", () => {
    expect(ROUTES.home).toBe("/");
    expect(ROUTES.analyzer).toBe("/analyzer");
    expect(ROUTES.tutorial).toBe("/tutorial");
    expect(ROUTES.playbook).toBe("/playbook");
    expect(ROUTES.faq).toBe("/faq");
    expect(ROUTES.rating).toBe("/rating");
    expect(ROUTES.contact).toBe("/contact");
    expect(ROUTES.live).toBe("/live");
  });
});
