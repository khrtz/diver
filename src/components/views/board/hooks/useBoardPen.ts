import { useRef, useState } from "react";
import {
  type DrawAnnotation,
  annId,
  newId,
  type BoardMeta,
} from "../boardModel";
import type { PenStyle } from "../BoardPenPicker";

interface PreviewState {
  points: { x: number; y: number }[];
  widths: number[];
}

interface Args {
  meta: BoardMeta;
  /** Returns the highest current zOrder + 1. */
  nextTopZ: () => number;
  upsertAnnotation: (a: DrawAnnotation) => void;
  removeAnnotations: (ids: string[]) => void;
  pushHistory: (force?: boolean) => void;
  setSelected: (next: Set<string>) => void;
  /** Current zoom level — finer sampling at high zoom. */
  zoom: number;
  /** Current pan offset — used by velocity calc. */
  pan: { x: number; y: number };
  /** Bounding-rect lookup for the canvas element. */
  containerRect: () => DOMRect | null;
}

/**
 * Pen drawing state machine + commit. Captures pointer samples with width
 * driven by stylus pressure (when available) or velocity (mouse fallback),
 * then builds a normalized DrawAnnotation. Eraser style intersects existing
 * `draw` annotations and deletes them instead of creating a new stroke.
 *
 * The hook returns three phases:
 *   - `start(world, e)` to begin a stroke
 *   - `move(world, e)` to add a sample mid-drag
 *   - `commit()` to persist (or erase)
 */
export function useBoardPen({
  meta,
  nextTopZ,
  upsertAnnotation,
  removeAnnotations,
  pushHistory,
  zoom,
  pan,
  containerRect,
}: Args) {
  void containerRect;
  void pan;
  const [drawing, setDrawing] = useState(false);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const bufRef = useRef<{ x: number; y: number }[]>([]);
  const widthsRef = useRef<number[]>([]);
  const lastSampleRef = useRef<{
    x: number;
    y: number;
    t: number;
  } | null>(null);

  const [color, setColor] = useState("#ff5371");
  const [width, setWidth] = useState(3);
  const [style, setStyle] = useState<PenStyle>("ink");

  const computeStrokeWidth = (
    ev: PointerEvent | React.PointerEvent,
    last: { x: number; y: number; t: number } | null,
  ): number => {
    const pe = ev as PointerEvent;
    const isStylus = pe.pointerType === "pen";
    if (isStylus && pe.pressure > 0.05) {
      return 0.45 + Math.min(1, pe.pressure) * 1.15;
    }
    if (!last) return 1;
    // Approximate velocity from screen-space delta divided by elapsed time.
    const dx = pe.clientX - (last.x * zoom);
    const dy = pe.clientY - (last.y * zoom);
    const dt = Math.max(1, pe.timeStamp - last.t);
    const speed = Math.hypot(dx, dy) / dt;
    const t = Math.min(1, speed / 2);
    return 1.3 - t * 0.7;
  };

  const start = (world: { x: number; y: number }, e: React.PointerEvent) => {
    const w0 = computeStrokeWidth(e, null);
    bufRef.current = [{ x: world.x, y: world.y }];
    widthsRef.current = [w0];
    lastSampleRef.current = { x: world.x, y: world.y, t: e.timeStamp };
    setDrawing(true);
  };

  const move = (world: { x: number; y: number }, e: PointerEvent) => {
    const buf = bufRef.current;
    const widths = widthsRef.current;
    const last = buf[buf.length - 1];
    const dx = world.x - last.x;
    const dy = world.y - last.y;
    const minDist = 2 / Math.max(0.5, zoom);
    if (dx * dx + dy * dy <= minDist * minDist) return;
    buf.push(world);
    widths.push(computeStrokeWidth(e, lastSampleRef.current));
    lastSampleRef.current = { x: world.x, y: world.y, t: e.timeStamp };
    setPreview({ points: [...buf], widths: [...widths] });
  };

  /** Finalize the in-flight stroke. Returns the new annotation's id, or
   *  null when the gesture was an eraser / too short / etc. */
  const commit = (): string | null => {
    const buf = bufRef.current;
    const widths = widthsRef.current;
    const reset = () => {
      bufRef.current = [];
      widthsRef.current = [];
      lastSampleRef.current = null;
      setDrawing(false);
      setPreview(null);
    };
    if (buf.length < 2) {
      reset();
      return null;
    }

    if (style === "eraser") {
      const radius = width + 6;
      const r2 = radius * radius;
      const bx0 = Math.min(...buf.map((p) => p.x)) - radius;
      const by0 = Math.min(...buf.map((p) => p.y)) - radius;
      const bx1 = Math.max(...buf.map((p) => p.x)) + radius;
      const by1 = Math.max(...buf.map((p) => p.y)) + radius;
      const toDelete: string[] = [];
      for (const ann of Object.values(meta.annotations)) {
        if (ann.kind !== "draw") continue;
        if (
          ann.x + ann.width < bx0 ||
          ann.y + ann.height < by0 ||
          ann.x > bx1 ||
          ann.y > by1
        )
          continue;
        let hit = false;
        outer: for (const ap of ann.points) {
          const px = ap.x * ann.width + ann.x;
          const py = ap.y * ann.height + ann.y;
          for (const ep of buf) {
            const ddx = ep.x - px;
            const ddy = ep.y - py;
            if (ddx * ddx + ddy * ddy < r2) {
              hit = true;
              break outer;
            }
          }
        }
        if (hit) toDelete.push(ann.id);
      }
      if (toDelete.length > 0) {
        pushHistory(true);
        removeAnnotations(toDelete);
      }
      reset();
      return null;
    }

    pushHistory(true);
    const minX = Math.min(...buf.map((p) => p.x));
    const minY = Math.min(...buf.map((p) => p.y));
    const maxX = Math.max(...buf.map((p) => p.x));
    const maxY = Math.max(...buf.map((p) => p.y));
    const w = Math.max(2, maxX - minX);
    const h = Math.max(2, maxY - minY);
    const norm = buf.map((p) => ({
      x: (p.x - minX) / w,
      y: (p.y - minY) / h,
    }));
    const a: DrawAnnotation = {
      id: newId(),
      kind: "draw",
      x: minX,
      y: minY,
      width: w,
      height: h,
      rotation: 0,
      zOrder: nextTopZ(),
      parentId: null,
      points: norm,
      stroke: color,
      strokeWidth: width,
      widths: widths.length === buf.length ? widths.slice() : undefined,
      style,
    };
    upsertAnnotation(a);
    reset();
    return annId(a.id);
  };

  return {
    drawing,
    preview,
    color,
    width,
    style,
    setColor,
    setWidth,
    setStyle,
    start,
    move,
    commit,
  };
}
