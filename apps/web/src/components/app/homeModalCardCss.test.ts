import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../index.css"), "utf8");

describe("home modal card chrome", () => {
  it("keeps padding on the shared card for dialogs that skip HomeModal head/body", () => {
    expect(css).toMatch(
      /\.home-modal-card:not\(:has\(> \.home-modal-head\)\) \{\s*padding:\s*1\.25rem 1\.35rem 1\.1rem;/,
    );
    expect(css).toMatch(
      /\.home-modal-card:not\(:has\(> \.home-modal-head\)\) > h2 \{\s*margin:\s*0 0 0\.55rem;/,
    );
  });

  it("styles primary actions in the modal footer", () => {
    const start = css.indexOf(".home-modal-actions {");
    const end = css.indexOf(".playbook-pdf-export-actions {");
    const block = css.slice(start, end);
    expect(block).toContain(".home-modal-actions button:not(.ghost):not(.danger)");
    expect(block).toContain("background: var(--bg-panel)");
    expect(block).toContain("border: 1px solid var(--border)");
  });
});
