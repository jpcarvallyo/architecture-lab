export interface PaneLayout {
  left: number;
  right: number;
  bottom: number;
  catalog: number;
  assistant: number;
}

/** Sizes the user chose. A null bottom means Evidence follows half the window. */
export interface ChosenLayout {
  left: number;
  right: number;
  bottom: number | null;
  catalog: number;
  assistant: number;
}

export const DEFAULT_LAYOUT: PaneLayout = {
  left: 272,
  right: 344,
  bottom: 252,
  catalog: 228,
  assistant: 0.46,
};

export const DEFAULT_CHOSEN: ChosenLayout = {
  left: DEFAULT_LAYOUT.left,
  right: DEFAULT_LAYOUT.right,
  bottom: null,
  catalog: DEFAULT_LAYOUT.catalog,
  assistant: DEFAULT_LAYOUT.assistant,
};

const STORAGE_KEY = "architecture-lab-layout-v3";
const DESKTOP_HEADER_HEIGHT = 48;
const RESIZE_HANDLE_SIZE = 6;
const MIN_PANE_HEIGHT = 160;
const LEGACY_BOTTOM = DEFAULT_LAYOUT.bottom;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

const INSPECTOR_WIDTH = 296;
const MIN_CANVAS_WITH_INSPECTOR = 280;
const DESKTOP_HANDLES = 16;

/** Keep the canvas usable while the docked inspector is open. Does not change the saved layout. */
export function layoutForInspector(layout: PaneLayout, viewportWidth: number): PaneLayout {
  const room = viewportWidth - INSPECTOR_WIDTH - MIN_CANVAS_WITH_INSPECTOR - DESKTOP_HANDLES;
  if (layout.left + layout.right <= room) return layout;
  const left = Math.max(160, Math.min(layout.left, room - 180));
  const right = Math.max(180, room - left);
  return { ...layout, left, right };
}

function availableStack(viewportHeight: number): number {
  return Math.max(0, viewportHeight - DESKTOP_HEADER_HEIGHT - RESIZE_HANDLE_SIZE);
}

export function minCanvasHeight(viewportHeight: number): number {
  return Math.min(MIN_PANE_HEIGHT, Math.floor(availableStack(viewportHeight) / 2));
}

export function evidenceHeightLimits(viewportHeight: number): { min: number; max: number } {
  const available = availableStack(viewportHeight);
  const canvasMin = minCanvasHeight(viewportHeight);
  const min = Math.min(MIN_PANE_HEIGHT, Math.max(0, available - canvasMin));
  const max = Math.max(min, available - canvasMin);
  return { min, max };
}

/** Half of the space under the desktop header, matching the previous equal split. */
export function defaultEvidenceHeight(viewportHeight: number): number {
  const { min, max } = evidenceHeightLimits(viewportHeight);
  const split = Math.round(availableStack(viewportHeight) / 2);
  return clamp(split, min, max);
}

export function sidePaneMax(viewportWidth: number): number {
  return Math.max(200, Math.min(Math.floor(viewportWidth * 0.4), Math.floor((viewportWidth - 320) / 2)));
}

export function clampLayout(layout: PaneLayout, viewport: { width: number; height: number }): PaneLayout {
  const maxSide = sidePaneMax(viewport.width);
  const bottom = evidenceHeightLimits(viewport.height);
  return {
    left: clamp(layout.left, 200, maxSide),
    right: clamp(layout.right, 240, maxSide),
    bottom: clamp(layout.bottom, bottom.min, bottom.max),
    catalog: clamp(layout.catalog, 120, Math.max(160, viewport.height - 280)),
    assistant: clamp(layout.assistant, 0.25, 0.75),
  };
}

/** Sizes to draw for the current window. Does not change the chosen sizes. */
export function layoutForWindow(chosen: ChosenLayout, viewport: { width: number; height: number }): PaneLayout {
  return clampLayout({
    left: chosen.left,
    right: chosen.right,
    bottom: chosen.bottom ?? defaultEvidenceHeight(viewport.height),
    catalog: chosen.catalog,
    assistant: chosen.assistant,
  }, viewport);
}

function readNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function loadLayout(): ChosenLayout {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CHOSEN };
    const parsed = JSON.parse(raw) as Partial<ChosenLayout>;
    const savedBottom = parsed.bottom;
    const bottom = savedBottom === undefined || savedBottom === null || savedBottom === LEGACY_BOTTOM
      ? null
      : readNumber(savedBottom, Number.NaN);
    const chosenBottom = bottom === null || !Number.isFinite(bottom) ? null : bottom;
    return {
      left: readNumber(parsed.left, DEFAULT_CHOSEN.left),
      right: readNumber(parsed.right, DEFAULT_CHOSEN.right),
      bottom: chosenBottom,
      catalog: readNumber(parsed.catalog, DEFAULT_CHOSEN.catalog),
      assistant: readNumber(parsed.assistant, DEFAULT_CHOSEN.assistant),
    };
  } catch {
    return { ...DEFAULT_CHOSEN };
  }
}

export function saveLayout(layout: ChosenLayout): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(layout));
}
