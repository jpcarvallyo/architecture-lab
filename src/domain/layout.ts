import { cloneArchitecture } from "./architecture";
import type { Architecture } from "./types";

export const CLEANUP_ORIGIN = { x: 48, y: 48 };
export const CLEANUP_COLUMN = 200;
export const CLEANUP_ROW = 176;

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

function parentsOf(architecture: Architecture): Map<string, string[]> {
  const parents = new Map(architecture.nodes.map((node) => [node.id, [] as string[]]));
  for (const edge of architecture.edges) {
    parents.get(edge.target)?.push(edge.source);
  }
  return parents;
}

function sharesParent(parents: Map<string, string[]>, left: string, right: string): boolean {
  const leftParents = parents.get(left) ?? [];
  return (parents.get(right) ?? []).some((parent) => leftParents.includes(parent));
}

export function cleanedPositions(architecture: Architecture): Map<string, { x: number; y: number }> {
  const ranks = ranksFor(architecture);
  const parents = parentsOf(architecture);
  const columns = new Map<number, Architecture["nodes"]>();
  for (const node of architecture.nodes) {
    const rank = ranks.get(node.id) ?? 0;
    const column = columns.get(rank) ?? [];
    column.push(node);
    columns.set(rank, column);
  }
  const positions = new Map<string, { x: number; y: number }>();
  const placed: Array<{ id: string; row: number }> = [];
  const orderedRanks = [...columns.keys()].sort((left, right) => left - right);
  for (const rank of orderedRanks) {
    const nodes = columns.get(rank) ?? [];
    const ordered = [...nodes].sort((left, right) => left.position.y - right.position.y || left.position.x - right.position.x || left.label.localeCompare(right.label));
    const usedInColumn = new Set<number>();
    for (const node of ordered) {
      let row = 0;
      while (
        usedInColumn.has(row)
        || placed.some((item) => item.row === row && sharesParent(parents, item.id, node.id))
      ) {
        row += 1;
      }
      usedInColumn.add(row);
      placed.push({ id: node.id, row });
      positions.set(node.id, {
        x: CLEANUP_ORIGIN.x + rank * CLEANUP_COLUMN,
        y: CLEANUP_ORIGIN.y + row * CLEANUP_ROW,
      });
    }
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
