import { describe, expect, it } from "vitest";
import { en, pl, type ChromeMessages } from "./messages";

function keys(value: unknown, prefix = ""): string[] {
  if (value == null || typeof value !== "object") return [prefix];
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
    keys(child, prefix ? `${prefix}.${key}` : key),
  );
}

describe("chrome messages", () => {
  it("gives Polish every English key", () => {
    expect(keys(pl)).toEqual(keys(en));
  });

  it("translates the dialog close control", () => {
    expect(en.dialog.close).toBe("Close");
    expect(pl.dialog.close).toBe("Zamknij");
  });

  it("keeps overlay labels in both catalogs", () => {
    const layerKeys = Object.keys(en.layers) as (keyof ChromeMessages["layers"])[];
    for (const key of layerKeys) {
      expect(pl.layers[key].length).toBeGreaterThan(0);
      expect(en.layers[key].length).toBeGreaterThan(0);
    }
  });

  it("translates playbook photo description copy", () => {
    expect(en.playbook.photoTitle).toBe("Photo title");
    expect(pl.playbook.photoTitle).toBe("Tytuł zdjęcia");
    expect(en.playbook.photoDescription).toBe("Photo description");
    expect(pl.playbook.photoDescription).toBe("Opis zdjęcia");
    expect(en.playbook.addPhoto).toBe("Add photo");
    expect(pl.playbook.addPhoto).toBe("Dodaj zdjęcie");
    expect(en.playbook.photoDescriptionHint.toLowerCase()).not.toMatch(/viewer/);
    expect(pl.playbook.photoDescriptionHint.toLowerCase()).not.toMatch(/viewer/);
    expect(en.playbook.photoTitlePlaceholder.toLowerCase()).not.toMatch(/viewer/);
    expect(pl.playbook.photoTitlePlaceholder.toLowerCase()).not.toMatch(/viewer/);
  });

  it("translates layout-group hit copy", () => {
    expect(en.groupHits.hintSide).toMatch(/layout group/);
    expect(pl.groupHits.hintSide.length).toBeGreaterThan(0);
    expect(en.groupHits.hintPlayer).toMatch(/player/);
    expect(pl.groupHits.empty.length).toBeGreaterThan(0);
    expect(en.groupHits.hintSide.toLowerCase()).not.toMatch(/viewer/);
    expect(pl.groupHits.hintSide.toLowerCase()).not.toMatch(/viewer/);
  });

  it("translates Overall path-fork copy", () => {
    expect(en.groupHits.pathHintSide).toMatch(/Overall forks/);
    expect(pl.groupHits.pathHintSide.length).toBeGreaterThan(0);
    expect(en.groupHits.hiddenRuns).toMatch(/\{count\}/);
    expect(pl.groupHits.hiddenRuns).toMatch(/\{count\}/);
    expect(en.groupHits.pathMeta).toMatch(/\{runs\}/);
    expect(pl.groupHits.pathMeta).toMatch(/\{branches\}/);
    expect(en.groupHits.pathHintPlayer.toLowerCase()).not.toMatch(/viewer/);
    expect(pl.groupHits.pathHintPlayer.toLowerCase()).not.toMatch(/viewer/);
  });

  it("translates the Overall path-forks toolbar toggle", () => {
    expect(en.toolbar.overallForks).toBe("Overall path forks");
    expect(pl.toolbar.overallForks.length).toBeGreaterThan(0);
    expect(en.toolbar.overallForks.toLowerCase()).not.toMatch(/viewer/);
    expect(pl.toolbar.overallForks.toLowerCase()).not.toMatch(/viewer/);
  });
});
