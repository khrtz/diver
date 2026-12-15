/**
 * Board object model — unifies image placements with vector annotations
 * (text, sticky, shape, arrow, frame, group) under a single ID space so
 * selection, z-order, hierarchy, and persistence work uniformly.
 *
 * Image placements stay in the SQLite-backed BoardItem table. Annotations
 * and per-tile UI metadata (parentId, locked, hidden, label) live in
 * localStorage so we ship without a schema migration. The two halves are
 * stitched into a single in-memory object graph at render time.
 */
import type { BoardItem } from "../../../types";

export type ObjectId = string;

/** Encode an image placement as `"img:<itemId>"`. */
export const imgId = (itemId: number): ObjectId => `img:${itemId}`;
/** Encode an annotation reference as `"ann:<uuid>"`. */
export const annId = (uuid: string): ObjectId => `ann:${uuid}`;

export const isImgId = (id: ObjectId) => id.startsWith("img:");
export const isAnnId = (id: ObjectId) => id.startsWith("ann:");
export const itemIdOf = (id: ObjectId): number => parseInt(id.slice(4), 10);
export const uuidOf = (id: ObjectId): string => id.slice(4);

/** Generates a short, URL-safe id. Not crypto-grade — fine for local IDs. */
export function newId(): string {
  return (
    Date.now().toString(36).slice(-4) +
    Math.random().toString(36).slice(2, 8)
  );
}

// ---------------------------------------------------------------- annotations

export type AnnotationKind =
  | "text"
  | "sticky"
  | "rect"
  | "ellipse"
  | "arrow"
  | "frame"
  | "group"
  | "draw"
  | "stamp"
  | "imageRef";

interface AnnotationBase {
  id: string;
  kind: AnnotationKind;
  /** World-space top-left. */
  x: number;
  y: number;
  /** World-space size. Arrows store endpoints in (x,y)+(width,height) deltas. */
  width: number;
  height: number;
  rotation: number;
  zOrder: number;
  /** ID of containing group/frame annotation, or null for top-level. */
  parentId: string | null;
  /** Locked items don't respond to drag/resize. */
  locked?: boolean;
  /** Hidden items don't render. */
  hidden?: boolean;
}

export interface TextAnnotation extends AnnotationBase {
  kind: "text";
  text: string;
  fontSize: number;
  color: string;
  align: "left" | "center" | "right";
  bold?: boolean;
  italic?: boolean;
}

export type StickyShape = "square" | "wide" | "tall" | "cloud" | "diamond";
export type StickyFont = "sans" | "serif" | "mono" | "handwritten";

export interface StickyAnnotation extends AnnotationBase {
  kind: "sticky";
  text: string;
  /** Background paper color. */
  color: string;
  /** Optional accent stripe along the sticky's left edge (kanban-style). */
  accent?: string | null;
  fontSize: number;
  fontFamily?: StickyFont;
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  /** Visual paper shape; "cloud" and "diamond" are SVG masks. */
  shape?: StickyShape;
  /** Degrees of decorative tilt — purely visual, ignored for hit testing. */
  tilt?: number;
  /** Inline emoji reactions. Each emoji maps to a count. */
  reactions?: Record<string, number>;
  /** When true, height auto-adjusts to fit text on edit. */
  autoFit?: boolean;
}

export interface ShapeAnnotation extends AnnotationBase {
  kind: "rect" | "ellipse";
  fill: string; // rgba string or "transparent"
  stroke: string;
  strokeWidth: number;
  text?: string;
  textColor?: string;
}

export interface ArrowAnnotation extends AnnotationBase {
  kind: "arrow";
  /** Endpoints are (x,y) and (x+width, y+height) — width/height may be negative. */
  stroke: string;
  strokeWidth: number;
  /** "none" | "arrow" — head at the second endpoint. */
  endHead: "none" | "arrow";
  /** Optional label rendered above the line midpoint. */
  text?: string;
}

export interface FrameAnnotation extends AnnotationBase {
  kind: "frame";
  name: string;
  /** Background fill. Children are clipped to the frame box. */
  fill: string;
  stroke: string;
}

export interface GroupAnnotation extends AnnotationBase {
  kind: "group";
  /** Optional display name; falls back to "Group" in the layers panel. */
  name?: string;
}

export interface DrawAnnotation extends AnnotationBase {
  kind: "draw";
  /** Polyline points relative to (x, y). Stored normalized so resizing the
   *  bbox just scales the path. */
  points: Array<{ x: number; y: number }>;
  stroke: string;
  /** Base stroke width in world pixels. */
  strokeWidth: number;
  /**
   * Per-point width multipliers (0..2 typical). When present and non-empty
   * the renderer draws a variable-width filled ribbon — pressure / velocity
   * shapes the line. When absent, falls back to a constant-width stroke.
   */
  widths?: number[];
  /** Visual style — ink/marker/highlighter/pencil/eraser. */
  style?: "ink" | "marker" | "highlighter" | "pencil" | "eraser";
}

export interface StampAnnotation extends AnnotationBase {
  kind: "stamp";
  /** A single emoji or short string rendered at fontSize covering the bbox. */
  emoji: string;
}

/**
 * Image reference — second copy of an existing library image as an
 * annotation. The DB-level `board_items` placement is unique per
 * (board_id, item_id), so we route additional copies through the
 * annotation system instead. Lets the user drop the same reference
 * into mood / outfit / anatomy boards (or multiple times inside one
 * board) without a schema migration. Asset resolution reuses the
 * normal `fileSrcForItem(itemId, ...)` path.
 */
export interface ImageRefAnnotation extends AnnotationBase {
  kind: "imageRef";
  /** The library item this reference points at. */
  itemId: number;
  /** Optional crop rect (same shape as ImageMeta.crop). */
  crop?: { x: number; y: number; w: number; h: number };
}

export type Annotation =
  | TextAnnotation
  | StickyAnnotation
  | ShapeAnnotation
  | ArrowAnnotation
  | FrameAnnotation
  | GroupAnnotation
  | DrawAnnotation
  | StampAnnotation
  | ImageRefAnnotation;

/** Per-image metadata layered on top of BoardItem (lives in localStorage). */
export interface ImageMeta {
  parentId: string | null;
  locked?: boolean;
  hidden?: boolean;
  /** Optional user-given name shown in the layers panel. */
  label?: string;
  /** Border color override. */
  borderColor?: string;
  /**
   * Display crop rect, normalized 0..1 of the natural image. Defaults to
   * the full image when missing. Editing crop never touches the source
   * file — it's purely a per-board view of the same image.
   */
  crop?: { x: number; y: number; w: number; h: number };
}

export interface BoardMeta {
  /** Schema version — bump when the on-disk shape changes. */
  version: 1;
  annotations: Record<string, Annotation>;
  imageMeta: Record<number, ImageMeta>;
  /** Canvas background color (CSS string) or null to fall back to theme. */
  bgColor?: string | null;
  /** Whether the alignment grid overlay is drawn on the canvas. */
  showGrid?: boolean;
  /** World-space grid spacing in pixels. */
  gridSize?: number;
  /** Whether dragged objects snap to the grid. */
  snapToGrid?: boolean;
}

export const emptyBoardMeta = (): BoardMeta => ({
  version: 1,
  annotations: {},
  imageMeta: {},
  bgColor: null,
  showGrid: false,
  gridSize: 32,
  snapToGrid: false,
});

const STORAGE_PREFIX = "board-meta:v1:";
const storageKey = (boardId: number) => `${STORAGE_PREFIX}${boardId}`;

export function loadBoardMeta(boardId: number): BoardMeta {
  try {
    const raw = localStorage.getItem(storageKey(boardId));
    if (!raw) return emptyBoardMeta();
    const parsed = JSON.parse(raw) as BoardMeta;
    if (!parsed || parsed.version !== 1) return emptyBoardMeta();
    return {
      version: 1,
      annotations: parsed.annotations ?? {},
      imageMeta: parsed.imageMeta ?? {},
      bgColor: parsed.bgColor ?? null,
      showGrid: parsed.showGrid ?? false,
      gridSize: parsed.gridSize ?? 32,
      snapToGrid: parsed.snapToGrid ?? false,
    };
  } catch {
    return emptyBoardMeta();
  }
}

export function saveBoardMeta(boardId: number, meta: BoardMeta): void {
  try {
    localStorage.setItem(storageKey(boardId), JSON.stringify(meta));
  } catch (e) {
    console.error("saveBoardMeta failed", e);
  }
}

// ---------------------------------------------------------------- bbox

export interface BBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Bounding box for a single annotation (arrows normalize negative deltas). */
export function annotationBBox(a: Annotation): BBox {
  if (a.kind === "arrow") {
    const x1 = a.x;
    const y1 = a.y;
    const x2 = a.x + a.width;
    const y2 = a.y + a.height;
    return {
      x: Math.min(x1, x2),
      y: Math.min(y1, y2),
      width: Math.abs(a.width),
      height: Math.abs(a.height),
    };
  }
  return { x: a.x, y: a.y, width: a.width, height: a.height };
}

export function unionBBox(a: BBox | null, b: BBox): BBox {
  if (!a) return b;
  const x1 = Math.min(a.x, b.x);
  const y1 = Math.min(a.y, b.y);
  const x2 = Math.max(a.x + a.width, b.x + b.width);
  const y2 = Math.max(a.y + a.height, b.y + b.height);
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}

// ---------------------------------------------------------------- hierarchy

/**
 * Resolves the entire descendant set under a group/frame, walking through
 * nested groups. Includes the root id itself.
 */
export function descendantsOf(
  rootId: ObjectId,
  meta: BoardMeta,
  imgIdsByParent: Map<string, ObjectId[]>,
  annIdsByParent: Map<string, ObjectId[]>,
): Set<ObjectId> {
  const out = new Set<ObjectId>();
  const stack: ObjectId[] = [rootId];
  while (stack.length) {
    const id = stack.pop()!;
    if (out.has(id)) continue;
    out.add(id);
    if (isAnnId(id)) {
      const a = meta.annotations[uuidOf(id)];
      if (a && (a.kind === "group" || a.kind === "frame")) {
        const childAnns = annIdsByParent.get(a.id) ?? [];
        const childImgs = imgIdsByParent.get(a.id) ?? [];
        for (const c of childAnns) stack.push(c);
        for (const c of childImgs) stack.push(c);
      }
    }
  }
  return out;
}

/** Builds parent → children indexes for fast hierarchy walks. */
export function buildHierarchy(
  meta: BoardMeta,
  placements: BoardItem[],
): {
  imgIdsByParent: Map<string, ObjectId[]>;
  annIdsByParent: Map<string, ObjectId[]>;
} {
  const imgIdsByParent = new Map<string, ObjectId[]>();
  const annIdsByParent = new Map<string, ObjectId[]>();
  const push = (
    map: Map<string, ObjectId[]>,
    parentId: string | null,
    id: ObjectId,
  ) => {
    const key = parentId ?? "";
    const arr = map.get(key);
    if (arr) arr.push(id);
    else map.set(key, [id]);
  };
  for (const p of placements) {
    const m = meta.imageMeta[p.itemId];
    push(imgIdsByParent, m?.parentId ?? null, imgId(p.itemId));
  }
  for (const a of Object.values(meta.annotations)) {
    push(annIdsByParent, a.parentId, annId(a.id));
  }
  return { imgIdsByParent, annIdsByParent };
}

// ---------------------------------------------------------------- defaults

export const DEFAULT_STICKY_COLORS = [
  "#fde68a", // yellow
  "#fed7aa", // peach
  "#fca5a5", // pink
  "#fbcfe8", // bubblegum
  "#ddd6fe", // lavender
  "#c7d2fe", // periwinkle
  "#bae6fd", // sky
  "#a7f3d0", // mint
  "#bbf7d0", // basil
  "#fef3c7", // butter
  "#e7e5e4", // stone
  "#1f2937", // ink (dark sticky for white text)
];

export const DEFAULT_STAMPS = [
  "👍",
  "👎",
  "❤️",
  "⭐",
  "🔥",
  "🎯",
  "✅",
  "❓",
  "💡",
  "⚠️",
  "🚀",
  "🎉",
];

export const DEFAULT_REACTIONS = ["👍", "❤️", "🎯", "🔥", "💡"];

export const DEFAULT_TEXT_COLOR_DARK = "#e5e7eb";
export const DEFAULT_TEXT_COLOR_LIGHT = "#0d1140";

export const DEFAULT_SHAPE_FILL = "rgba(255,255,255,0.04)";
export const DEFAULT_SHAPE_STROKE = "#5cc8ff";
export const DEFAULT_FRAME_FILL = "rgba(255,255,255,0.02)";
export const DEFAULT_ARROW_STROKE = "#5cc8ff";
