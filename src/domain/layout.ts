import { cloneArchitecture } from "./architecture";
import type { Architecture } from "./types";

export const CLEANUP_ORIGIN = { x: 48, y: 48 };
export const CLEANUP_COLUMN = 240;
export const CLEANUP_ROW = 128;

function ranksFor(architecture: Architecture): Map<string, number> {
  const ranks = new Map(architecture.nodes.map((node) => [node.id, 0]));
  const limit = architecture.nodes.length;
  for (let pass = 0; pass < limit; pass += 1) {
    let changed = false;
    for (const edge of architecture.edges) {
      const next = (ranks.get(edge.source) ?? 0) + 1;
      const current = ranks.get(edge.target) ?? 0;
      if (next > current && next < limit) {
        ranks.set(edge.target, next);
        changed = true;
      }
    }
    if (!changed) break;
  }
  return ranks;
}

export function cleanedPositions(architecture: Architecture): Map<string, { x: number; y: number }> {
  const ranks = ranksFor(architecture);
  const columns = new Map<number, Architecture["nodes"]>();
  for (const node of architecture.nodes) {
    const rank = ranks.get(node.id) ?? 0;
    const column = columns.get(rank) ?? [];
    column.push(node);
    columns.set(rank, column);
  }
  const positions = new Map<string, { x: number; y: number }>();
  for (const [rank, nodes] of columns) {
    const ordered = [...nodes].sort((left, right) => left.position.y - right.position.y || left.position.x - right.position.x || left.label.localeCompare(right.label));
    ordered.forEach((node, index) => {
      positions.set(node.id, {
        x: CLEANUP_ORIGIN.x + rank * CLEANUP_COLUMN,
        y: CLEANUP_ORIGIN.y + index * CLEANUP_ROW,
      });
    });
  }
  return positions;
}

export function layoutAlreadyClean(architecture: Architecture): boolean {
  const positions = cleanedPositions(architecture);
  return architecture.nodes.every((node) => {
    const next = positions.get(node.id);
    return next !== undefined && next.x === node.position.x && next.y === node.position.y;
  });
}

export function cleanArchitectureLayout(architecture: Architecture): Architecture {
  if (layoutAlreadyClean(architecture)) return architecture;
  const next = cloneArchitecture(architecture);
  const positions = cleanedPositions(next);
  for (const node of next.nodes) {
    const position = positions.get(node.id);
    if (position) node.position = position;
  }
  next.revision = architecture.revision + 1;
  return next;
}
