import { useEffect, useMemo, useRef, useState } from "react";
import type { BoardItem, Item } from "../../../types";
import BoardTile from "./BoardTile";
import BoardAnnotation, { smoothPath, ribbonPath } from "./BoardAnnotation";
import BoardPenPicker, { type PenStyle } from "./BoardPenPicker";
import BoardToolbar, { type Tool } from "./BoardToolbar";
import BoardLayersPanel from "./BoardLayersPanel";
import BoardInspector from "./BoardInspector";
import { api } from "../../../api";
import { useStore } from "../../../store";
import { runImport } from "../../../activity";
import {
  type Annotation,
  type ArrowAnnotation,
  type DrawAnnotation,
  type FrameAnnotation,
  type GroupAnnotation,
  type ImageMeta,
  type ObjectId,
  type ShapeAnnotation,
  type StampAnnotation,
  type StickyAnnotation,
  type TextAnnotation,
  annId,
  annotationBBox,
  imgId,
  isAnnId,
  isImgId,
  itemIdOf,
  newId,
  uuidOf,
  unionBBox,
  DEFAULT_ARROW_STROKE,
  DEFAULT_SHAPE_FILL,
  DEFAULT_SHAPE_STROKE,
  DEFAULT_FRAME_FILL,
  DEFAULT_STICKY_COLORS,
  DEFAULT_TEXT_COLOR_DARK,
} from "./boardModel";
import { useBoardMeta } from "./useBoardMeta";
import { useBoardHistory } from "./hooks/useBoardHistory";
import { useBoardSelection } from "./hooks/useBoardSelection";
import { exportBoardPng } from "./services/boardExport";
import { copyImageToClipboard } from "./services/boardClipboard";
import { exportBoardFile, importBoardFile } from "./services/boardFile";
import { openAlwaysOnTopBoard, readAotBoardId } from "./services/boardAOT";
import StressTestOverlay from "./StressTestOverlay";
import BoardContextMenu, {
  type ContextMenuItem,
  ICONS as CMI,
} from "./BoardContextMenu";
import {
  align as arrangeAlign,
  applyLayout,
  buildBoxes,
  distribute as arrangeDistribute,
  gridPack,
  tidy as arrangeTidy,
  type AlignMode,
  type DistributeMode,
} from "./boardArrange";
import { buildTemplate, type TemplateKind } from "./boardTemplates";
import {
  PanelRightOpen,
  Palette,
  Undo2,
  Redo2,
  Download,
  Pin,
  Maximize2,
  MoreHorizontal,
} from "lucide-react";
import { cn } from "../../../lib/utils";

interface Props {
  boardId: number;
  items: Item[];
  placements: BoardItem[];
  onPlacementsChange: (next: BoardItem[]) => void;
  onRemoveSelected: (ids: number[]) => void;
  /**
   * When true, an internal animation drives pan + zoom on a slow,
   * realistic camera path (Lissajous pan + breathing zoom) so the stress
   * harness can measure FPS without the user having to keep panning by
   * hand. Speeds match how a real reviewer browses a board, not a
   * frantic flyover.
   */
  autoPilot?: boolean;
}

type Handle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

interface DragState {
  kind: "move" | "resize" | "arrow-end" | "rotate";
  handle?: Handle;
  arrowEnd?: "start" | "end";
  startClient: { x: number; y: number };
  /** Snapshot of every object's start state, keyed by ObjectId. */
  startObjects: Map<
    ObjectId,
    { x: number; y: number; width: number; height: number; rotation?: number }
  >;
  /** The object the user actually grabbed — drives snapping & resize. */
  primaryId: ObjectId;
  /** World-space center of the rotated object (rotate kind). */
  rotateCenter?: { x: number; y: number };
  /** Initial rotation angle reading at drag start (rotate kind). */
  rotateStartAngle?: number;
  /** Object's rotation at drag start. */
  rotateInitial?: number;
}

interface DrawState {
  kind: "rect" | "ellipse" | "arrow" | "frame";
  startWorld: { x: number; y: number };
  currentWorld: { x: number; y: number };
}

interface PanState {
  startClient: { x: number; y: number };
  startPan: { x: number; y: number };
}

interface MarqueeState {
  startCanvas: { x: number; y: number };
  current: { x: number; y: number };
}

interface SnapGuides {
  vertical: number[];
  horizontal: number[];
}

const MIN_TILE = 40;
const ZOOM_MIN = 0.1;
const ZOOM_MAX = 6;
const SAVE_DEBOUNCE_MS = 250;
const SNAP_PX = 6;
const MIN_DRAW_SIZE = 8;

export default function BoardCanvas({
  boardId,
  items,
  placements,
  onPlacementsChange,
  onRemoveSelected,
  autoPilot,
}: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  /**
   * Hybrid zoom: tiles are physically sized by `committedZoom`, while the
   * wrapper's CSS transform applies `(zoom / committedZoom)` as a fast
   * GPU scale. During an active wheel-zoom we only update `zoom` — every
   * tile's width / height / position stays referentially equal so React
   * skips reconciliation. Once the user stops scrolling for ~120ms, we
   * commit the new zoom into tile sizes for crisp rasterization.
   */
  const [committedZoom, setCommittedZoom] = useState(1);
  const commitTimerRef = useRef<number | null>(null);
  useEffect(() => {
    if (commitTimerRef.current) window.clearTimeout(commitTimerRef.current);
    commitTimerRef.current = window.setTimeout(() => {
      setCommittedZoom(zoom);
      commitTimerRef.current = null;
    }, 120);
    return () => {
      if (commitTimerRef.current) {
        window.clearTimeout(commitTimerRef.current);
        commitTimerRef.current = null;
      }
    };
  }, [zoom]);
  const [tool, setTool] = useState<Tool>("select");
  const [editingId, setEditingId] = useState<ObjectId | null>(null);
  const [layersOpen, setLayersOpen] = useState(true);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    targetId: ObjectId | null;
  } | null>(null);
  const [bgPickerOpen, setBgPickerOpen] = useState(false);
  const [stressOpen, setStressOpen] = useState(false);

  const {
    meta,
    upsertAnnotation,
    upsertAnnotationsBulk,
    removeAnnotations,
    setImageMeta,
    setImageMetaBulk,
    replaceMeta,
    setBgColor,
    setShowGrid,
    setGridSize,
    setSnapToGrid,
  } = useBoardMeta(boardId);
  const replaceMetaBg = (c: string | null) => setBgColor(c);

  // History (undo/redo) is a thin hook around the placements + meta pair.
  const {
    push: pushHistory,
    undo: undoRaw,
    redo: redoRaw,
    canUndo,
    canRedo,
  } = useBoardHistory({ placements, meta, onPlacementsChange, replaceMeta });
  const undo = () => {
    undoRaw();
    setEditingId(null);
  };
  const redo = () => {
    redoRaw();
    setEditingId(null);
  };

  const {
    selected,
    setSelected,
    topAncestor,
    isHidden,
    isLocked,
    expandToDescendants: expandSelectionToDescendants,
    hier,
    selectionLocked,
    selectionHidden,
  } = useBoardSelection({ meta, placements });

  const [penDrawing, setPenDrawing] = useState(false);
  const [penPreview, setPenPreview] = useState<
    { points: { x: number; y: number }[]; widths: number[] } | null
  >(null);
  const penBufferRef = useRef<{ x: number; y: number }[]>([]);
  const penWidthsRef = useRef<number[]>([]);
  const penLastSampleRef = useRef<{
    x: number;
    y: number;
    t: number;
  } | null>(null);
  const [penColor, setPenColor] = useState("#ff5371");
  const [penWidth, setPenWidth] = useState(3);
  const [penStyle, setPenStyle] = useState<PenStyle>("ink");
  const lastStampRef = useRef("⭐");

  const exportPng = async () => {
    const { notify } = await import("../../common/Dialog");
    if (!placementsBBox) {
      await notify({ title: "ボードに何もありません。", tone: "warn" });
      return;
    }
    try {
      await exportBoardPng({
        boardId,
        placements,
        meta,
        contentBBox: placementsBBox,
      });
    } catch (err) {
      console.error("exportPng failed", err);
      await notify({
        title: "PNG エクスポート失敗",
        message: (err as Error).message,
        tone: "warn",
      });
    }
  };

  /** Export the entire board (placements + annotations + bg/grid + image
   *  bytes) as a portable `.diver-board` JSON file. */
  const exportBoard = async () => {
    try {
      const board = useStore.getState().boards.find((b) => b.id === boardId);
      await exportBoardFile({
        boardName: board?.name ?? `board-${boardId}`,
        meta,
        placements,
      });
    } catch (err) {
      console.error("exportBoard failed", err);
      const { notify } = await import("../../common/Dialog");
      await notify({
        title: "ボード書き出し失敗",
        message: (err as Error).message,
        tone: "warn",
      });
    }
  };

  /** Hidden file input — clicked programmatically by the import button. */
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const onImportFilePicked = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.currentTarget.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      const sessionId = `board-import-${Date.now()}`;
      const result = await importBoardFile({
        boardId,
        sessionId,
        fileText: text,
      });
      pushHistory(true);
      // Add each new placement to the destination board.
      for (const p of result.placements) {
        try {
          await api.addItemToBoard({
            boardId,
            itemId: p.itemId,
            x: p.x,
            y: p.y,
            width: p.width,
            height: p.height,
            zOrder: p.zOrder,
          });
        } catch (err) {
          console.error("addItemToBoard failed during import", err);
        }
      }
      // Merge the imported meta — preserves the destination's existing
      // annotations rather than nuking them.
      replaceMeta({
        version: 1,
        annotations: { ...meta.annotations, ...result.meta.annotations },
        imageMeta: { ...meta.imageMeta, ...result.meta.imageMeta },
        bgColor: result.meta.bgColor ?? meta.bgColor ?? null,
        showGrid: result.meta.showGrid ?? meta.showGrid,
        gridSize: result.meta.gridSize ?? meta.gridSize,
        snapToGrid: result.meta.snapToGrid ?? meta.snapToGrid,
      });
      await useStore.getState().refreshSidebar();
      await useStore.getState().refreshItems();
    } catch (err) {
      console.error("importBoard failed", err);
      const { notify } = await import("../../common/Dialog");
      await notify({
        title: "ボード読み込み失敗",
        message: (err as Error).message,
        tone: "warn",
      });
    }
  };

  const [dragging, setDragging] = useState<DragState | null>(null);
  const [drawing, setDrawing] = useState<DrawState | null>(null);
  const [panning, setPanning] = useState<PanState | null>(null);
  const [marquee, setMarquee] = useState<MarqueeState | null>(null);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [guides, setGuides] = useState<SnapGuides | null>(null);
  const [viewportSize, setViewportSize] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      setViewportSize({ w: r.width, h: r.height });
    });
    ro.observe(el);
    const r = el.getBoundingClientRect();
    setViewportSize({ w: r.width, h: r.height });
    return () => ro.disconnect();
  }, []);

  // Auto-pilot: slow Lissajous pan + breathing zoom that resembles a
  // real reviewer's camera, not a stress demo. Only runs when explicitly
  // enabled (stress overlay) so the user's normal pan/zoom is untouched.
  useEffect(() => {
    if (!autoPilot) return;
    const el = containerRef.current;
    if (!el) return;
    let raf = 0;
    const start = performance.now();
    const w = el.clientWidth || 1200;
    const h = el.clientHeight || 800;
    const loop = (now: number) => {
      const t = (now - start) / 1000;
      // Slow pan — a few hundred px over many seconds, well below
      // "frantic flyover" but still continuous so culling is exercised.
      const px = Math.sin(t * 0.18) * w * 1.2 + w / 2;
      const py = Math.cos(t * 0.13) * h * 1.2 + h / 2;
      // Zoom breathes 0.5×–1.8× over ~14s so high-density / overview
      // both get measured.
      const zoomT = (Math.sin(t * 0.45) + 1) / 2;
      const z = 0.5 + Math.pow(zoomT, 0.7) * 1.3;
      setZoom(z);
      // Pan is in screen-space. We invert from the desired camera-center
      // world coord — pretend the user wants the world point (cwx, cwy)
      // anchored at the viewport center.
      const cwx = px - w / 2;
      const cwy = py - h / 2;
      setPan({ x: w / 2 - cwx * z, y: h / 2 - cwy * z });
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [autoPilot]);

  const itemMap = useMemo(() => {
    const m = new Map<number, Item>();
    for (const it of items) m.set(it.id, it);
    return m;
  }, [items]);

  const placementMap = useMemo(() => {
    const m = new Map<number, BoardItem>();
    for (const p of placements) m.set(p.itemId, p);
    return m;
  }, [placements]);

  // ------------------------------------------------------------ object lookup helpers
  const getObjectBox = (id: ObjectId) => {
    if (isImgId(id)) {
      const p = placementMap.get(itemIdOf(id));
      if (!p) return null;
      return { x: p.x, y: p.y, width: p.width, height: p.height };
    }
    const a = meta.annotations[uuidOf(id)];
    if (!a) return null;
    if (a.kind === "group") {
      return computeGroupBBox(a.id);
    }
    return annotationBBox(a);
  };

  /** Walks descendants of a group/frame and unions their world boxes. */
  const computeGroupBBox = (rootUuid: string) => {
    const childAnns = hier.annIdsByParent.get(rootUuid) ?? [];
    const childImgs = hier.imgIdsByParent.get(rootUuid) ?? [];
    let box = null as ReturnType<typeof annotationBBox> | null;
    for (const id of childAnns) {
      const b = getObjectBox(id);
      if (b) box = unionBBox(box, b);
    }
    for (const id of childImgs) {
      const b = getObjectBox(id);
      if (b) box = unionBBox(box, b);
    }
    return box;
  };

  // ------------------------------------------------------------ z-order
  const allZs = useMemo(() => {
    const zs: number[] = [];
    for (const p of placements) zs.push(p.zOrder);
    for (const a of Object.values(meta.annotations)) zs.push(a.zOrder);
    return zs;
  }, [placements, meta.annotations]);

  const nextTopZ = () => (allZs.length ? Math.max(...allZs) : 0) + 1;
  const nextBottomZ = () => (allZs.length ? Math.min(...allZs) : 0) - 1;

  const reorder = (mode: "front" | "back" | "forward" | "backward") => {
    if (selected.size === 0) return;
    pushHistory(true);
    // Expand selection to all descendants for groups/frames.
    const expanded = expandSelectionToDescendants(selected);
    const annUpdates: Annotation[] = [];
    const placementUpdates: BoardItem[] = [];
    if (mode === "front" || mode === "back") {
      let z = mode === "front" ? nextTopZ() : nextBottomZ();
      const inc = mode === "front" ? 1 : -1;
      // Sort by current z so relative order is preserved.
      const sorted = Array.from(expanded).sort((a, b) => {
        const za = isImgId(a)
          ? placementMap.get(itemIdOf(a))?.zOrder ?? 0
          : meta.annotations[uuidOf(a)]?.zOrder ?? 0;
        const zb = isImgId(b)
          ? placementMap.get(itemIdOf(b))?.zOrder ?? 0
          : meta.annotations[uuidOf(b)]?.zOrder ?? 0;
        return mode === "front" ? za - zb : zb - za;
      });
      for (const id of sorted) {
        if (isImgId(id)) {
          const p = placementMap.get(itemIdOf(id));
          if (p) placementUpdates.push({ ...p, zOrder: z });
        } else {
          const a = meta.annotations[uuidOf(id)];
          if (a) annUpdates.push({ ...a, zOrder: z });
        }
        z += inc;
      }
    } else {
      const delta = mode === "forward" ? 1 : -1;
      for (const id of expanded) {
        if (isImgId(id)) {
          const p = placementMap.get(itemIdOf(id));
          if (p)
            placementUpdates.push({ ...p, zOrder: p.zOrder + delta });
        } else {
          const a = meta.annotations[uuidOf(id)];
          if (a) annUpdates.push({ ...a, zOrder: a.zOrder + delta });
        }
      }
    }
    if (placementUpdates.length) {
      const m = new Map(placementUpdates.map((p) => [p.itemId, p.zOrder]));
      const next = placements.map((p) =>
        m.has(p.itemId) ? { ...p, zOrder: m.get(p.itemId)! } : p,
      );
      onPlacementsChange(next);
      for (const p of placementUpdates) {
        void api.updateBoardItem({
          boardId: p.boardId,
          itemId: p.itemId,
          x: p.x,
          y: p.y,
          width: p.width,
          height: p.height,
          rotation: p.rotation,
          zOrder: p.zOrder,
        });
      }
    }
    if (annUpdates.length) upsertAnnotationsBulk(annUpdates);
  };

  // ------------------------------------------------------------ keyboard
  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      const t = (document.activeElement as HTMLElement | null)?.tagName;
      const inField = t === "INPUT" || t === "TEXTAREA";
      if (e.code === "Space") {
        if (inField) return;
        setSpaceHeld(true);
        e.preventDefault();
      } else if (e.key === "Delete" || e.key === "Backspace") {
        if (selected.size === 0 || inField) return;
        e.preventDefault();
        deleteSelection();
      } else if ((e.key === "a" || e.key === "A") && (e.ctrlKey || e.metaKey)) {
        if (inField) return;
        e.preventDefault();
        const all: ObjectId[] = [
          ...placements.map((p) => imgId(p.itemId)),
          ...Object.values(meta.annotations).map((a) => annId(a.id)),
        ];
        setSelected(new Set(all));
      } else if ((e.key === "d" || e.key === "D") && (e.ctrlKey || e.metaKey)) {
        if (inField) return;
        e.preventDefault();
        if (e.shiftKey) {
          // Cmd+Shift+D → deselect (kept for muscle memory)
          setSelected(new Set());
        } else if (selected.size > 0) {
          duplicateSelection();
        } else {
          setSelected(new Set());
        }
      } else if ((e.key === "z" || e.key === "Z") && (e.ctrlKey || e.metaKey)) {
        if (inField) return;
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.key === "y" || e.key === "Y") && (e.ctrlKey || e.metaKey)) {
        // Windows-style redo.
        if (inField) return;
        e.preventDefault();
        redo();
      } else if ((e.key === "c" || e.key === "C") && (e.ctrlKey || e.metaKey)) {
        // Cmd/Ctrl+C — copy the FIRST selected image to the system clipboard
        // as an actual image (so the user can paste it into other apps).
        if (inField || e.shiftKey || e.altKey) return;
        const imgIds = Array.from(selected).filter(isImgId);
        if (imgIds.length === 0) return;
        e.preventDefault();
        void copyImageToClipboard(itemIdOf(imgIds[0]));
      } else if (e.key === "Escape") {
        if (inField) return;
        if (editingId) setEditingId(null);
        else setSelected(new Set());
        if (tool !== "select") setTool("select");
      } else if (e.key === "]" && (e.ctrlKey || e.metaKey)) {
        if (inField) return;
        e.preventDefault();
        reorder(e.shiftKey ? "front" : "forward");
      } else if (e.key === "[" && (e.ctrlKey || e.metaKey)) {
        if (inField) return;
        e.preventDefault();
        reorder(e.shiftKey ? "back" : "backward");
      } else if (e.key === "0" && (e.ctrlKey || e.metaKey)) {
        if (inField) return;
        e.preventDefault();
        frameAll();
      } else if (
        (e.key === "g" || e.key === "G") &&
        (e.ctrlKey || e.metaKey)
      ) {
        if (inField) return;
        e.preventDefault();
        if (e.shiftKey) ungroupSelection();
        else groupSelection();
      } else if (
        (e.key === "l" || e.key === "L") &&
        (e.ctrlKey || e.metaKey)
      ) {
        if (inField) return;
        e.preventDefault();
        toggleLockSelection();
      } else if (
        (e.key === "h" || e.key === "H") &&
        e.shiftKey &&
        (e.ctrlKey || e.metaKey)
      ) {
        if (inField) return;
        e.preventDefault();
        toggleHiddenSelection();
      } else if (!inField && !e.ctrlKey && !e.metaKey && !e.altKey) {
        // Tool shortcuts — single key, only when not in a text input.
        const key = e.key.toLowerCase();
        const map: Record<string, Tool> = {
          v: "select",
          h: "hand",
          t: "text",
          n: "sticky",
          p: "pen",
          s: "stamp",
          r: "rect",
          o: "ellipse",
          a: "arrow",
          f: "frame",
        };
        if (map[key] && !editingId) {
          setTool(map[key]);
        } else if (
          (e.key === "ArrowLeft" ||
            e.key === "ArrowRight" ||
            e.key === "ArrowUp" ||
            e.key === "ArrowDown") &&
          selected.size > 0
        ) {
          e.preventDefault();
          const step = e.shiftKey ? 10 : 1;
          const dx =
            e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
          const dy =
            e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
          nudgeSelection(dx, dy);
        }
      }
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.code === "Space") setSpaceHeld(false);
    };
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    return () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, placements, meta, tool, editingId]);

  // ------------------------------------------------------------ wheel zoom
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const cursorViewportX = e.clientX - rect.left;
      const cursorViewportY = e.clientY - rect.top;
      const zoomDelta = -e.deltaY * 0.0015;
      const next = Math.min(
        ZOOM_MAX,
        Math.max(ZOOM_MIN, zoom * (1 + zoomDelta)),
      );
      const worldX = (cursorViewportX - pan.x) / zoom;
      const worldY = (cursorViewportY - pan.y) / zoom;
      const newPanX = cursorViewportX - worldX * next;
      const newPanY = cursorViewportY - worldY * next;
      setZoom(next);
      setPan({ x: newPanX, y: newPanY });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoom, pan]);

  // ------------------------------------------------------------ persistence
  const saveTimers = useRef<Map<number, number>>(new Map());
  const queueSave = (p: BoardItem) => {
    const key = p.itemId;
    const existing = saveTimers.current.get(key);
    if (existing) window.clearTimeout(existing);
    const t = window.setTimeout(() => {
      void api.updateBoardItem({
        boardId: p.boardId,
        itemId: p.itemId,
        x: p.x,
        y: p.y,
        width: p.width,
        height: p.height,
        rotation: p.rotation,
        zOrder: p.zOrder,
      });
      saveTimers.current.delete(key);
    }, SAVE_DEBOUNCE_MS);
    saveTimers.current.set(key, t);
  };

  // ------------------------------------------------------------ helpers
  const toCanvasSpace = (clientX: number, clientY: number) => {
    const rect = containerRef.current!.getBoundingClientRect();
    return {
      x: (clientX - rect.left - pan.x) / zoom,
      y: (clientY - rect.top - pan.y) / zoom,
    };
  };

  const placementsBBox = useMemo(() => {
    let box = null as ReturnType<typeof annotationBBox> | null;
    for (const p of placements) {
      box = unionBBox(box, {
        x: p.x,
        y: p.y,
        width: p.width,
        height: p.height,
      });
    }
    for (const a of Object.values(meta.annotations)) {
      if (a.hidden) continue;
      box = unionBBox(box, annotationBBox(a));
    }
    return box;
  }, [placements, meta.annotations]);

  const frameAll = () => {
    if (!placementsBBox) return;
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pad = 64;
    const sx = (rect.width - pad * 2) / Math.max(1, placementsBBox.width);
    const sy = (rect.height - pad * 2) / Math.max(1, placementsBBox.height);
    const z = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Math.min(sx, sy)));
    const cx = placementsBBox.x + placementsBBox.width / 2;
    const cy = placementsBBox.y + placementsBBox.height / 2;
    setZoom(z);
    setPan({
      x: rect.width / 2 - cx * z,
      y: rect.height / 2 - cy * z,
    });
  };

  // ------------------------------------------------------------ ops on selection
  const deleteSelection = () => {
    pushHistory(true);
    const expanded = expandSelectionToDescendants(selected);
    const imgIds: number[] = [];
    const annIds: string[] = [];
    for (const id of expanded) {
      if (isLocked(id)) continue;
      if (isImgId(id)) imgIds.push(itemIdOf(id));
      else annIds.push(uuidOf(id));
    }
    if (imgIds.length) onRemoveSelected(imgIds);
    if (annIds.length) removeAnnotations(annIds);
    setSelected(new Set());
  };

  const duplicateSelection = () => {
    pushHistory(true);
    const expanded = expandSelectionToDescendants(selected);
    const offset = 24 / zoom;
    const newAnns: Annotation[] = [];
    const newSelection = new Set<ObjectId>();
    // Map original group/frame uuid → new uuid so children's parentId remap.
    const idRemap = new Map<string, string>();
    for (const id of expanded) {
      if (isAnnId(id)) {
        const orig = meta.annotations[uuidOf(id)];
        if (!orig) continue;
        if (orig.kind === "group" || orig.kind === "frame") {
          idRemap.set(orig.id, newId());
        }
      }
    }
    for (const id of expanded) {
      if (isAnnId(id)) {
        const orig = meta.annotations[uuidOf(id)];
        if (!orig) continue;
        const newUuid =
          (orig.kind === "group" || orig.kind === "frame") &&
          idRemap.has(orig.id)
            ? idRemap.get(orig.id)!
            : newId();
        const remappedParent =
          orig.parentId && idRemap.has(orig.parentId)
            ? idRemap.get(orig.parentId)!
            : null;
        const cloned: Annotation = {
          ...orig,
          id: newUuid,
          x: orig.x + offset,
          y: orig.y + offset,
          parentId: remappedParent,
          zOrder: nextTopZ() + newAnns.length,
        };
        newAnns.push(cloned);
        newSelection.add(annId(newUuid));
      }
    }
    if (newAnns.length) upsertAnnotationsBulk(newAnns);

    // Image clones — call the backend to add a new placement at offset.
    const imgUpdates: Array<[number, Partial<ImageMeta>]> = [];
    void (async () => {
      const z0 = nextTopZ() + newAnns.length;
      for (const id of expanded) {
        if (!isImgId(id)) continue;
        const itemId = itemIdOf(id);
        const p = placementMap.get(itemId);
        if (!p) continue;
        // We can't truly duplicate an image placement (each item is once per
        // board in this schema), so skip image dup quietly.
        void p;
        void itemId;
        void imgUpdates;
        void z0;
      }
    })();
    setSelected(newSelection);
  };

  const groupSelection = () => {
    if (selected.size < 2) return;
    pushHistory(true);
    // Compute bbox of all selected (resolved to descendants).
    const expanded = expandSelectionToDescendants(selected);
    let box = null as ReturnType<typeof annotationBBox> | null;
    for (const id of expanded) {
      const b = getObjectBox(id);
      if (b) box = unionBBox(box, b);
    }
    if (!box) return;
    const newGroupId = newId();
    const groupAnn: GroupAnnotation = {
      id: newGroupId,
      kind: "group",
      x: box.x,
      y: box.y,
      width: box.width,
      height: box.height,
      rotation: 0,
      // Sit at the back so the tint fills empty space only — image tiles
      // and other annotations stay on top and remain individually clickable.
      zOrder: nextBottomZ(),
      parentId: null,
    };
    // Reparent every TOP-LEVEL selected object into the new group (don't
    // reparent transitive descendants — they keep their existing parents).
    const annUpdates: Annotation[] = [groupAnn];
    const imgUpdates: Array<[number, Partial<ImageMeta>]> = [];
    for (const id of selected) {
      if (isImgId(id)) {
        imgUpdates.push([itemIdOf(id), { parentId: newGroupId }]);
      } else {
        const a = meta.annotations[uuidOf(id)];
        if (a) annUpdates.push({ ...a, parentId: newGroupId });
      }
    }
    upsertAnnotationsBulk(annUpdates);
    if (imgUpdates.length) setImageMetaBulk(imgUpdates);
    setSelected(new Set([annId(newGroupId)]));
  };

  const ungroupSelection = () => {
    pushHistory(true);
    const annUpdates: Annotation[] = [];
    const imgUpdates: Array<[number, Partial<ImageMeta>]> = [];
    const removeAnnIds: string[] = [];
    const newSel = new Set<ObjectId>();
    for (const id of selected) {
      if (!isAnnId(id)) {
        newSel.add(id);
        continue;
      }
      const a = meta.annotations[uuidOf(id)];
      if (!a) continue;
      if (a.kind !== "group" && a.kind !== "frame") {
        newSel.add(id);
        continue;
      }
      // Reparent every direct child into the group's parent (or root).
      const newParent = a.parentId;
      const childAnns = hier.annIdsByParent.get(a.id) ?? [];
      const childImgs = hier.imgIdsByParent.get(a.id) ?? [];
      for (const c of childAnns) {
        const ca = meta.annotations[uuidOf(c)];
        if (ca) {
          annUpdates.push({ ...ca, parentId: newParent });
          newSel.add(c);
        }
      }
      for (const c of childImgs) {
        const itemId = itemIdOf(c);
        imgUpdates.push([itemId, { parentId: newParent }]);
        newSel.add(c);
      }
      removeAnnIds.push(a.id);
    }
    if (annUpdates.length) upsertAnnotationsBulk(annUpdates);
    if (imgUpdates.length) setImageMetaBulk(imgUpdates);
    if (removeAnnIds.length) removeAnnotations(removeAnnIds);
    setSelected(newSel);
  };

  const toggleLockSelection = () => {
    // Determine the new state — if any are unlocked, lock all; else unlock all.
    const anyUnlocked = Array.from(selected).some((id) => !isLocked(id));
    const lockState = anyUnlocked;
    const annUpdates: Annotation[] = [];
    const imgUpdates: Array<[number, Partial<ImageMeta>]> = [];
    for (const id of selected) {
      if (isImgId(id)) {
        imgUpdates.push([itemIdOf(id), { locked: lockState }]);
      } else {
        const a = meta.annotations[uuidOf(id)];
        if (a) annUpdates.push({ ...a, locked: lockState });
      }
    }
    if (annUpdates.length) upsertAnnotationsBulk(annUpdates);
    if (imgUpdates.length) setImageMetaBulk(imgUpdates);
  };

  const toggleHiddenSelection = () => {
    const anyVisible = Array.from(selected).some((id) => !isHidden(id));
    const hideState = anyVisible;
    const annUpdates: Annotation[] = [];
    const imgUpdates: Array<[number, Partial<ImageMeta>]> = [];
    for (const id of selected) {
      if (isImgId(id)) {
        imgUpdates.push([itemIdOf(id), { hidden: hideState }]);
      } else {
        const a = meta.annotations[uuidOf(id)];
        if (a) annUpdates.push({ ...a, hidden: hideState });
      }
    }
    if (annUpdates.length) upsertAnnotationsBulk(annUpdates);
    if (imgUpdates.length) setImageMetaBulk(imgUpdates);
  };

  // ------------------------------------------------------------ arrange
  const persistLayout = (
    placementUpdates: BoardItem[],
    annotationUpdates: Annotation[],
  ) => {
    if (placementUpdates.length) {
      const m = new Map(placementUpdates.map((p) => [p.itemId, p]));
      onPlacementsChange(placements.map((p) => m.get(p.itemId) ?? p));
      for (const p of placementUpdates) queueSave(p);
    }
    if (annotationUpdates.length) upsertAnnotationsBulk(annotationUpdates);
  };

  const runArrange = (
    op: (boxes: ReturnType<typeof buildBoxes>) => ReturnType<typeof buildBoxes>,
  ) => {
    const ids = Array.from(expandSelectionToDescendants(selected)).filter(
      (id) => !isLocked(id),
    );
    if (ids.length < 2) return;
    const boxes = buildBoxes(ids, placements, meta.annotations);
    const next = op(boxes);
    const { placementUpdates, annotationUpdates } = applyLayout(
      next,
      placements,
      meta.annotations,
    );
    persistLayout(placementUpdates, annotationUpdates);
  };

  const alignSelection = (mode: AlignMode) =>
    runArrange((boxes) => arrangeAlign(boxes, mode));
  const distributeSelection = (mode: DistributeMode) =>
    runArrange((boxes) => arrangeDistribute(boxes, mode));
  const tidySelection = () =>
    runArrange((boxes) => arrangeTidy(boxes));
  const gridSelection = () =>
    runArrange((boxes) => gridPack(boxes));

  const nudgeSelection = (dx: number, dy: number) => {
    const expanded = expandSelectionToDescendants(selected);
    const annUpdates: Annotation[] = [];
    const placementUpdates: BoardItem[] = [];
    for (const id of expanded) {
      if (isLocked(id)) continue;
      if (isImgId(id)) {
        const p = placementMap.get(itemIdOf(id));
        if (p)
          placementUpdates.push({ ...p, x: p.x + dx, y: p.y + dy });
      } else {
        const a = meta.annotations[uuidOf(id)];
        if (a && a.kind !== "group") {
          annUpdates.push({ ...a, x: a.x + dx, y: a.y + dy });
        }
      }
    }
    if (placementUpdates.length) {
      const m = new Map(placementUpdates.map((p) => [p.itemId, p]));
      const next = placements.map((p) => m.get(p.itemId) ?? p);
      onPlacementsChange(next);
      for (const p of placementUpdates) queueSave(p);
    }
    if (annUpdates.length) upsertAnnotationsBulk(annUpdates);
  };

  // ------------------------------------------------------------ background pointer
  const onBgPointerDown = (e: React.PointerEvent) => {
    if (e.target !== e.currentTarget) return;
    if (e.button === 2) {
      // Right-click on canvas — open the canvas context menu.
      e.preventDefault();
      setContextMenu({ x: e.clientX, y: e.clientY, targetId: null });
      return;
    }
    const isPan = tool === "hand" || spaceHeld || e.button === 1;
    if (isPan) {
      setPanning({
        startClient: { x: e.clientX, y: e.clientY },
        startPan: { ...pan },
      });
      return;
    }
    if (e.button !== 0) return;
    const startWorld = toCanvasSpace(e.clientX, e.clientY);
    if (tool === "select") {
      // Marquee
      setMarquee({ startCanvas: startWorld, current: startWorld });
      if (!e.shiftKey) setSelected(new Set());
      return;
    }
    if (tool === "text") {
      pushHistory(true);
      // Single-click create — empty text, immediately enter edit mode.
      const a: TextAnnotation = {
        id: newId(),
        kind: "text",
        x: startWorld.x,
        y: startWorld.y,
        width: 240,
        height: 40,
        rotation: 0,
        zOrder: nextTopZ(),
        parentId: null,
        text: "",
        fontSize: 18,
        color: DEFAULT_TEXT_COLOR_DARK,
        align: "left",
      };
      upsertAnnotation(a);
      setSelected(new Set([annId(a.id)]));
      setEditingId(annId(a.id));
      setTool("select");
      return;
    }
    if (tool === "sticky") {
      pushHistory(true);
      const colorIdx = Math.floor(
        Math.random() * DEFAULT_STICKY_COLORS.length,
      );
      const a: StickyAnnotation = {
        id: newId(),
        kind: "sticky",
        x: startWorld.x - 90,
        y: startWorld.y - 90,
        width: 180,
        height: 180,
        rotation: 0,
        zOrder: nextTopZ(),
        parentId: null,
        text: "",
        color: DEFAULT_STICKY_COLORS[colorIdx],
        fontSize: 18,
        shape: "square",
        // Subtle hand-placed tilt — keeps stickies feeling spontaneous.
        tilt: (Math.random() - 0.5) * 6,
        fontFamily: "sans",
        autoFit: true,
      };
      upsertAnnotation(a);
      setSelected(new Set([annId(a.id)]));
      setEditingId(annId(a.id));
      setTool("select");
      return;
    }
    if (tool === "stamp") {
      pushHistory(true);
      // Drop the last-used stamp emoji at the click point. Default to ⭐.
      const emoji = lastStampRef.current || "⭐";
      const size = 64;
      const a: StampAnnotation = {
        id: newId(),
        kind: "stamp",
        x: startWorld.x - size / 2,
        y: startWorld.y - size / 2,
        width: size,
        height: size,
        rotation: 0,
        zOrder: nextTopZ(),
        parentId: null,
        emoji,
      };
      upsertAnnotation(a);
      setSelected(new Set([annId(a.id)]));
      setTool("select");
      return;
    }
    if (tool === "pen") {
      // Pen drawing — capture points + per-point widths until pointerup.
      // Width comes from PointerEvent.pressure when available (stylus); for
      // mouse we synthesize it from velocity for a hand-drawn feel.
      const w0 = computeStrokeWidth(e, null);
      penBufferRef.current = [{ x: startWorld.x, y: startWorld.y }];
      penWidthsRef.current = [w0];
      penLastSampleRef.current = {
        x: startWorld.x,
        y: startWorld.y,
        t: e.timeStamp,
      };
      setPenDrawing(true);
      return;
    }
    if (
      tool === "rect" ||
      tool === "ellipse" ||
      tool === "arrow" ||
      tool === "frame"
    ) {
      setDrawing({
        kind: tool,
        startWorld,
        currentWorld: startWorld,
      });
      return;
    }
  };

  // Window-level handlers for pan / marquee / draw / pen.
  useEffect(() => {
    if (!panning && !marquee && !drawing && !penDrawing) return;
    const onMove = (e: PointerEvent) => {
      if (panning) {
        setPan({
          x: panning.startPan.x + (e.clientX - panning.startClient.x),
          y: panning.startPan.y + (e.clientY - panning.startClient.y),
        });
      } else if (marquee) {
        const c = toCanvasSpace(e.clientX, e.clientY);
        setMarquee({ ...marquee, current: c });
      } else if (drawing) {
        const c = toCanvasSpace(e.clientX, e.clientY);
        setDrawing({ ...drawing, currentWorld: c });
      } else if (penDrawing) {
        const c = toCanvasSpace(e.clientX, e.clientY);
        const buf = penBufferRef.current;
        const widths = penWidthsRef.current;
        const last = buf[buf.length - 1];
        const dx = c.x - last.x;
        const dy = c.y - last.y;
        // Sample at pixel-ish resolution so curves stay smooth. The threshold
        // adjusts with zoom — at high zoom we need finer sampling.
        const minDist = 2 / Math.max(0.5, zoom);
        if (dx * dx + dy * dy > minDist * minDist) {
          buf.push(c);
          widths.push(computeStrokeWidth(e, penLastSampleRef.current));
          penLastSampleRef.current = { x: c.x, y: c.y, t: e.timeStamp };
          setPenPreview({ points: [...buf], widths: [...widths] });
        }
      }
    };
    const onUp = (e: PointerEvent) => {
      if (penDrawing) {
        commitPenStroke();
        setPenDrawing(false);
        setPenPreview(null);
        // STAY in pen mode — drawing is multi-stroke, the user keeps drawing
        // until they hit Esc / V or pick another tool.
        return;
      }
      if (panning) {
        setPanning(null);
      } else if (marquee) {
        const a = marquee.startCanvas;
        const b = marquee.current;
        const x1 = Math.min(a.x, b.x);
        const y1 = Math.min(a.y, b.y);
        const x2 = Math.max(a.x, b.x);
        const y2 = Math.max(a.y, b.y);
        const hit = new Set<ObjectId>(e.shiftKey ? selected : []);
        const minDistSq = 4;
        const distSq =
          (b.x - a.x) * (b.x - a.x) + (b.y - a.y) * (b.y - a.y);
        if (distSq > minDistSq) {
          // Hit-test every object's BBox (top-level only — group children
          // are reachable via their parent).
          for (const p of placements) {
            const id = imgId(p.itemId);
            if (isHidden(id)) continue;
            const root = topAncestor(id);
            if (
              p.x < x2 &&
              p.x + p.width > x1 &&
              p.y < y2 &&
              p.y + p.height > y1
            ) {
              hit.add(root);
            }
          }
          for (const ann of Object.values(meta.annotations)) {
            const id = annId(ann.id);
            if (isHidden(id)) continue;
            const root = topAncestor(id);
            // Skip group/frame in marquee unless the user clicked them
            // explicitly — too easy to grab a giant group otherwise.
            if (ann.kind === "group") continue;
            const bb = annotationBBox(ann);
            if (
              bb.x < x2 &&
              bb.x + bb.width > x1 &&
              bb.y < y2 &&
              bb.y + bb.height > y1
            ) {
              hit.add(root);
            }
          }
        }
        setSelected(hit);
        setMarquee(null);
      } else if (drawing) {
        commitDrawing(drawing);
        setDrawing(null);
        setTool("select");
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panning, marquee, drawing, penDrawing, placements, meta]);

  /**
   * Per-sample width: prefer PointerEvent.pressure (stylus / pen tablets);
   * fall back to a velocity-based heuristic for mice (slower = thicker, like
   * an ink pen). Result is a multiplier in [0.4, 1.4] applied to penWidth at
   * render time so ribbonPath produces a nicely tapered stroke.
   */
  const computeStrokeWidth = (
    ev: PointerEvent | React.PointerEvent,
    last: { x: number; y: number; t: number } | null,
  ): number => {
    // Stylus / tablet: use pressure directly. Mice usually report 0.5 when
    // pressed and 0 otherwise — useless as a signal, so we ignore it.
    const pe = ev as PointerEvent;
    const isStylus = pe.pointerType === "pen";
    if (isStylus && pe.pressure > 0.05) {
      // Pressure 0..1 → multiplier 0.45..1.6 (light → heavy press).
      return 0.45 + Math.min(1, pe.pressure) * 1.15;
    }
    // Mouse: synthesize from instantaneous velocity. We sample the time
    // delta from the last point and bias slow strokes thicker.
    if (!last) return 1;
    const w = (containerRef.current?.getBoundingClientRect().width ?? 1) || 1;
    void w;
    const dx = pe.clientX - last.x * zoom - pan.x;
    const dy = pe.clientY - last.y * zoom - pan.y;
    const dt = Math.max(1, pe.timeStamp - last.t);
    const speed = Math.hypot(dx, dy) / dt; // px / ms
    // Map [0..2 px/ms] → [1.3..0.6] — slow strokes are thick, flicks taper.
    const t = Math.min(1, speed / 2);
    return 1.3 - t * 0.7;
  };

  const commitPenStroke = () => {
    const buf = penBufferRef.current;
    const widths = penWidthsRef.current;
    if (buf.length < 2) return;

    // Eraser: walk every existing draw annotation and delete the ones whose
    // path comes within `radius` of any eraser sample. Cheap O(N×M) — fine
    // for human-scale boards (a few hundred strokes).
    if (penStyle === "eraser") {
      const radius = penWidth + 6;
      const r2 = radius * radius;
      const toDelete: string[] = [];
      // Eraser stroke bbox — early-out for any annotation fully outside.
      const bx0 = Math.min(...buf.map((p) => p.x)) - radius;
      const by0 = Math.min(...buf.map((p) => p.y)) - radius;
      const bx1 = Math.max(...buf.map((p) => p.x)) + radius;
      const by1 = Math.max(...buf.map((p) => p.y)) + radius;
      for (const ann of Object.values(meta.annotations)) {
        if (ann.kind !== "draw") continue;
        const ax0 = ann.x;
        const ay0 = ann.y;
        const ax1 = ann.x + ann.width;
        const ay1 = ann.y + ann.height;
        if (ax1 < bx0 || ay1 < by0 || ax0 > bx1 || ay0 > by1) continue;
        // Point-distance test on actual stroke samples.
        let hit = false;
        outer: for (const ap of ann.points) {
          const px = ap.x * ann.width + ann.x;
          const py = ap.y * ann.height + ann.y;
          for (const ep of buf) {
            const dx = ep.x - px;
            const dy = ep.y - py;
            if (dx * dx + dy * dy < r2) {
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
      penBufferRef.current = [];
      penWidthsRef.current = [];
      penLastSampleRef.current = null;
      return;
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
      stroke: penColor,
      strokeWidth: penWidth,
      widths: widths.length === buf.length ? widths.slice() : undefined,
      style: penStyle,
    };
    upsertAnnotation(a);
    penBufferRef.current = [];
    penWidthsRef.current = [];
    penLastSampleRef.current = null;
  };

  const commitDrawing = (d: DrawState) => {
    pushHistory(true);
    const ax = Math.min(d.startWorld.x, d.currentWorld.x);
    const ay = Math.min(d.startWorld.y, d.currentWorld.y);
    const bx = Math.max(d.startWorld.x, d.currentWorld.x);
    const by = Math.max(d.startWorld.y, d.currentWorld.y);
    const w = bx - ax;
    const h = by - ay;
    const minPx = MIN_DRAW_SIZE / zoom;
    if (d.kind === "arrow") {
      // Arrow needs at least a small length.
      const dxw = d.currentWorld.x - d.startWorld.x;
      const dyw = d.currentWorld.y - d.startWorld.y;
      if (Math.abs(dxw) < minPx && Math.abs(dyw) < minPx) return;
      const a: ArrowAnnotation = {
        id: newId(),
        kind: "arrow",
        x: d.startWorld.x,
        y: d.startWorld.y,
        width: dxw,
        height: dyw,
        rotation: 0,
        zOrder: nextTopZ(),
        parentId: null,
        stroke: DEFAULT_ARROW_STROKE,
        strokeWidth: 2,
        endHead: "arrow",
      };
      upsertAnnotation(a);
      setSelected(new Set([annId(a.id)]));
      return;
    }
    if (w < minPx || h < minPx) return;
    if (d.kind === "rect" || d.kind === "ellipse") {
      const a: ShapeAnnotation = {
        id: newId(),
        kind: d.kind,
        x: ax,
        y: ay,
        width: w,
        height: h,
        rotation: 0,
        zOrder: nextTopZ(),
        parentId: null,
        fill: DEFAULT_SHAPE_FILL,
        stroke: DEFAULT_SHAPE_STROKE,
        strokeWidth: 2,
      };
      upsertAnnotation(a);
      setSelected(new Set([annId(a.id)]));
      return;
    }
    if (d.kind === "frame") {
      const newFrameId = newId();
      const a: FrameAnnotation = {
        id: newFrameId,
        kind: "frame",
        x: ax,
        y: ay,
        width: w,
        height: h,
        rotation: 0,
        zOrder: nextBottomZ(),
        parentId: null,
        name: "フレーム",
        fill: DEFAULT_FRAME_FILL,
        stroke: "rgba(255,255,255,0.18)",
      };
      // Auto-parent: any top-level object whose center lies inside the
      // frame becomes its child. Mirrors Figma's "draw a frame around
      // existing things" gesture.
      const annUpdates: Annotation[] = [a];
      const imgUpdates: Array<[number, Partial<ImageMeta>]> = [];
      const cx0 = ax;
      const cy0 = ay;
      const cx1 = bx;
      const cy1 = by;
      for (const p of placements) {
        const m = meta.imageMeta[p.itemId];
        if (m?.parentId) continue;
        const ccx = p.x + p.width / 2;
        const ccy = p.y + p.height / 2;
        if (ccx >= cx0 && ccx <= cx1 && ccy >= cy0 && ccy <= cy1) {
          imgUpdates.push([p.itemId, { parentId: newFrameId }]);
        }
      }
      for (const ann of Object.values(meta.annotations)) {
        if (ann.parentId) continue;
        const bb = annotationBBox(ann);
        const ccx = bb.x + bb.width / 2;
        const ccy = bb.y + bb.height / 2;
        if (ccx >= cx0 && ccx <= cx1 && ccy >= cy0 && ccy <= cy1) {
          annUpdates.push({ ...ann, parentId: newFrameId });
        }
      }
      upsertAnnotationsBulk(annUpdates);
      if (imgUpdates.length) setImageMetaBulk(imgUpdates);
      setSelected(new Set([annId(newFrameId)]));
      return;
    }
  };

  // ------------------------------------------------------------ object pointer down
  const onObjectPointerDown =
    (objId: ObjectId) => (e: React.PointerEvent) => {
      if (e.button === 2) {
        // Right-click on an object — select it (if not already) and open menu.
        e.preventDefault();
        e.stopPropagation();
        const target = topAncestor(objId);
        const nextSel = selected.has(target)
          ? selected
          : new Set<ObjectId>([target]);
        if (nextSel !== selected) setSelected(nextSel);
        setContextMenu({ x: e.clientX, y: e.clientY, targetId: target });
        return;
      }
      // Pen / stamp tools should start drawing even when the click lands on
      // an existing tile or annotation — otherwise you couldn't draw on top
      // of images, which is a common drawing gesture.
      if (tool === "pen" && e.button === 0) {
        e.stopPropagation();
        const w = toCanvasSpace(e.clientX, e.clientY);
        const w0 = computeStrokeWidth(e, null);
        penBufferRef.current = [{ x: w.x, y: w.y }];
        penWidthsRef.current = [w0];
        penLastSampleRef.current = { x: w.x, y: w.y, t: e.timeStamp };
        setPenDrawing(true);
        return;
      }
      if (tool === "stamp" && e.button === 0) {
        e.stopPropagation();
        const w = toCanvasSpace(e.clientX, e.clientY);
        const emoji = lastStampRef.current || "⭐";
        const size = 64;
        const a: StampAnnotation = {
          id: newId(),
          kind: "stamp",
          x: w.x - size / 2,
          y: w.y - size / 2,
          width: size,
          height: size,
          rotation: 0,
          zOrder: nextTopZ(),
          parentId: null,
          emoji,
        };
        upsertAnnotation(a);
        setSelected(new Set([annId(a.id)]));
        setTool("select");
        return;
      }
      if (e.button === 1 || spaceHeld || tool === "hand") {
        setPanning({
          startClient: { x: e.clientX, y: e.clientY },
          startPan: { ...pan },
        });
        e.stopPropagation();
        e.preventDefault();
        return;
      }
      if (e.button !== 0) return;
      e.stopPropagation();
      // Resolve to topmost ancestor — clicking a child of a group selects
      // the group, not the child.
      const target = topAncestor(objId);
      if (isLocked(target)) return;

      let nextSelected: Set<ObjectId>;
      if (e.shiftKey) {
        nextSelected = new Set(selected);
        if (nextSelected.has(target)) nextSelected.delete(target);
        else nextSelected.add(target);
      } else if (!selected.has(target)) {
        nextSelected = new Set([target]);
      } else {
        nextSelected = selected;
      }
      setSelected(nextSelected);

      // Build a snapshot of every selected object (and its descendants for
      // groups) so a drag moves them all together.
      const startObjects = new Map<
        ObjectId,
        { x: number; y: number; width: number; height: number }
      >();
      for (const id of expandSelectionToDescendants(nextSelected)) {
        const b = getObjectBox(id);
        if (b) startObjects.set(id, b);
      }
      // Snapshot pre-drag state so Cmd+Z reverts the entire move.
      pushHistory(true);
      setDragging({
        kind: "move",
        startClient: { x: e.clientX, y: e.clientY },
        startObjects,
        primaryId: target,
      });
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    };

  const onObjectResizeStart =
    (objId: ObjectId) => (e: React.PointerEvent, handle: Handle) => {
      e.stopPropagation();
      const target = topAncestor(objId);
      if (isLocked(target)) return;
      const startObjects = new Map<
        ObjectId,
        { x: number; y: number; width: number; height: number }
      >();
      const b = getObjectBox(target);
      if (!b) return;
      startObjects.set(target, b);
      setSelected(new Set([target]));
      pushHistory(true);
      setDragging({
        kind: "resize",
        handle,
        startClient: { x: e.clientX, y: e.clientY },
        startObjects,
        primaryId: target,
      });
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    };

  const onRotateStart =
    (objId: ObjectId) => (e: React.PointerEvent) => {
      e.stopPropagation();
      const target = topAncestor(objId);
      if (isLocked(target)) return;
      const b = getObjectBox(target);
      if (!b) return;
      let curRot = 0;
      if (isImgId(target)) {
        const p = placementMap.get(itemIdOf(target));
        curRot = p?.rotation ?? 0;
      } else {
        const a = meta.annotations[uuidOf(target)];
        curRot = a?.rotation ?? 0;
      }
      const cx = b.x + b.width / 2;
      const cy = b.y + b.height / 2;
      const cs = toCanvasSpace(e.clientX, e.clientY);
      const startAngle = Math.atan2(cs.y - cy, cs.x - cx) * (180 / Math.PI);
      const startObjects = new Map<
        ObjectId,
        { x: number; y: number; width: number; height: number; rotation?: number }
      >();
      startObjects.set(target, {
        x: b.x,
        y: b.y,
        width: b.width,
        height: b.height,
        rotation: curRot,
      });
      setSelected(new Set([target]));
      pushHistory(true);
      setDragging({
        kind: "rotate",
        startClient: { x: e.clientX, y: e.clientY },
        startObjects,
        primaryId: target,
        rotateCenter: { x: cx, y: cy },
        rotateStartAngle: startAngle,
        rotateInitial: curRot,
      });
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    };

  const onArrowEndpointDown =
    (objId: ObjectId) => (e: React.PointerEvent, end: "start" | "end") => {
      e.stopPropagation();
      const a = meta.annotations[uuidOf(objId)];
      if (!a || a.kind !== "arrow") return;
      const startObjects = new Map<
        ObjectId,
        { x: number; y: number; width: number; height: number }
      >();
      startObjects.set(objId, {
        x: a.x,
        y: a.y,
        width: a.width,
        height: a.height,
      });
      setSelected(new Set([objId]));
      setDragging({
        kind: "arrow-end",
        arrowEnd: end,
        startClient: { x: e.clientX, y: e.clientY },
        startObjects,
        primaryId: objId,
      });
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    };

  // ------------------------------------------------------------ drag move/resize
  useEffect(() => {
    if (!dragging) return;
    const otherEdges =
      dragging.kind === "move"
        ? (() => {
            const xs: number[] = [];
            const ys: number[] = [];
            for (const p of placements) {
              if (dragging.startObjects.has(imgId(p.itemId))) continue;
              xs.push(p.x, p.x + p.width / 2, p.x + p.width);
              ys.push(p.y, p.y + p.height / 2, p.y + p.height);
            }
            for (const a of Object.values(meta.annotations)) {
              if (dragging.startObjects.has(annId(a.id))) continue;
              if (a.kind === "group") continue;
              const b = annotationBBox(a);
              xs.push(b.x, b.x + b.width / 2, b.x + b.width);
              ys.push(b.y, b.y + b.height / 2, b.y + b.height);
            }
            return { xs, ys };
          })()
        : null;

    const onMove = (e: PointerEvent) => {
      const dx = (e.clientX - dragging.startClient.x) / zoom;
      const dy = (e.clientY - dragging.startClient.y) / zoom;

      if (dragging.kind === "move") {
        let adjDx = dx;
        let adjDy = dy;
        const guideXs: number[] = [];
        const guideYs: number[] = [];
        if (otherEdges && !e.altKey) {
          const start = dragging.startObjects.get(dragging.primaryId);
          if (start) {
            const movedX = start.x + dx;
            const movedY = start.y + dy;
            const w = start.width;
            const h = start.height;
            const threshold = SNAP_PX / zoom;
            let bestDX: { delta: number; line: number } | null = null;
            const tryX = (mine: number) => {
              for (const ox of otherEdges.xs) {
                const d = ox - mine;
                if (Math.abs(d) <= threshold) {
                  if (!bestDX || Math.abs(d) < Math.abs(bestDX.delta)) {
                    bestDX = { delta: d, line: ox };
                  }
                }
              }
            };
            tryX(movedX);
            tryX(movedX + w / 2);
            tryX(movedX + w);
            if (bestDX) {
              adjDx = dx + (bestDX as { delta: number; line: number }).delta;
              guideXs.push((bestDX as { delta: number; line: number }).line);
            }
            let bestDY: { delta: number; line: number } | null = null;
            const tryY = (mine: number) => {
              for (const oy of otherEdges.ys) {
                const d = oy - mine;
                if (Math.abs(d) <= threshold) {
                  if (!bestDY || Math.abs(d) < Math.abs(bestDY.delta)) {
                    bestDY = { delta: d, line: oy };
                  }
                }
              }
            };
            tryY(movedY);
            tryY(movedY + h / 2);
            tryY(movedY + h);
            if (bestDY) {
              adjDy = dy + (bestDY as { delta: number; line: number }).delta;
              guideYs.push((bestDY as { delta: number; line: number }).line);
            }
          }
        }
        setGuides(
          guideXs.length || guideYs.length
            ? { vertical: guideXs, horizontal: guideYs }
            : null,
        );
        // Apply adjDx, adjDy to every started object.
        const placementUpdates: BoardItem[] = [];
        const annUpdates: Annotation[] = [];
        for (const [id, start] of dragging.startObjects) {
          if (isLocked(id)) continue;
          if (isImgId(id)) {
            const p = placementMap.get(itemIdOf(id));
            if (p) {
              placementUpdates.push({
                ...p,
                x: start.x + adjDx,
                y: start.y + adjDy,
              });
            }
          } else {
            const a = meta.annotations[uuidOf(id)];
            if (a && a.kind !== "group") {
              annUpdates.push({
                ...a,
                x: start.x + adjDx,
                y: start.y + adjDy,
              });
            }
          }
        }
        if (placementUpdates.length) {
          const m = new Map(placementUpdates.map((p) => [p.itemId, p]));
          onPlacementsChange(placements.map((p) => m.get(p.itemId) ?? p));
        }
        if (annUpdates.length) upsertAnnotationsBulk(annUpdates);
      } else if (dragging.kind === "resize" && dragging.handle) {
        const start = dragging.startObjects.get(dragging.primaryId);
        if (!start) return;
        const aspect = start.width / Math.max(1, start.height);
        const aspectLock = !e.shiftKey;
        const h_ = dragging.handle;
        let nw = start.width;
        let nh = start.height;
        let nx = start.x;
        let ny = start.y;
        if (h_.includes("e")) nw = Math.max(MIN_TILE, start.width + dx);
        if (h_.includes("w")) {
          nw = Math.max(MIN_TILE, start.width - dx);
          nx = start.x + (start.width - nw);
        }
        if (h_.includes("s")) nh = Math.max(MIN_TILE, start.height + dy);
        if (h_.includes("n")) {
          nh = Math.max(MIN_TILE, start.height - dy);
          ny = start.y + (start.height - nh);
        }
        // Aspect-lock: defaults ON for images, OFF for shapes/text/frames.
        const lockDefault = isImgId(dragging.primaryId);
        const finalAspect = lockDefault ? aspectLock : !aspectLock;
        if (finalAspect && aspect > 0 && isFinite(aspect)) {
          const dwRel = Math.abs(nw - start.width) / Math.max(1, start.width);
          const dhRel = Math.abs(nh - start.height) / Math.max(1, start.height);
          if (dwRel >= dhRel) {
            const newH = nw / aspect;
            if (h_.includes("n")) ny = start.y + (start.height - newH);
            nh = newH;
          } else {
            const newW = nh * aspect;
            if (h_.includes("w")) nx = start.x + (start.width - newW);
            nw = newW;
          }
        }
        if (isImgId(dragging.primaryId)) {
          const p = placementMap.get(itemIdOf(dragging.primaryId));
          if (p) {
            onPlacementsChange(
              placements.map((q) =>
                q.itemId === p.itemId
                  ? { ...q, x: nx, y: ny, width: nw, height: nh }
                  : q,
              ),
            );
          }
        } else {
          const a = meta.annotations[uuidOf(dragging.primaryId)];
          if (a && a.kind !== "group") {
            upsertAnnotation({ ...a, x: nx, y: ny, width: nw, height: nh });
          }
        }
      } else if (dragging.kind === "rotate") {
        if (
          !dragging.rotateCenter ||
          dragging.rotateStartAngle === undefined ||
          dragging.rotateInitial === undefined
        )
          return;
        const cs = toCanvasSpace(e.clientX, e.clientY);
        const cur =
          Math.atan2(
            cs.y - dragging.rotateCenter.y,
            cs.x - dragging.rotateCenter.x,
          ) * (180 / Math.PI);
        let delta = cur - dragging.rotateStartAngle;
        let newRot = dragging.rotateInitial + delta;
        // Shift = snap to 15° increments.
        if (e.shiftKey) newRot = Math.round(newRot / 15) * 15;
        // Normalize to [-180, 180].
        if (newRot > 180) newRot -= 360;
        if (newRot < -180) newRot += 360;
        if (isImgId(dragging.primaryId)) {
          const p = placementMap.get(itemIdOf(dragging.primaryId));
          if (p) {
            onPlacementsChange(
              placements.map((q) =>
                q.itemId === p.itemId ? { ...q, rotation: newRot } : q,
              ),
            );
          }
        } else {
          const a = meta.annotations[uuidOf(dragging.primaryId)];
          if (a) upsertAnnotation({ ...a, rotation: newRot });
        }
      } else if (dragging.kind === "arrow-end") {
        const a = meta.annotations[uuidOf(dragging.primaryId)];
        const start = dragging.startObjects.get(dragging.primaryId);
        if (!a || a.kind !== "arrow" || !start) return;
        if (dragging.arrowEnd === "start") {
          // Move start, keep end fixed.
          const ex = start.x + start.width;
          const ey = start.y + start.height;
          const newX = start.x + dx;
          const newY = start.y + dy;
          upsertAnnotation({
            ...a,
            x: newX,
            y: newY,
            width: ex - newX,
            height: ey - newY,
          });
        } else {
          upsertAnnotation({
            ...a,
            width: start.width + dx,
            height: start.height + dy,
          });
        }
      }
    };
    const onUp = () => {
      // Persist image placements that moved.
      for (const id of dragging.startObjects.keys()) {
        if (!isImgId(id)) continue;
        const p = placementMap.get(itemIdOf(id));
        if (p) queueSave(p);
      }
      setDragging(null);
      setGuides(null);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dragging, zoom, placements, meta]);

  // ------------------------------------------------------------ file drop
  const onCanvasDragOver = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "copy";
  };

  const onCanvasDrop = async (e: React.DragEvent) => {
    if (!e.dataTransfer?.files?.length) return;
    e.preventDefault();
    e.stopPropagation();
    const paths: string[] = [];
    for (const f of Array.from(e.dataTransfer.files)) {
      const p = (f as unknown as { path?: string }).path;
      if (typeof p === "string" && p.length > 0) paths.push(p);
    }
    if (paths.length === 0) return;

    const dropWorld = toCanvasSpace(e.clientX, e.clientY);
    const label =
      paths.length === 1
        ? paths[0].split(/[\\/]/).pop() ?? "file"
        : `${paths.length} files`;
    let summaries: { itemId: number; deduped: boolean }[];
    try {
      summaries = await runImport(label, (sid) => api.importPaths(sid, paths));
    } catch (err) {
      console.error("import failed", err);
      return;
    }
    // Re-fetch the item rows so we have natural dimensions before placing.
    await useStore.getState().refreshItems();
    const all = useStore.getState().items;
    const itemById = new Map<number, Item>();
    for (const it of all) itemById.set(it.id, it);
    const MAX_DIM = 720;
    const FALLBACK = 480;
    const gap = 24;
    const sized = summaries.map((s) => {
      const it = itemById.get(s.itemId);
      const iw = it?.width ?? 0;
      const ih = it?.height ?? 0;
      let w = iw || FALLBACK;
      let h = ih || FALLBACK;
      const long = Math.max(w, h);
      if (long > MAX_DIM) {
        const k = MAX_DIM / long;
        w *= k;
        h *= k;
      }
      return { itemId: s.itemId, w, h };
    });
    const cols = Math.max(1, Math.ceil(Math.sqrt(sized.length)));
    const colWidths: number[] = new Array(cols).fill(0);
    const colHeights: number[] = new Array(cols).fill(0);
    sized.forEach((s, i) => {
      const c = i % cols;
      colWidths[c] = Math.max(colWidths[c], s.w);
    });
    const colXOffsets: number[] = [];
    let acc = 0;
    for (let c = 0; c < cols; c++) {
      colXOffsets[c] = acc;
      acc += colWidths[c] + gap;
    }
    const totalW = acc - gap;
    const z = Math.floor(Date.now() / 1000);
    for (let i = 0; i < sized.length; i++) {
      const s = sized[i];
      const c = i % cols;
      const x =
        dropWorld.x +
        colXOffsets[c] +
        (colWidths[c] - s.w) / 2 -
        totalW / 2;
      const y = dropWorld.y + colHeights[c];
      try {
        await api.addItemToBoard({
          boardId,
          itemId: s.itemId,
          x,
          y,
          width: s.w,
          height: s.h,
          zOrder: z + i,
        });
      } catch (err) {
        console.error("addItemToBoard failed", err);
      }
      colHeights[c] = y - dropWorld.y + s.h + gap;
    }
    await useStore.getState().refreshSidebar();
    await useStore.getState().refreshItems();
  };

  // ------------------------------------------------------------ layers panel handlers
  const onLayersToggleLock = (id: ObjectId) => {
    if (isImgId(id)) {
      const m = meta.imageMeta[itemIdOf(id)];
      setImageMeta(itemIdOf(id), { locked: !m?.locked });
    } else {
      const a = meta.annotations[uuidOf(id)];
      if (a) upsertAnnotation({ ...a, locked: !a.locked });
    }
  };
  const onLayersToggleHidden = (id: ObjectId) => {
    if (isImgId(id)) {
      const m = meta.imageMeta[itemIdOf(id)];
      setImageMeta(itemIdOf(id), { hidden: !m?.hidden });
    } else {
      const a = meta.annotations[uuidOf(id)];
      if (a) upsertAnnotation({ ...a, hidden: !a.hidden });
    }
  };
  const onLayersRename = (id: ObjectId, name: string) => {
    if (isImgId(id)) {
      setImageMeta(itemIdOf(id), { label: name });
    } else {
      const a = meta.annotations[uuidOf(id)];
      if (!a) return;
      if (a.kind === "frame") {
        upsertAnnotation({ ...a, name });
      } else if (a.kind === "group") {
        upsertAnnotation({ ...a, name });
      } else if (
        a.kind === "text" ||
        a.kind === "sticky" ||
        a.kind === "rect" ||
        a.kind === "ellipse" ||
        a.kind === "arrow"
      ) {
        upsertAnnotation({ ...a, text: name } as Annotation);
      }
    }
  };

  /**
   * One-shot precompute of per-tile derived values that the render path
   * needs. With 500+ placements, doing topAncestor / isHidden walks in
   * the inner map() loop is N×D work per render. Precomputing once and
   * reading from a Map drops that to a single O(N×D) pass per real
   * change to meta or placements.
   */
  const tileDerived = useMemo(() => {
    const top = new Map<number, ObjectId>();
    const hidden = new Set<number>();
    for (const p of placements) {
      const id = imgId(p.itemId);
      top.set(p.itemId, topAncestor(id));
      if (isHidden(id)) hidden.add(p.itemId);
    }
    return { top, hidden };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placements, meta]);

  /**
   * Selection rooted at top ancestors. Lets the inner map() decide
   * "is this tile's group / frame in the current selection" with a
   * single Set lookup instead of walking parentId chains again.
   */
  const selectedRootSet = useMemo(() => {
    const s = new Set<ObjectId>();
    for (const id of selected) s.add(id);
    return s;
  }, [selected]);

  /**
   * Per-tile handler factory with referential stability. Each itemId gets
   * its own thin closure that delegates to a ref-stored real handler;
   * the ref is updated every render so the closure always sees latest
   * state, but its identity is stable across renders. React.memo on
   * BoardTile then short-circuits when the rest of its props haven't
   * changed (the common case during pan / zoom / unrelated tile drag).
   */
  const realHandlersRef = useRef({
    pointerDown: onObjectPointerDown,
    resizeStart: onObjectResizeStart,
    rotateStart: onRotateStart,
  });
  realHandlersRef.current = {
    pointerDown: onObjectPointerDown,
    resizeStart: onObjectResizeStart,
    rotateStart: onRotateStart,
  };
  const tileHandlersRef = useRef<{
    pointerDownFor: (id: number) => (e: React.PointerEvent) => void;
    resizeStartFor: (
      id: number,
    ) => (e: React.PointerEvent, h: Handle) => void;
    rotateStartFor: (id: number) => (e: React.PointerEvent) => void;
  } | null>(null);
  if (!tileHandlersRef.current) {
    const pCache = new Map<number, (e: React.PointerEvent) => void>();
    const rCache = new Map<
      number,
      (e: React.PointerEvent, h: Handle) => void
    >();
    const rotCache = new Map<number, (e: React.PointerEvent) => void>();
    tileHandlersRef.current = {
      pointerDownFor: (id: number) => {
        let fn = pCache.get(id);
        if (!fn) {
          fn = (e) => realHandlersRef.current.pointerDown(imgId(id))(e);
          pCache.set(id, fn);
        }
        return fn;
      },
      resizeStartFor: (id: number) => {
        let fn = rCache.get(id);
        if (!fn) {
          fn = (e, h) =>
            realHandlersRef.current.resizeStart(imgId(id))(e, h);
          rCache.set(id, fn);
        }
        return fn;
      },
      rotateStartFor: (id: number) => {
        let fn = rotCache.get(id);
        if (!fn) {
          fn = (e) => realHandlersRef.current.rotateStart(imgId(id))(e);
          rotCache.set(id, fn);
        }
        return fn;
      },
    };
  }
  const tileHandlers = tileHandlersRef.current;

  // ------------------------------------------------------------ render
  const cursor = panning
    ? "grabbing"
    : tool === "hand" || spaceHeld
    ? "grab"
    : tool === "text"
    ? "text"
    : tool !== "select"
    ? "crosshair"
    : "default";

  // Build a sorted, visible list of annotations for rendering.
  const visibleAnnotations = useMemo(() => {
    const list = Object.values(meta.annotations)
      .filter((a) => !isHidden(annId(a.id)))
      .sort((a, b) => a.zOrder - b.zOrder);
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meta]);

  /**
   * Viewport culling — world-space rect of what's currently on-screen,
   * plus a generous overscan so panning doesn't pop tiles in/out at the
   * edges. We render only the placements / annotations whose bbox overlaps
   * this rect; the rest are skipped at JSX time. Drops draw count from
   * O(N total) to O(N visible) for thousands-of-tiles boards.
   */
  const visibleWorldRect = useMemo(() => {
    if (viewportSize.w === 0 || viewportSize.h === 0) return null;
    const overscanX = viewportSize.w * 0.4;
    const overscanY = viewportSize.h * 0.4;
    const x = (-pan.x - overscanX) / zoom;
    const y = (-pan.y - overscanY) / zoom;
    const w = (viewportSize.w + overscanX * 2) / zoom;
    const h = (viewportSize.h + overscanY * 2) / zoom;
    return { x, y, w, h };
  }, [pan, zoom, viewportSize]);

  const intersects = (
    bx: number,
    by: number,
    bw: number,
    bh: number,
  ): boolean => {
    if (!visibleWorldRect) return true;
    return (
      bx + bw >= visibleWorldRect.x &&
      by + bh >= visibleWorldRect.y &&
      bx <= visibleWorldRect.x + visibleWorldRect.w &&
      by <= visibleWorldRect.y + visibleWorldRect.h
    );
  };

  return (
    <div className="flex h-full w-full">
      <div
        ref={containerRef}
        onPointerDown={onBgPointerDown}
        onDragOver={onCanvasDragOver}
        onDrop={onCanvasDrop}
        onContextMenu={(e) => e.preventDefault()}
        data-board-id={boardId}
        style={{
          cursor,
          background: meta.bgColor || undefined,
        }}
        className="board-canvas relative h-full flex-1 overflow-hidden bg-[var(--bg-1)]"
      >
        {meta.showGrid && (
          <GridOverlay
            pan={pan}
            zoom={zoom}
            size={meta.gridSize ?? 32}
            isLight={isLightBg(meta.bgColor)}
          />
        )}
        <div
          className="absolute left-0 top-0 origin-top-left"
          style={{
            transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${
              committedZoom > 0 ? zoom / committedZoom : 1
            })`,
          }}
        >
          {/* Render annotations BELOW images by zOrder; we splice both lists.
              Easiest: render frames (which sit at the back) first, then mix
              the rest. We use absolute positioning + zIndex so DOM order is
              irrelevant for stacking. */}
          {visibleAnnotations.map((a) => {
            if (isHidden(annId(a.id))) return null;
            const sel = selected.has(annId(a.id));
            const editing = editingId === annId(a.id);
            // Group BBox is computed dynamically; non-group annotations use
            // their own world coords.
            let box;
            if (a.kind === "group") {
              const gb = computeGroupBBox(a.id);
              if (!gb) return null;
              box = gb;
            } else {
              box = annotationBBox(a);
            }
            // Off-screen — skip render. Selected & editing annotations
            // bypass culling so a hover-initiated edit doesn't pop out
            // when the cursor crosses the overscan boundary.
            if (
              !sel &&
              !editing &&
              !intersects(box.x, box.y, box.width, box.height)
            )
              return null;
            return (
              <BoardAnnotation
                key={a.id}
                annotation={
                  // For groups, render using computed bounds so the dashed
                  // outline tracks descendants live during drag.
                  a.kind === "group"
                    ? ({ ...a, x: box.x, y: box.y, width: box.width, height: box.height } as Annotation)
                    : a
                }
                x={box.x * committedZoom}
                y={box.y * committedZoom}
                width={box.width * committedZoom}
                height={box.height * committedZoom}
                zoom={committedZoom}
                selected={sel}
                editing={editing}
                onPointerDown={onObjectPointerDown(annId(a.id))}
                onResizeStart={onObjectResizeStart(annId(a.id))}
                onArrowEndpointDown={onArrowEndpointDown(annId(a.id))}
                onDoubleClick={() => {
                  if (
                    a.kind === "text" ||
                    a.kind === "sticky" ||
                    a.kind === "rect" ||
                    a.kind === "ellipse"
                  ) {
                    setEditingId(annId(a.id));
                  }
                }}
                onEditCommit={(text) => {
                  const cur = meta.annotations[a.id];
                  if (!cur) return;
                  if (
                    cur.kind === "text" ||
                    cur.kind === "sticky" ||
                    cur.kind === "rect" ||
                    cur.kind === "ellipse" ||
                    cur.kind === "arrow"
                  ) {
                    upsertAnnotation({ ...cur, text } as Annotation);
                  }
                  setEditingId(null);
                }}
                onEditCancel={() => setEditingId(null)}
                onReact={(emoji, delta) => {
                  const cur = meta.annotations[a.id];
                  if (!cur || cur.kind !== "sticky") return;
                  const r = { ...(cur.reactions ?? {}) };
                  const next = (r[emoji] ?? 0) + delta;
                  if (next <= 0) delete r[emoji];
                  else r[emoji] = next;
                  upsertAnnotation({ ...cur, reactions: r });
                }}
              />
            );
          })}

          {/* Image tiles — culled to the visible viewport rect plus
              overscan, so panning thousands of placements stays cheap.
              Tile geometry uses `committedZoom` (settled value) so an
              active wheel-zoom only updates the wrapper transform; the
              tile components stay referentially equal and React.memo
              skips reconciliation entirely. */}
          {placements.map((p) => {
            const it = itemMap.get(p.itemId);
            if (!it) return null;
            if (tileDerived.hidden.has(p.itemId)) return null;
            if (!intersects(p.x, p.y, p.width, p.height)) return null;
            const id = imgId(p.itemId);
            const root = tileDerived.top.get(p.itemId) ?? id;
            const sel = selectedRootSet.has(root) && root === id;
            return (
              <BoardTile
                key={p.itemId}
                item={it}
                x={p.x * committedZoom}
                y={p.y * committedZoom}
                width={p.width * committedZoom}
                height={p.height * committedZoom}
                rotation={p.rotation}
                zOrder={p.zOrder}
                selected={sel}
                crop={meta.imageMeta[p.itemId]?.crop ?? null}
                onPointerDown={tileHandlers.pointerDownFor(p.itemId)}
                onResizeStart={tileHandlers.resizeStartFor(p.itemId)}
                onRotateStart={tileHandlers.rotateStartFor(p.itemId)}
              />
            );
          })}

          {marquee && (
            <div
              className="pointer-events-none absolute border border-[var(--accent)] bg-[var(--accent)]/10"
              style={{
                left:
                  Math.min(marquee.startCanvas.x, marquee.current.x) *
                  committedZoom,
                top:
                  Math.min(marquee.startCanvas.y, marquee.current.y) *
                  committedZoom,
                width:
                  Math.abs(marquee.current.x - marquee.startCanvas.x) *
                  committedZoom,
                height:
                  Math.abs(marquee.current.y - marquee.startCanvas.y) *
                  committedZoom,
              }}
            />
          )}

          {drawing && (
            <DrawingPreview drawing={drawing} zoom={committedZoom} />
          )}

          {penPreview && penPreview.points.length > 1 && (
            <PenPreview
              points={penPreview.points}
              widths={penPreview.widths}
              zoom={committedZoom}
              stroke={penColor}
              width={penWidth}
              style={penStyle}
            />
          )}

          {guides &&
            guides.vertical.map((wx, i) => (
              <div
                key={`gv-${i}`}
                className="pointer-events-none absolute"
                style={{
                  left: wx * committedZoom - 0.5,
                  top: -10000,
                  bottom: -10000,
                  width: 1,
                  background: "var(--accent-2, #5cc8ff)",
                  boxShadow: "0 0 6px var(--accent-2, #5cc8ff)",
                }}
                aria-hidden
              />
            ))}
          {guides &&
            guides.horizontal.map((wy, i) => (
              <div
                key={`gh-${i}`}
                className="pointer-events-none absolute"
                style={{
                  top: wy * committedZoom - 0.5,
                  left: -10000,
                  right: -10000,
                  height: 1,
                  background: "var(--accent-2, #5cc8ff)",
                  boxShadow: "0 0 6px var(--accent-2, #5cc8ff)",
                }}
                aria-hidden
              />
            ))}
        </div>

        {tool === "pen" && (
          <BoardPenPicker
            color={penColor}
            width={penWidth}
            style={penStyle}
            onColorChange={setPenColor}
            onWidthChange={setPenWidth}
            onStyleChange={setPenStyle}
          />
        )}

        <BoardToolbar
          tool={tool}
          onToolChange={setTool}
          selectionCount={selected.size}
          selectionLocked={selectionLocked}
          selectionHidden={selectionHidden}
          onGroup={groupSelection}
          onUngroup={ungroupSelection}
          onDuplicate={duplicateSelection}
          onDelete={deleteSelection}
          onBringFront={() => reorder("front")}
          onSendBack={() => reorder("back")}
          onToggleLock={toggleLockSelection}
          onToggleHidden={toggleHiddenSelection}
          onTidy={tidySelection}
        />

        {placementsBBox && viewportSize.w > 0 && (
          <MiniMap
            bbox={placementsBBox}
            placements={placements}
            annotations={visibleAnnotations}
            selected={selected}
            pan={pan}
            zoom={zoom}
            viewport={viewportSize}
            onJump={(worldX, worldY) => {
              setPan({
                x: viewportSize.w / 2 - worldX * zoom,
                y: viewportSize.h / 2 - worldY * zoom,
              });
            }}
          />
        )}

        {/*
         * Top-right toolbar — grouped by purpose so the user reads it
         * left-to-right instead of squinting at 7 unlabeled icons. Groups
         * are separated by hairline dividers and ordered:
         *   History · View · Export ▾ · Window · Overflow ⋯
         * The Export and Overflow are dropdown buttons for low-frequency
         * actions; History and View stay as direct affordances.
         */}
        <div className="absolute right-3 top-3 inline-flex items-stretch gap-1.5">
          <ChromeGroup>
            <ChromeIconBtn
              onClick={undo}
              disabled={!canUndo}
              title="元に戻す (⌘Z)"
              icon={<Undo2 size={12} />}
            />
            <ChromeIconBtn
              onClick={redo}
              disabled={!canRedo}
              title="やり直す (⌘⇧Z)"
              icon={<Redo2 size={12} />}
            />
          </ChromeGroup>

          <ChromeGroup>
            <ChromeIconBtn
              onClick={frameAll}
              title="全表示 (⌘0)"
              icon={<Maximize2 size={12} />}
            />
            {!layersOpen && (
              <ChromeIconBtn
                onClick={() => setLayersOpen(true)}
                title="レイヤーパネル"
                icon={<PanelRightOpen size={12} />}
              />
            )}
          </ChromeGroup>

          <ChromeGroup>
            <ChromeMenuBtn
              icon={<Download size={12} />}
              label="エクスポート"
              menu={[
                {
                  kind: "item",
                  label: "PNG として書き出す",
                  icon: CMI.Copy,
                  onClick: exportPng,
                },
                {
                  kind: "item",
                  label: ".diver-board (ボード共有)",
                  icon: CMI.Copy,
                  onClick: exportBoard,
                },
                { kind: "separator" },
                {
                  kind: "item",
                  label: ".diver-board を開く…",
                  icon: CMI.Copy,
                  onClick: () => importInputRef.current?.click(),
                },
              ]}
            />
            <input
              ref={importInputRef}
              type="file"
              accept=".diver-board,application/json"
              className="hidden"
              onChange={onImportFilePicked}
            />
          </ChromeGroup>

          {readAotBoardId() == null && (
            <ChromeGroup>
              <ChromeIconBtn
                onClick={() => void openAlwaysOnTopBoard(boardId)}
                title="常時最前面の参照ウィンドウで開く"
                icon={<Pin size={12} />}
              />
            </ChromeGroup>
          )}

          <ChromeGroup>
            <ChromeMenuBtn
              icon={<MoreHorizontal size={12} />}
              menu={[
                {
                  kind: "item",
                  label: "パフォーマンス計測…",
                  icon: CMI.Copy,
                  onClick: () => setStressOpen(true),
                },
              ]}
            />
          </ChromeGroup>
        </div>
        {stressOpen && (
          <StressTestOverlay onClose={() => setStressOpen(false)} />
        )}

        {/*
         * Bottom-left HUD — zoom readout + a single short hint that
         * cycles based on what the user is doing. The previous version
         * crammed three keyboard hints into one strip; cycling makes
         * the chrome quieter and lets the board breathe.
         *
         * The clickable zoom badge resets to 100% — a delightful
         * one-tap "back to baseline" that artists hit often. ?-button
         * surfaces the full shortcut overlay for discoverability.
         */}
        <div className="absolute bottom-2 left-2 inline-flex items-center gap-1.5">
          <div className="inline-flex items-center gap-0.5 rounded-md border border-white/10 bg-black/55 p-1 backdrop-blur-md">
            <button
              onClick={() => {
                setZoom(1);
                setCommittedZoom(1);
              }}
              title="100% に戻す"
              className="inline-flex h-6 items-center rounded px-2 font-mono text-[10.5px] tabular-nums text-white/85 hover:bg-white/10 hover:text-white"
            >
              {Math.round(zoom * 100)}%
            </button>
            <span className="mx-0.5 h-4 w-px bg-white/10" />
            <button
              onClick={frameAll}
              title="全表示 (⌘0)"
              className="inline-flex h-6 items-center rounded px-1.5 text-white/85 hover:bg-white/10 hover:text-white"
            >
              <Maximize2 size={12} />
            </button>
          </div>
          <button
            onClick={() => useStore.getState().openShortcuts()}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-white/10 bg-black/55 px-2 text-[10px] text-white/55 backdrop-blur-md hover:text-white/85"
            title="ショートカット一覧 (?)"
          >
            <kbd className="rounded border border-white/15 bg-white/5 px-1 font-mono text-[9px]">
              ?
            </kbd>
            ショートカット
          </button>
        </div>

        {/* Background color picker — bottom-left, beside the HUD. */}
        <div className="absolute bottom-2 left-3 ml-[230px]">
          <button
            onClick={() => setBgPickerOpen((v) => !v)}
            title="背景色"
            className="inline-flex h-7 items-center gap-1.5 rounded-md border border-white/10 bg-black/55 px-2 text-[11px] text-white/80 backdrop-blur hover:bg-black/70"
          >
            <Palette size={12} />
            <span
              className="inline-block h-3 w-3 rounded-sm border border-white/20"
              style={{ background: meta.bgColor || "var(--bg-1)" }}
            />
          </button>
          {bgPickerOpen && (
            <BgColorPalette
              current={meta.bgColor ?? null}
              onPick={(c) => {
                replaceMetaBg(c);
                setBgPickerOpen(false);
              }}
              onClose={() => setBgPickerOpen(false)}
            />
          )}
        </div>

        {contextMenu && (
          <BoardContextMenu
            x={contextMenu.x}
            y={contextMenu.y}
            items={buildContextMenu({
              targetId: contextMenu.targetId,
              selectionCount: selected.size,
              canvasState: {
                showGrid: !!meta.showGrid,
                gridSize: meta.gridSize ?? 32,
                snapToGrid: !!meta.snapToGrid,
                bgColor: meta.bgColor ?? null,
              },
              actions: {
                duplicate: duplicateSelection,
                delete: deleteSelection,
                bringFront: () => reorder("front"),
                sendBack: () => reorder("back"),
                bringForward: () => reorder("forward"),
                sendBackward: () => reorder("backward"),
                group: groupSelection,
                ungroup: ungroupSelection,
                toggleLock: toggleLockSelection,
                toggleHidden: toggleHiddenSelection,
                tidy: tidySelection,
                gridPack: gridSelection,
                align: alignSelection,
                distribute: distributeSelection,
                selectAll: () => {
                  const all: ObjectId[] = [
                    ...placements.map((p) => imgId(p.itemId)),
                    ...Object.values(meta.annotations).map((a) => annId(a.id)),
                  ];
                  setSelected(new Set(all));
                },
                frameAll,
                toggleGrid: () => setShowGrid(!meta.showGrid),
                setGridSize,
                setSnapToGrid,
                setBgColor,
                clearAnnotations: () => {
                  void (async () => {
                    const { askConfirm } = await import("../../common/Dialog");
                    if (
                      !(await askConfirm({
                        title: "ボードの注釈をすべて削除しますか？",
                        message: "画像配置は残ります。",
                        danger: true,
                        confirmLabel: "削除",
                      }))
                    )
                      return;
                    removeAnnotations(Object.keys(meta.annotations));
                  })();
                },
                tidyAll: () => {
                  // Apply tidy to every visible image placement.
                  const ids = placements.map((p) => imgId(p.itemId));
                  const boxes = buildBoxes(ids, placements, meta.annotations);
                  const next = arrangeTidy(boxes);
                  const r = applyLayout(next, placements, meta.annotations);
                  persistLayout(r.placementUpdates, r.annotationUpdates);
                },
                insertTemplate: (kind) => {
                  // Anchor at the click point, with a small offset so the
                  // top-left of the template lands near the cursor.
                  const at = contextMenu
                    ? toCanvasSpace(contextMenu.x, contextMenu.y)
                    : { x: -pan.x / zoom, y: -pan.y / zoom };
                  const anns = buildTemplate(kind, {
                    origin: at,
                    zBase: nextTopZ(),
                  });
                  upsertAnnotationsBulk(anns);
                  setSelected(new Set(anns.map((a) => annId(a.id))));
                },
                copyImage: () => {
                  const imgIds = Array.from(selected).filter(isImgId);
                  if (imgIds.length === 0) return;
                  void copyImageToClipboard(itemIdOf(imgIds[0]));
                },
                linkDuplicate: () => {
                  // Duplicate any selected image placements as imageRef
                  // annotations pointing at the same library item. Lets
                  // the user keep the same reference visible across mood
                  // / outfit / anatomy boards (or stamp it twice on one
                  // board) without changing board_items's PK.
                  const imgIds = Array.from(selected).filter(isImgId);
                  if (imgIds.length === 0) return;
                  pushHistory(true);
                  const offset = 32 / Math.max(0.1, zoom);
                  const newAnns: Annotation[] = [];
                  for (const id of imgIds) {
                    const itemId = itemIdOf(id);
                    const p = placementMap.get(itemId);
                    if (!p) continue;
                    newAnns.push({
                      id: newId(),
                      kind: "imageRef",
                      itemId,
                      x: p.x + offset,
                      y: p.y + offset,
                      width: p.width,
                      height: p.height,
                      rotation: p.rotation || 0,
                      zOrder: nextTopZ() + newAnns.length,
                      parentId: null,
                      crop: meta.imageMeta[itemId]?.crop,
                    } as Annotation);
                  }
                  if (newAnns.length > 0) {
                    upsertAnnotationsBulk(newAnns);
                    setSelected(new Set(newAnns.map((a) => annId(a.id))));
                  }
                },
                cropImage: (mode) => {
                  const imgIds = Array.from(selected).filter(isImgId);
                  if (imgIds.length === 0) return;
                  pushHistory(true);
                  // Each preset frames the image's center at a target ratio.
                  // Computing in normalized 0..1 means the same crop applies
                  // identically across all selected images regardless of size.
                  const presets: Record<
                    "square" | "portrait" | "landscape",
                    { w: number; h: number }
                  > = {
                    square: { w: 1, h: 1 },
                    portrait: { w: 4, h: 5 },
                    landscape: { w: 16, h: 9 },
                  };
                  for (const id of imgIds) {
                    const itemId = itemIdOf(id);
                    const it = itemMap.get(itemId);
                    if (!it) continue;
                    if (mode === "reset") {
                      setImageMeta(itemId, { crop: undefined });
                      continue;
                    }
                    const target = presets[mode];
                    const iw = it.width ?? 1;
                    const ih = it.height ?? 1;
                    const targetRatio = target.w / target.h;
                    const imgRatio = iw / ih;
                    let cw = 1;
                    let ch = 1;
                    if (imgRatio > targetRatio) {
                      // Image is wider than target — clip the sides.
                      cw = targetRatio / imgRatio;
                    } else {
                      // Image is taller — clip top & bottom.
                      ch = imgRatio / targetRatio;
                    }
                    setImageMeta(itemId, {
                      crop: {
                        x: (1 - cw) / 2,
                        y: (1 - ch) / 2,
                        w: cw,
                        h: ch,
                      },
                    });
                  }
                },
              },
              selectionLocked,
              selectionHidden,
            })}
            onClose={() => setContextMenu(null)}
          />
        )}
      </div>

      {layersOpen && (
        <div className="flex h-full w-60 flex-col border-l border-[var(--border)] bg-[var(--panel-solid)]">
          {(() => {
            // Show inspector only when a single annotation is selected.
            if (selected.size !== 1) return null;
            const id = Array.from(selected)[0];
            if (!isAnnId(id)) return null;
            const a = meta.annotations[uuidOf(id)];
            if (!a) return null;
            return (
              <BoardInspector
                annotation={a}
                onChange={(next) => upsertAnnotation(next)}
              />
            );
          })()}
          <div className="flex-1 min-h-0">
            <BoardLayersPanel
              meta={meta}
              placements={placements}
              itemMap={itemMap}
              selected={selected}
              onSelect={(s, focus) => {
                setSelected(s);
                void focus;
              }}
              onToggleLock={onLayersToggleLock}
              onToggleHidden={onLayersToggleHidden}
              onRename={onLayersRename}
              onClose={() => setLayersOpen(false)}
            />
          </div>
        </div>
      )}
    </div>
  );
}

function DrawingPreview({
  drawing,
  zoom,
}: {
  drawing: DrawState;
  zoom: number;
}) {
  const ax = Math.min(drawing.startWorld.x, drawing.currentWorld.x);
  const ay = Math.min(drawing.startWorld.y, drawing.currentWorld.y);
  const w = Math.abs(drawing.currentWorld.x - drawing.startWorld.x);
  const h = Math.abs(drawing.currentWorld.y - drawing.startWorld.y);
  if (drawing.kind === "arrow") {
    const x1 = drawing.startWorld.x * zoom;
    const y1 = drawing.startWorld.y * zoom;
    const x2 = drawing.currentWorld.x * zoom;
    const y2 = drawing.currentWorld.y * zoom;
    const minX = Math.min(x1, x2) - 8;
    const minY = Math.min(y1, y2) - 8;
    return (
      <svg
        className="pointer-events-none absolute"
        style={{
          left: minX,
          top: minY,
          width: Math.abs(x2 - x1) + 16,
          height: Math.abs(y2 - y1) + 16,
          overflow: "visible",
        }}
      >
        <line
          x1={x1 - minX}
          y1={y1 - minY}
          x2={x2 - minX}
          y2={y2 - minY}
          stroke="var(--accent-2, #5cc8ff)"
          strokeWidth={2}
          strokeDasharray="4 3"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  return (
    <div
      className="pointer-events-none absolute border border-dashed border-[var(--accent-2,#5cc8ff)] bg-[var(--accent-2,#5cc8ff)]/10"
      style={{
        left: ax * zoom,
        top: ay * zoom,
        width: w * zoom,
        height: h * zoom,
        borderRadius: drawing.kind === "ellipse" ? "50%" : 4,
      }}
    />
  );
}

function MiniMap({
  bbox,
  placements,
  annotations,
  selected,
  pan,
  zoom,
  viewport,
  onJump,
}: {
  bbox: { x: number; y: number; width: number; height: number };
  placements: BoardItem[];
  annotations: Annotation[];
  selected: Set<ObjectId>;
  pan: { x: number; y: number };
  zoom: number;
  viewport: { w: number; h: number };
  onJump: (worldX: number, worldY: number) => void;
}) {
  const W = 168;
  const H = 108;
  const PAD = 0.08;
  const wbox = {
    x: bbox.x - bbox.width * PAD,
    y: bbox.y - bbox.height * PAD,
    w: bbox.width * (1 + PAD * 2),
    h: bbox.height * (1 + PAD * 2),
  };
  const sx = W / Math.max(1, wbox.w);
  const sy = H / Math.max(1, wbox.h);
  const s = Math.min(sx, sy);
  const ox = (W - wbox.w * s) / 2;
  const oy = (H - wbox.h * s) / 2;
  const toMap = (wx: number, wy: number) => ({
    x: ox + (wx - wbox.x) * s,
    y: oy + (wy - wbox.y) * s,
  });
  const vx = -pan.x / zoom;
  const vy = -pan.y / zoom;
  const vw = viewport.w / zoom;
  const vh = viewport.h / zoom;
  const vTL = toMap(vx, vy);
  const vBR = toMap(vx + vw, vy + vh);
  const onClick = (e: React.MouseEvent) => {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const wx = (mx - ox) / s + wbox.x;
    const wy = (my - oy) / s + wbox.y;
    onJump(wx, wy);
  };
  return (
    <div
      onClick={onClick}
      className="absolute bottom-2 right-2 cursor-pointer overflow-hidden rounded-md border border-white/10 bg-black/55 shadow-2xl backdrop-blur"
      style={{ width: W, height: H }}
      title="ミニマップ — クリックで移動"
    >
      <svg width={W} height={H} className="block">
        {placements.map((p) => {
          const tl = toMap(p.x, p.y);
          return (
            <rect
              key={`p-${p.itemId}`}
              x={tl.x}
              y={tl.y}
              width={Math.max(1, p.width * s)}
              height={Math.max(1, p.height * s)}
              fill={
                selected.has(imgId(p.itemId))
                  ? "var(--accent)"
                  : "rgba(255,255,255,0.45)"
              }
              opacity={selected.has(imgId(p.itemId)) ? 0.95 : 0.7}
            />
          );
        })}
        {annotations
          .filter((a) => a.kind !== "group")
          .map((a) => {
            const b = annotationBBox(a);
            const tl = toMap(b.x, b.y);
            return (
              <rect
                key={`a-${a.id}`}
                x={tl.x}
                y={tl.y}
                width={Math.max(1, b.width * s)}
                height={Math.max(1, b.height * s)}
                fill={
                  selected.has(annId(a.id))
                    ? "var(--accent)"
                    : "rgba(92,200,255,0.45)"
                }
                opacity={0.7}
              />
            );
          })}
        <rect
          x={Math.max(0, vTL.x)}
          y={Math.max(0, vTL.y)}
          width={Math.max(1, Math.min(W, vBR.x) - Math.max(0, vTL.x))}
          height={Math.max(1, Math.min(H, vBR.y) - Math.max(0, vTL.y))}
          fill="none"
          stroke="var(--accent)"
          strokeWidth={1.5}
          opacity={0.95}
        />
      </svg>
    </div>
  );
}

/**
 * Visual shell around a small group of related toolbar buttons. The
 * frosted background + subtle border treats each group as a single
 * unit, separated from its neighbour by a 6px gap. Reads cleanly even
 * with several groups in a row because each "pill" has its own
 * boundary instead of one long undifferentiated strip.
 */
function ChromeGroup({ children }: { children: React.ReactNode }) {
  return (
    <div className="inline-flex items-center gap-0.5 rounded-md border border-white/10 bg-black/55 p-1 backdrop-blur-md">
      {children}
    </div>
  );
}

function ChromeIconBtn({
  onClick,
  disabled,
  title,
  icon,
}: {
  onClick: () => void;
  disabled?: boolean;
  title: string;
  icon: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={cn(
        "inline-flex h-6 w-6 items-center justify-center rounded transition",
        disabled
          ? "cursor-not-allowed text-white/25"
          : "text-white/85 hover:bg-white/10 hover:text-white",
      )}
    >
      {icon}
    </button>
  );
}

/**
 * Toolbar button that opens a context-menu-styled dropdown anchored to
 * itself. Uses BoardContextMenu under the hood for visual consistency
 * with the right-click menu — same item rows, separators, hovers — so
 * users learn one menu language and reuse it everywhere.
 */
function ChromeMenuBtn({
  icon,
  label,
  menu,
}: {
  icon: React.ReactNode;
  label?: string;
  menu: ContextMenuItem[];
}) {
  const ref = useRef<HTMLButtonElement | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const open = !!pos;
  const toggle = () => {
    if (pos) {
      setPos(null);
      return;
    }
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    setPos({ x: r.right - 8, y: r.bottom + 6 });
  };
  return (
    <>
      <button
        ref={ref}
        onClick={toggle}
        className={cn(
          "inline-flex h-6 items-center gap-1 rounded px-1.5 text-[10.5px] transition",
          open
            ? "bg-white/15 text-white"
            : "text-white/85 hover:bg-white/10 hover:text-white",
        )}
      >
        {icon}
        {label}
      </button>
      {pos && (
        <BoardContextMenu
          x={pos.x}
          y={pos.y}
          items={menu}
          onClose={() => setPos(null)}
        />
      )}
    </>
  );
}

function PenPreview({
  points,
  widths,
  zoom,
  stroke,
  width,
  style,
}: {
  points: { x: number; y: number }[];
  widths: number[];
  zoom: number;
  stroke: string;
  width: number;
  style: PenStyle;
}) {
  if (points.length < 2) return null;
  const screenPts = points.map((p) => ({ x: p.x * zoom, y: p.y * zoom }));
  const baseSw = width * zoom;
  // Eraser: show a translucent red dashed trail so the user sees what's
  // about to be wiped. We don't ribbon — the path is just a guide.
  if (style === "eraser") {
    return (
      <svg
        className="pointer-events-none absolute left-0 top-0"
        style={{ overflow: "visible", width: 1, height: 1 }}
      >
        <path
          d={smoothPath(screenPts)}
          fill="none"
          stroke="rgba(255,83,113,0.85)"
          strokeWidth={(width + 6) * zoom}
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray={`${4 * zoom} ${3 * zoom}`}
          opacity={0.5}
        />
      </svg>
    );
  }
  const useRibbon = style === "ink" || style === "marker";
  const opacity =
    style === "highlighter"
      ? 0.32
      : style === "marker"
      ? 0.9
      : style === "pencil"
      ? 0.75
      : 1;
  return (
    <svg
      className="pointer-events-none absolute left-0 top-0"
      style={{ overflow: "visible", width: 1, height: 1 }}
    >
      {useRibbon && widths.length === points.length ? (
        <path
          d={ribbonPath(
            screenPts,
            widths.map((w) => w * baseSw),
          )}
          fill={stroke}
          opacity={opacity}
        />
      ) : (
        <path
          d={smoothPath(screenPts)}
          fill="none"
          stroke={stroke}
          strokeWidth={
            style === "highlighter" ? baseSw * 2.4 : baseSw
          }
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity={opacity}
        />
      )}
    </svg>
  );
}

/**
 * Pan/zoom-aware grid layer. Two CSS gradients give us minor + major lines
 * that always land on integer world coordinates regardless of pan/zoom.
 * Uses backgroundPosition to scroll with the pan.
 */
function GridOverlay({
  pan,
  zoom,
  size,
  isLight,
}: {
  pan: { x: number; y: number };
  zoom: number;
  size: number;
  isLight: boolean;
}) {
  const cell = size * zoom;
  // Major lines every 5 cells.
  const major = cell * 5;
  const minor = isLight ? "rgba(0,0,0,0.06)" : "rgba(255,255,255,0.05)";
  const majorC = isLight ? "rgba(0,0,0,0.12)" : "rgba(255,255,255,0.10)";
  return (
    <div
      className="pointer-events-none absolute inset-0"
      style={{
        backgroundImage: `
          linear-gradient(to right, ${minor} 1px, transparent 1px),
          linear-gradient(to bottom, ${minor} 1px, transparent 1px),
          linear-gradient(to right, ${majorC} 1px, transparent 1px),
          linear-gradient(to bottom, ${majorC} 1px, transparent 1px)
        `,
        backgroundSize: `
          ${cell}px ${cell}px,
          ${cell}px ${cell}px,
          ${major}px ${major}px,
          ${major}px ${major}px
        `,
        backgroundPosition: `
          ${pan.x}px ${pan.y}px,
          ${pan.x}px ${pan.y}px,
          ${pan.x}px ${pan.y}px,
          ${pan.x}px ${pan.y}px
        `,
      }}
      aria-hidden
    />
  );
}

/** Heuristic — light bgs need dark grid lines, dark bgs need light ones. */
function isLightBg(bg: string | null | undefined): boolean {
  if (!bg) return false;
  // Very rough — only handles hex.
  const m = bg.match(/^#?([0-9a-f]{6})$/i);
  if (!m) return false;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 0xff;
  const g = (n >> 8) & 0xff;
  const b = n & 0xff;
  // Perceived luminance
  return r * 0.299 + g * 0.587 + b * 0.114 > 160;
}

const BG_PRESETS: Array<{ label: string; value: string | null }> = [
  { label: "デフォルト", value: null },
  { label: "純黒", value: "#000000" },
  { label: "深紺", value: "#0a0a14" },
  { label: "炭", value: "#18181b" },
  { label: "ライト", value: "#f5f5f7" },
  { label: "クリーム", value: "#1a1612" },
  { label: "藍", value: "#0b1a2e" },
  { label: "紫", value: "#1a0b2e" },
];

function BgColorPalette({
  current,
  onPick,
  onClose,
}: {
  current: string | null;
  onPick: (c: string | null) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (!ref.current) return;
      if (!ref.current.contains(e.target as Node)) onClose();
    };
    const t = window.setTimeout(
      () => window.addEventListener("mousedown", onDoc),
      0,
    );
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("mousedown", onDoc);
    };
  }, [onClose]);
  return (
    <div
      ref={ref}
      className="absolute bottom-full left-0 mb-1 grid w-[220px] grid-cols-4 gap-1.5 rounded-lg border border-white/10 bg-black/85 p-2 shadow-2xl backdrop-blur"
    >
      {BG_PRESETS.map((p) => {
        const active = (current ?? null) === p.value;
        const bg = p.value ?? "var(--bg-1)";
        return (
          <button
            key={p.label}
            onClick={() => onPick(p.value)}
            title={p.label}
            className={`flex h-9 items-end justify-start rounded border p-1 text-[8.5px] text-white/85 transition ${
              active
                ? "border-[var(--accent)] ring-1 ring-[var(--accent)]"
                : "border-white/15 hover:border-white/35"
            }`}
            style={{ background: bg }}
          >
            {p.label}
          </button>
        );
      })}
      <label className="col-span-4 mt-1 flex items-center gap-2 rounded border border-white/10 bg-white/5 px-2 py-1 text-[10px] text-white/70">
        <span>カスタム</span>
        <input
          type="color"
          value={current ?? "#0c0c10"}
          onChange={(e) => onPick(e.target.value)}
          className="h-5 w-7 cursor-pointer rounded border-0 bg-transparent p-0"
        />
      </label>
    </div>
  );
}

interface ContextMenuActions {
  duplicate: () => void;
  delete: () => void;
  bringFront: () => void;
  sendBack: () => void;
  bringForward: () => void;
  sendBackward: () => void;
  group: () => void;
  ungroup: () => void;
  toggleLock: () => void;
  toggleHidden: () => void;
  tidy: () => void;
  gridPack: () => void;
  align: (mode: AlignMode) => void;
  distribute: (mode: DistributeMode) => void;
  selectAll: () => void;
  frameAll: () => void;
  toggleGrid: () => void;
  setGridSize: (n: number) => void;
  setSnapToGrid: (v: boolean) => void;
  setBgColor: (c: string | null) => void;
  clearAnnotations: () => void;
  tidyAll: () => void;
  insertTemplate: (kind: TemplateKind) => void;
  copyImage: () => void;
  cropImage: (mode: "square" | "portrait" | "landscape" | "reset") => void;
  linkDuplicate: () => void;
}

interface CanvasState {
  showGrid: boolean;
  gridSize: number;
  snapToGrid: boolean;
  bgColor: string | null;
}

function buildContextMenu({
  targetId,
  selectionCount,
  selectionLocked,
  selectionHidden,
  canvasState,
  actions,
}: {
  targetId: ObjectId | null;
  selectionCount: number;
  selectionLocked: boolean;
  selectionHidden: boolean;
  canvasState: CanvasState;
  actions: ContextMenuActions;
}): ContextMenuItem[] {
  void targetId;
  const hasSel = selectionCount > 0;
  // Shared canvas-level submenus — referenced from both the empty-canvas menu
  // and the in-selection menu's last sections.
  const gridSubmenu: ContextMenuItem[] = [
    {
      kind: "item",
      label: canvasState.showGrid ? "✓ グリッド表示" : "グリッド表示",
      onClick: actions.toggleGrid,
    },
    {
      kind: "item",
      label: canvasState.snapToGrid
        ? "✓ グリッドにスナップ"
        : "グリッドにスナップ",
      onClick: () => actions.setSnapToGrid(!canvasState.snapToGrid),
    },
    { kind: "separator" },
    ...[8, 16, 32, 48, 64, 96, 128].map<ContextMenuItem>((n) => ({
      kind: "item",
      label: `${canvasState.gridSize === n ? "✓ " : ""}${n}px`,
      onClick: () => actions.setGridSize(n),
    })),
  ];
  const bgSubmenu: ContextMenuItem[] = BG_PRESETS.map<ContextMenuItem>((p) => ({
    kind: "item",
    label:
      (canvasState.bgColor === p.value ? "✓ " : "") +
      p.label +
      (p.value ? "" : ""),
    onClick: () => actions.setBgColor(p.value),
  }));

  const templateSubmenu: ContextMenuItem[] = [
    {
      kind: "item",
      label: "🪪 Character Bible (12項目設定)",
      onClick: () => actions.insertTemplate("characterBible"),
    },
    {
      kind: "item",
      label: "👤 Character Turnaround (フルモデルシート)",
      onClick: () => actions.insertTemplate("characterTurnaround"),
    },
    { kind: "separator" },
    {
      kind: "item",
      label: "🌅 01 Mood — 雰囲気 / 世界観",
      onClick: () => actions.insertTemplate("characterMood"),
    },
    {
      kind: "item",
      label: "🖤 02 Silhouette — シルエット探索",
      onClick: () => actions.insertTemplate("characterSilhouette"),
    },
    {
      kind: "item",
      label: "📐 03 Anatomy — 体格 / 解剖",
      onClick: () => actions.insertTemplate("characterAnatomy"),
    },
    {
      kind: "item",
      label: "👕 04 Outfit — 衣装 / 装備",
      onClick: () => actions.insertTemplate("characterOutfit"),
    },
    {
      kind: "item",
      label: "🎨 05 Color — 配色 / ライティング",
      onClick: () => actions.insertTemplate("characterColor"),
    },
    { kind: "separator" },
    {
      kind: "item",
      label: "📋 Kanban (4 列)",
      onClick: () => actions.insertTemplate("kanban"),
    },
    {
      kind: "item",
      label: "💡 ブレインストーム",
      onClick: () => actions.insertTemplate("brainstorm"),
    },
    {
      kind: "item",
      label: "🔁 レトロスペクティブ",
      onClick: () => actions.insertTemplate("retro"),
    },
    {
      kind: "item",
      label: "🎨 ムードボード",
      onClick: () => actions.insertTemplate("moodboard"),
    },
  ];
  if (!hasSel) {
    return [
      {
        kind: "item",
        label: "テンプレートを挿入",
        icon: CMI.Frame,
        submenu: templateSubmenu,
      },
      { kind: "separator" },
      {
        kind: "item",
        label: "全選択",
        icon: CMI.LayoutGrid,
        shortcut: "⌘A",
        onClick: actions.selectAll,
      },
      {
        kind: "item",
        label: "全表示 (フィット)",
        shortcut: "⌘0",
        onClick: actions.frameAll,
      },
      { kind: "separator" },
      {
        kind: "item",
        label: "全アイテム整頓",
        icon: CMI.LayoutGrid,
        onClick: actions.tidyAll,
      },
      { kind: "separator" },
      {
        kind: "item",
        label: "グリッド",
        icon: CMI.LayoutGrid,
        submenu: gridSubmenu,
      },
      {
        kind: "item",
        label: "背景色",
        submenu: bgSubmenu,
      },
      { kind: "separator" },
      {
        kind: "item",
        label: "注釈をすべて削除",
        icon: CMI.Trash2,
        danger: true,
        onClick: actions.clearAnnotations,
      },
    ];
  }
  const arrangeSubmenu: ContextMenuItem[] = [
    {
      kind: "item",
      label: "整頓 (タイル状)",
      icon: CMI.LayoutGrid,
      onClick: actions.tidy,
    },
    {
      kind: "item",
      label: "グリッド整列",
      icon: CMI.LayoutGrid,
      onClick: actions.gridPack,
    },
    { kind: "separator" },
    {
      kind: "item",
      label: "左揃え",
      icon: CMI.AlignLeft,
      onClick: () => actions.align("left"),
    },
    {
      kind: "item",
      label: "中央揃え (横)",
      icon: CMI.AlignCenterHorizontal,
      onClick: () => actions.align("center-h"),
    },
    {
      kind: "item",
      label: "右揃え",
      icon: CMI.AlignRight,
      onClick: () => actions.align("right"),
    },
    { kind: "separator" },
    {
      kind: "item",
      label: "上揃え",
      icon: CMI.AlignStartVertical,
      onClick: () => actions.align("top"),
    },
    {
      kind: "item",
      label: "中央揃え (縦)",
      icon: CMI.AlignCenterVertical,
      onClick: () => actions.align("middle-v"),
    },
    {
      kind: "item",
      label: "下揃え",
      icon: CMI.AlignEndVertical,
      onClick: () => actions.align("bottom"),
    },
    { kind: "separator" },
    {
      kind: "item",
      label: "横方向に均等配置",
      onClick: () => actions.distribute("horizontal"),
      disabled: selectionCount < 3,
    },
    {
      kind: "item",
      label: "縦方向に均等配置",
      onClick: () => actions.distribute("vertical"),
      disabled: selectionCount < 3,
    },
  ];
  const cropSubmenu: ContextMenuItem[] = [
    {
      kind: "item",
      label: "正方形にトリミング",
      onClick: () => actions.cropImage("square"),
    },
    {
      kind: "item",
      label: "縦長 4:5",
      onClick: () => actions.cropImage("portrait"),
    },
    {
      kind: "item",
      label: "横長 16:9",
      onClick: () => actions.cropImage("landscape"),
    },
    { kind: "separator" },
    {
      kind: "item",
      label: "クロップを解除",
      onClick: () => actions.cropImage("reset"),
    },
  ];
  return [
    {
      kind: "item",
      label: "画像をコピー",
      icon: CMI.Copy,
      shortcut: "⌘C",
      onClick: actions.copyImage,
    },
    {
      kind: "item",
      label: "クロップ",
      icon: CMI.Frame,
      submenu: cropSubmenu,
    },
    {
      kind: "item",
      label: "リンク複製 (同じ画像をもう1枚配置)",
      icon: CMI.Copy,
      onClick: actions.linkDuplicate,
    },
    {
      kind: "item",
      label: "複製",
      icon: CMI.Copy,
      shortcut: "⌘D",
      onClick: actions.duplicate,
    },
    {
      kind: "item",
      label: "整頓・整列",
      icon: CMI.LayoutGrid,
      submenu: arrangeSubmenu,
    },
    { kind: "separator" },
    {
      kind: "item",
      label: "グループ化",
      icon: CMI.Group,
      shortcut: "⌘G",
      onClick: actions.group,
      disabled: selectionCount < 2,
    },
    {
      kind: "item",
      label: "グループ解除",
      icon: CMI.Ungroup,
      shortcut: "⌘⇧G",
      onClick: actions.ungroup,
    },
    { kind: "separator" },
    {
      kind: "item",
      label: "最前面",
      icon: CMI.ArrowUpToLine,
      shortcut: "⌘⇧]",
      onClick: actions.bringFront,
    },
    {
      kind: "item",
      label: "前面へ",
      icon: CMI.ArrowUp,
      shortcut: "⌘]",
      onClick: actions.bringForward,
    },
    {
      kind: "item",
      label: "背面へ",
      icon: CMI.ArrowDown,
      shortcut: "⌘[",
      onClick: actions.sendBackward,
    },
    {
      kind: "item",
      label: "最背面",
      icon: CMI.ArrowDownToLine,
      shortcut: "⌘⇧[",
      onClick: actions.sendBack,
    },
    { kind: "separator" },
    {
      kind: "item",
      label: selectionLocked ? "ロック解除" : "ロック",
      icon: selectionLocked ? CMI.Unlock : CMI.Lock,
      shortcut: "⌘L",
      onClick: actions.toggleLock,
    },
    {
      kind: "item",
      label: selectionHidden ? "表示" : "非表示",
      icon: selectionHidden ? CMI.EyeOff : CMI.Eye,
      shortcut: "⌘⇧H",
      onClick: actions.toggleHidden,
    },
    { kind: "separator" },
    {
      kind: "item",
      label: "削除",
      icon: CMI.Trash2,
      shortcut: "Del",
      onClick: actions.delete,
      danger: true,
    },
    { kind: "separator" },
    {
      kind: "item",
      label: "グリッド",
      icon: CMI.LayoutGrid,
      submenu: gridSubmenu,
    },
    {
      kind: "item",
      label: "背景色",
      submenu: bgSubmenu,
    },
  ];
}
