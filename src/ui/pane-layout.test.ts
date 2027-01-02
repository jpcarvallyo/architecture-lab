import { describe, expect, it } from "vitest";
import { clampLayout, DEFAULT_LAYOUT, defaultEvidenceHeight, layoutForInspector } from "./pane-layout";

describe("layout with the docked inspector", () => {
  it("leaves the saved pane widths alone when the canvas already has room", () => {
    expect(layoutForInspector(DEFAULT_LAYOUT, 1440)).toEqual(DEFAULT_LAYOUT);
  });

  it("narrows the side panes at 1024 so the canvas stays usable beside the inspector", () => {
    const narrowed = layoutForInspector(DEFAULT_LAYOUT, 1024);
    const canvas = 1024 - narrowed.left - narrowed.right - 16 - 296;
    expect(narrowed.left).toBeLessThan(DEFAULT_LAYOUT.left);
    expect(narrowed.right).toBeLessThan(DEFAULT_LAYOUT.right);
    expect(canvas).toBeGreaterThanOrEqual(280);
  });
});

describe("evidence height", () => {
  it("opens at the current half split on a 900px-tall window", () => {
    expect(defaultEvidenceHeight(900)).toBe(423);
  });

  it("keeps a saved height from crowding out the canvas or the evidence panel", () => {
    const tall = clampLayout({ ...DEFAULT_LAYOUT, bottom: 4000 }, { width: 1440, height: 520 });
    expect(520 - 48 - 6 - tall.bottom).toBeGreaterThanOrEqual(160);
    expect(tall.bottom).toBeGreaterThanOrEqual(160);

    const short = clampLayout({ ...DEFAULT_LAYOUT, bottom: 20 }, { width: 1440, height: 900 });
    expect(short.bottom).toBeGreaterThanOrEqual(160);
    expect(900 - 48 - 6 - short.bottom).toBeGreaterThanOrEqual(160);
  });
});
