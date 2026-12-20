import { describe, expect, it } from "vitest";
import { parsePlaybookPdfSvg, playbookPdfSvgPathOperators } from "./playbookPdfSvg";

describe("playbookPdfSvgPathOperators", () => {
  it("turns move/line/close commands into PDF path operators", () => {
    const ops = playbookPdfSvgPathOperators("M0 0 L10 0 L10 10 Z");
    const text = ops.map((op) => op.toString()).join(" ");
    expect(text).toMatch(/\bm\b/);
    expect(text).toMatch(/\bl\b/);
    expect(text).toMatch(/\bh\b/);
  });
});

describe("parsePlaybookPdfSvg", () => {
  it("reads viewBox size and even-odd fill from a weapon icon", () => {
    const icon = parsePlaybookPdfSvg(
      `<svg viewBox="0 0 32 32"><path fill-rule="evenodd" d="M0 0h32v32H0z"/></svg>`,
    );
    expect(icon).toEqual({
      viewWidth: 32,
      viewHeight: 32,
      paths: [{ d: "M0 0h32v32H0z", evenOdd: true, opacity: 1 }],
    });
  });
});
