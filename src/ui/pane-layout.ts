export interface PaneLayout {
  left: number;
  right: number;
  bottom: number;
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

const STORAGE_KEY = "architecture-lab-layout-v3";

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export function clampLayout(layout: PaneLayout, viewport: { width: number; height: number }): PaneLayout {
  const maxSide = Math.max(200, Math.min(Math.floor(viewport.width * 0.4), Math.floor((viewport.width - 320) / 2)));
  const maxBottom = Math.max(160, Math.floor(viewport.height * 0.62));
  return {
    left: clamp(layout.left, 200, maxSide),
    right: clamp(layout.right, 240, maxSide),
    bottom: clamp(layout.bottom, 160, maxBottom),
    catalog: clamp(layout.catalog, 120, Math.max(160, viewport.height - 280)),
    assistant: clamp(layout.assistant, 0.25, 0.75),
  };
}

export function loadLayout(): PaneLayout {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_LAYOUT;
    const parsed = JSON.parse(raw) as Partial<PaneLayout>;
    return clampLayout({ ...DEFAULT_LAYOUT, ...parsed }, { width: window.innerWidth, height: window.innerHeight });
  } catch {
    return DEFAULT_LAYOUT;
  }
}

export function saveLayout(layout: PaneLayout): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(layout));
}
