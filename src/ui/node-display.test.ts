import { describe, expect, it } from "vitest";
import {
  blockStateMark,
  edgeCaptions,
  formatObservedRate,
  gaugeFill,
  nodeAccessibleName,
  nodeDetailFontPx,
  nodeDetailVisible,
  nodeMetric,
  nodeTone,
  queueSlots,
  replicaLabel,
  replicaStackCount,
  visibleStateWords,
  zoomBand,
} from "./node-display";

describe("node display", () => {
  it("maps zoom to a detail band", () => {
    expect(zoomBand(1)).toBe("full");
    expect(zoomBand(0.75)).toBe("full");
    expect(zoomBand(0.74)).toBe("compact");
    expect(zoomBand(0.45)).toBe("compact");
    expect(zoomBand(0.44)).toBe("block");
  });

  it("shows replicas before a run and load after a healthy sample", () => {
    expect(nodeMetric({
      componentType: "worker",
      replicas: 4,
      health: "idle",
      utilization: null,
      throughput: null,
      queueDepth: null,
    })).toBe("4 replicas");
    expect(nodeMetric({
      componentType: "worker",
      replicas: 4,
      health: "warn",
      utilization: 0.91,
      throughput: 480,
      queueDepth: 12,
    })).toBe("91% load");
  });

  it("labels saturated throughput as an observed rate, not capacity", () => {
    expect(nodeMetric({
      componentType: "worker",
      replicas: 2,
      health: "saturated",
      utilization: 1.4,
      throughput: 500,
      queueDepth: 40,
    })).toBe("500/s");
    expect(formatObservedRate(898.85)).toBe("898.85/s");
    expect(nodeTone("saturated")).toBe("load");
  });

  it("shows waiting work only for queues", () => {
    expect(nodeMetric({
      componentType: "message-queue",
      replicas: 1,
      health: "saturated",
      utilization: 1.2,
      throughput: 500,
      queueDepth: 7976.9,
    })).toBe("7,977 waiting");
    expect(queueSlots(7976.9)).toBe(8);
    expect(queueSlots(0)).toBe(0);
  });

  it("does not invent a saturated rate when throughput is missing", () => {
    expect(nodeMetric({
      componentType: "worker",
      replicas: 2,
      health: "saturated",
      utilization: 1.4,
      throughput: null,
      queueDepth: 40,
    })).toBe("unavailable");
    expect(nodeAccessibleName("Document worker", "saturated", "unavailable")).toBe("Document worker, over capacity, unavailable");
  });

  it("describes down nodes and replica marks", () => {
    expect(nodeMetric({
      componentType: "worker",
      replicas: 2,
      health: "unavailable",
      utilization: 0,
      throughput: 0,
      queueDepth: 0,
    })).toBe("down");
    expect(replicaLabel(1)).toBeNull();
    expect(replicaLabel(4)).toBe("×4");
    expect(replicaStackCount(4)).toBe(3);
    expect(gaugeFill(0.91)).toBeCloseTo(0.455);
    expect(gaugeFill(3)).toBe(1);
    expect(nodeAccessibleName("Document worker", "saturated", "500/s")).toBe("Document worker, over capacity, 500/s");
    expect(visibleStateWords("healthy")).toBeNull();
    expect(visibleStateWords("idle")).toBeNull();
    expect(visibleStateWords("saturated")).toBe("over capacity");
  });

  it("keeps the boundary name when a custom edge label is also present", () => {
    expect(edgeCaptions("upload", "trust")).toEqual({ customLabel: "upload", boundaryName: "trust" });
    expect(edgeCaptions("upload", "none")).toEqual({ customLabel: "upload", boundaryName: null });
    expect(edgeCaptions("", "tenant")).toEqual({ customLabel: null, boundaryName: "tenant" });
  });

  it("keeps status text at least 10px on screen or hides it", () => {
    expect(nodeDetailFontPx(1, 12) * 1).toBeGreaterThanOrEqual(10);
    expect(nodeDetailFontPx(0.75, 12) * 0.75).toBeGreaterThanOrEqual(10);
    expect(nodeDetailVisible(0.75, 12)).toBe(false);
    expect(nodeDetailVisible(1, 12)).toBe(true);
  });

  it("marks reduced-zoom health without relying on color", () => {
    expect(blockStateMark("idle")).toEqual({ glyph: "–", pattern: "plain" });
    expect(blockStateMark("healthy")).toEqual({ glyph: "·", pattern: "plain" });
    expect(blockStateMark("warn")).toEqual({ glyph: "!", pattern: "plain" });
    expect(blockStateMark("saturated")).toEqual({ glyph: "▲", pattern: "hatch" });
    expect(blockStateMark("unavailable")).toEqual({ glyph: "×", pattern: "cross" });
  });
});
