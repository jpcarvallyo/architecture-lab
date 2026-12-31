import { describe, expect, it } from "vitest";
import { DEFAULT_LAYOUT, layoutForInspector } from "./pane-layout";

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
