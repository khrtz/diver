/**
 * Layout helpers for the board canvas — alignment, distribution, and a
 * masonry-style "tidy" pack. Each function returns a list of moved boxes
 * so the caller can persist them to the appropriate store (image
 * placements via the API, annotations via localStorage).
 */
import type { BoardItem } from "../../../types";
import {
  type Annotation,
  type ObjectId,
  annId,
  annotationBBox,
  imgId,
  isImgId,
  itemIdOf,
  uuidOf,
} from "./boardModel";

export type AlignMode =
  | "left"
  | "center-h"
  | "right"
  | "top"
  | "middle-v"
  | "bottom";

export type DistributeMode = "horizontal" | "vertical";

export interface LayoutBox {
  id: ObjectId;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Build a flat list of boxes for the selected ids, skipping group containers
 *  (groups are virtual — their bbox is derived from descendants). */
export function buildBoxes(
  ids: Iterable<ObjectId>,
  placements: BoardItem[],
  annotations: Record<string, Annotation>,
): LayoutBox[] {
  const placementMap = new Map<number, BoardItem>();
  for (const p of placements) placementMap.set(p.itemId, p);
  const out: LayoutBox[] = [];
  for (const id of ids) {
    if (isImgId(id)) {
      const p = placementMap.get(itemIdOf(id));
      if (!p) continue;
      out.push({ id, x: p.x, y: p.y, width: p.width, height: p.height });
    } else {
      const a = annotations[uuidOf(id)];
      if (!a) continue;
      if (a.kind === "group") continue;
      const b = annotationBBox(a);
      out.push({ id, x: b.x, y: b.y, width: b.width, height: b.height });
    }
  }
  return out;
}

/** Aligns every box to the same edge / center axis. */
export function align(boxes: LayoutBox[], mode: AlignMode): LayoutBox[] {
  if (boxes.length < 2) return boxes;
  const minX = Math.min(...boxes.map((b) => b.x));
  const maxX = Math.max(...boxes.map((b) => b.x + b.width));
  const minY = Math.min(...boxes.map((b) => b.y));
  const maxY = Math.max(...boxes.map((b) => b.y + b.height));
  return boxes.map((b) => {
    const c = { ...b };
    switch (mode) {
      case "left":
        c.x = minX;
        break;
      case "right":
        c.x = maxX - b.width;
        break;
      case "center-h":
        c.x = (minX + maxX) / 2 - b.width / 2;
        break;
      case "top":
        c.y = minY;
        break;
      case "bottom":
        c.y = maxY - b.height;
        break;
      case "middle-v":
        c.y = (minY + maxY) / 2 - b.height / 2;
        break;
    }
    return c;
  });
}

/**
 * Distributes boxes so the gap between consecutive ones is equal — Figma's
 * "Tidy up" distribute behavior. Operates on the chosen axis only.
 */
export function distribute(
  boxes: LayoutBox[],
  mode: DistributeMode,
): LayoutBox[] {
  if (boxes.length < 3) return boxes;
  const axis = mode === "horizontal" ? "x" : "y";
  const size = mode === "horizontal" ? "width" : "height";
  // Sort by leading edge.
  const sorted = boxes.slice().sort((a, b) => a[axis] - b[axis]);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const span = last[axis] + last[size] - first[axis];
  const totalSize = sorted.reduce((s, b) => s + b[size], 0);
  const gapTotal = span - totalSize;
  const gap = gapTotal / (sorted.length - 1);
  let cursor = first[axis];
  const moved = new Map<ObjectId, LayoutBox>();
  for (const b of sorted) {
    const updated = { ...b, [axis]: cursor } as LayoutBox;
    moved.set(b.id, updated);
    cursor += b[size] + gap;
  }
  return boxes.map((b) => moved.get(b.id) ?? b);
}

/**
 * Masonry-style tidy: pack boxes into N variable-width columns, placing each
 * in the currently shortest column. Sizes are preserved — only positions
 * change — so repeatedly running tidy is idempotent and never blows tiles
 * up or shrinks them. Each column's width is the max width of any item in
 * that column (assigned greedily, largest first).
 */
export function tidy(
  boxes: LayoutBox[],
  opts: {
    gap?: number;
    columns?: number;
  } = {},
): LayoutBox[] {
  if (boxes.length < 2) return boxes;
  const gap = opts.gap ?? 24;
  const columns =
    opts.columns ?? Math.max(1, Math.round(Math.sqrt(boxes.length)));

  // Origin = topmost-leftmost of the input set.
  const origin = {
    x: Math.min(...boxes.map((b) => b.x)),
    y: Math.min(...boxes.map((b) => b.y)),
  };

  // Sort by height descending — taller tiles first balance columns better,
  // since a single tall tile dominates its column's running height.
  const sorted = boxes.slice().sort((a, b) => b.height - a.height);

  // First pass: assign each box to its column (shortest-first heuristic).
  const colHeights = new Array(columns).fill(0);
  const colWidths = new Array(columns).fill(0);
  const colOf = new Map<ObjectId, number>();
  for (const b of sorted) {
    let col = 0;
    for (let i = 1; i < columns; i++) {
      if (colHeights[i] < colHeights[col]) col = i;
    }
    colOf.set(b.id, col);
    colHeights[col] += b.height + gap;
    colWidths[col] = Math.max(colWidths[col], b.width);
  }

  // Compute each column's x offset based on the running width.
  const colX: number[] = [];
  let runX = origin.x;
  for (let c = 0; c < columns; c++) {
    colX[c] = runX;
    runX += colWidths[c] + gap;
  }

  // Second pass: place each box at (colX[col], runningY[col]) — preserves size.
  const colY = new Array(columns).fill(origin.y);
  const out = new Map<ObjectId, LayoutBox>();
  for (const b of sorted) {
    const col = colOf.get(b.id)!;
    const x = colX[col] + (colWidths[col] - b.width) / 2;
    const y = colY[col];
    out.set(b.id, { ...b, x, y });
    colY[col] = y + b.height + gap;
  }
  return boxes.map((b) => out.get(b.id) ?? b);
}

/** Pack into a grid with all cells sized to a common tile (PureRef-ish). */
export function gridPack(
  boxes: LayoutBox[],
  opts: { tileSize?: number; gap?: number; columns?: number } = {},
): LayoutBox[] {
  if (boxes.length === 0) return boxes;
  const tile = opts.tileSize ?? medianHeight(boxes);
  const gap = opts.gap ?? 16;
  const columns =
    opts.columns ?? Math.max(1, Math.ceil(Math.sqrt(boxes.length)));
  const origin = {
    x: Math.min(...boxes.map((b) => b.x)),
    y: Math.min(...boxes.map((b) => b.y)),
  };
  return boxes.map((b, i) => {
    const col = i % columns;
    const row = Math.floor(i / columns);
    return {
      ...b,
      x: origin.x + col * (tile + gap),
      y: origin.y + row * (tile + gap),
      // Shrink to fit while preserving aspect.
      width: tile,
      height: (tile * b.height) / Math.max(1, b.width),
    };
  });
}

function medianHeight(boxes: LayoutBox[]): number {
  const hs = boxes.map((b) => b.height).sort((a, b) => a - b);
  return hs[Math.floor(hs.length / 2)] ?? 240;
}

/** Apply layout boxes back to placements + annotations. Returns the patches
 *  the caller should persist. */
export function applyLayout(
  layout: LayoutBox[],
  placements: BoardItem[],
  annotations: Record<string, Annotation>,
): {
  placementUpdates: BoardItem[];
  annotationUpdates: Annotation[];
} {
  const placementMap = new Map<number, BoardItem>();
  for (const p of placements) placementMap.set(p.itemId, p);
  const placementUpdates: BoardItem[] = [];
  const annotationUpdates: Annotation[] = [];
  for (const b of layout) {
    if (isImgId(b.id)) {
      const p = placementMap.get(itemIdOf(b.id));
      if (!p) continue;
      if (
        p.x === b.x &&
        p.y === b.y &&
        p.width === b.width &&
        p.height === b.height
      )
        continue;
      placementUpdates.push({
        ...p,
        x: b.x,
        y: b.y,
        width: b.width,
        height: b.height,
      });
    } else {
      const a = annotations[uuidOf(b.id)];
      if (!a || a.kind === "group") continue;
      annotationUpdates.push({
        ...a,
        x: b.x,
        y: b.y,
        width: b.width,
        height: b.height,
      } as Annotation);
    }
  }
  return { placementUpdates, annotationUpdates };
}

void annId;
void imgId;
