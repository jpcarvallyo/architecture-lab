import { describe, expect, it } from "vitest";
import { clampLayout, DEFAULT_CHOSEN, DEFAULT_LAYOUT, defaultEvidenceHeight, layoutForInspector, layoutForWindow } from "./pane-layout";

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

  it("shows window-sized panes without changing the sizes the user chose", () => {
    const chosen = { ...DEFAULT_CHOSEN, left: 320, right: 360, bottom: 423 };
    const shown = layoutForWindow(chosen, { width: 800, height: 500 });
    expect(chosen).toEqual({ ...DEFAULT_CHOSEN, left: 320, right: 360, bottom: 423 });
    expect(shown.left).toBeLessThan(chosen.left);
    expect(shown.right).toBeLessThan(chosen.right);
    expect(shown.bottom).toBeLessThan(chosen.bottom ?? 0);
    expect(layoutForWindow(chosen, { width: 1440, height: 900 })).toMatchObject({ left: 320, right: 360, bottom: 423 });
  });

  it("keeps an unchosen evidence height at half the current window", () => {
    expect(layoutForWindow(DEFAULT_CHOSEN, { width: 1440, height: 900 }).bottom).toBe(423);
    expect(layoutForWindow(DEFAULT_CHOSEN, { width: 1440, height: 500 }).bottom).toBe(defaultEvidenceHeight(500));
  });
});
