import { memo, useEffect, useRef, useState } from "react";
import type {
  Annotation,
  ArrowAnnotation,
  DrawAnnotation,
  FrameAnnotation,
  GroupAnnotation,
  ImageRefAnnotation,
  ShapeAnnotation,
  StampAnnotation,
  StickyAnnotation,
  TextAnnotation,
} from "./boardModel";
import { DEFAULT_REACTIONS } from "./boardModel";
import { cn } from "../../../lib/utils";
import { fileSrcForItem } from "../../../api";
import { useStore } from "../../../store";
import { renderRichText } from "./richText";

type Handle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

interface Props {
  annotation: Annotation;
  /** Visible coordinates (already scaled by zoom). */
  x: number;
  y: number;
  width: number;
  height: number;
  zoom: number;
  selected: boolean;
  /** True while the user is in the middle of inline-editing the text. */
  editing: boolean;
  onPointerDown: (e: React.PointerEvent) => void;
  onResizeStart?: (e: React.PointerEvent, handle: Handle) => void;
  onRotateStart?: (e: React.PointerEvent) => void;
  onArrowEndpointDown?: (e: React.PointerEvent, end: "start" | "end") => void;
  onDoubleClick: () => void;
  onEditCommit: (text: string) => void;
  onEditCancel: () => void;
  /** Sticky-only — bump (or decrement) a reaction count. */
  onReact?: (emoji: string, delta: number) => void;
}

/**
 * Renders one annotation. Type-specific drawing happens in inner components,
 * but the wrapper handles selection outline, resize handles, and pointer
 * routing — same as image tiles, so the canvas can treat both uniformly.
 */
function BoardAnnotationImpl({
  annotation: a,
  x,
  y,
  width,
  height,
  zoom,
  selected,
  editing,
  onPointerDown,
  onResizeStart,
  onArrowEndpointDown,
  onDoubleClick,
  onEditCommit,
  onEditCancel,
  onReact,
}: Props) {
  // Hide is handled by the canvas (filter before render). Locked items still
  // render — only their pointer events change.
  const wrap = (children: React.ReactNode, extra?: string) => (
    <div
      onPointerDown={onPointerDown}
      onDoubleClick={onDoubleClick}
      style={{
        // Promote only active annotations to their own GPU layer; the
        // rest share a layer with the wrapper so we don't blow GPU
        // memory on a 500-annotation board.
        transform: selected
          ? `translate3d(${x}px, ${y}px, 0)${a.rotation ? ` rotate(${a.rotation}deg)` : ""}`
          : `translate(${x}px, ${y}px)${a.rotation ? ` rotate(${a.rotation}deg)` : ""}`,
        transformOrigin: "50% 50%",
        width: `${width}px`,
        height: `${height}px`,
        zIndex: a.zOrder,
        // Same modern-browser hint we use on tiles — off-screen
        // annotations skip paint / layout entirely.
        contentVisibility: "auto",
        containIntrinsicSize: `${width}px ${height}px`,
        contain: "layout paint size style",
        willChange: selected ? "transform" : "auto",
      }}
      className={cn(
        "board-annotation absolute left-0 top-0 select-none",
        a.locked ? "cursor-default" : "cursor-grab active:cursor-grabbing",
        selected && "outline outline-2 outline-[var(--select)]",
        extra,
      )}
      data-ann-id={a.id}
    >
      {children}
      {selected && !a.locked && a.kind !== "arrow" && a.kind !== "group" && onResizeStart && (
        <>
          {(["nw", "n", "ne", "e", "se", "s", "sw", "w"] as Handle[]).map(
            (h) => (
              <span
                key={h}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  onResizeStart(e, h);
                }}
                className={`board-handle board-handle--${h}`}
                aria-hidden
              />
            ),
          )}
        </>
      )}
    </div>
  );

  if (a.kind === "arrow") {
    return (
      <ArrowView
        a={a as ArrowAnnotation}
        x={x}
        y={y}
        width={width}
        height={height}
        zoom={zoom}
        selected={selected}
        onPointerDown={onPointerDown}
        onDoubleClick={onDoubleClick}
        onEndpointDown={onArrowEndpointDown}
      />
    );
  }
  if (a.kind === "text") {
    return wrap(
      <TextView
        a={a as TextAnnotation}
        zoom={zoom}
        editing={editing}
        onCommit={onEditCommit}
        onCancel={onEditCancel}
      />,
    );
  }
  if (a.kind === "sticky") {
    return wrap(
      <StickyView
        a={a as StickyAnnotation}
        zoom={zoom}
        editing={editing}
        selected={selected}
        onCommit={onEditCommit}
        onCancel={onEditCancel}
        onReact={onReact}
      />,
    );
  }
  if (a.kind === "draw") {
    return wrap(
      <DrawView a={a as DrawAnnotation} zoom={zoom} />,
      "[overflow:visible]",
    );
  }
  if (a.kind === "stamp") {
    return wrap(<StampView a={a as StampAnnotation} zoom={zoom} />);
  }
  if (a.kind === "imageRef") {
    return wrap(<ImageRefView a={a as ImageRefAnnotation} />);
  }
  if (a.kind === "rect" || a.kind === "ellipse") {
    return wrap(
      <ShapeView
        a={a as ShapeAnnotation}
        zoom={zoom}
        editing={editing}
        onCommit={onEditCommit}
        onCancel={onEditCancel}
      />,
    );
  }
  if (a.kind === "frame") {
    return wrap(
      <FrameView a={a as FrameAnnotation} zoom={zoom} />,
      "[overflow:hidden]",
    );
  }
  if (a.kind === "group") {
    // Always-visible group "actor" frame, UE-style — translucent fill,
    // dashed border, and a header pill showing the name. The wrapper itself
    // stays interactive so clicking the border / fill selects the group.
    return wrap(
      <GroupView a={a as GroupAnnotation} zoom={zoom} selected={selected} />,
    );
  }
  return null;
}

/**
 * Memoized — annotations re-render unnecessarily when the board's pan /
 * selection / drag state changes. Skip reconciliation when this
 * annotation's own props haven't changed. The dispatcher-ref pattern in
 * BoardCanvas keeps callbacks stable across renders.
 */
const BoardAnnotation = memo(BoardAnnotationImpl, (a, b) => {
  return (
    a.annotation === b.annotation &&
    a.x === b.x &&
    a.y === b.y &&
    a.width === b.width &&
    a.height === b.height &&
    a.zoom === b.zoom &&
    a.selected === b.selected &&
    a.editing === b.editing &&
    a.onPointerDown === b.onPointerDown &&
    a.onResizeStart === b.onResizeStart &&
    a.onArrowEndpointDown === b.onArrowEndpointDown &&
    a.onDoubleClick === b.onDoubleClick &&
    a.onEditCommit === b.onEditCommit &&
    a.onEditCancel === b.onEditCancel &&
    a.onReact === b.onReact &&
    a.onRotateStart === b.onRotateStart
  );
});

export default BoardAnnotation;

// ---------------------------------------------------------------- text

function TextView({
  a,
  zoom,
  editing,
  onCommit,
  onCancel,
}: {
  a: TextAnnotation;
  zoom: number;
  editing: boolean;
  onCommit: (text: string) => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => {
    if (editing) {
      ref.current?.focus();
      ref.current?.select();
    }
  }, [editing]);

  const fs = a.fontSize * zoom;
  const style: React.CSSProperties = {
    fontSize: fs,
    fontWeight: a.bold ? 700 : 400,
    fontStyle: a.italic ? "italic" : "normal",
    textAlign: a.align,
    color: a.color,
    lineHeight: 1.25,
  };

  if (editing) {
    return (
      <textarea
        ref={ref}
        defaultValue={a.text}
        onBlur={(e) => onCommit(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            onCancel();
          } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            onCommit((e.currentTarget as HTMLTextAreaElement).value);
          }
          e.stopPropagation();
        }}
        onPointerDown={(e) => e.stopPropagation()}
        className="absolute inset-0 size-full resize-none border-0 bg-transparent p-1 outline-none"
        style={style}
      />
    );
  }
  return (
    <div
      className="size-full whitespace-pre-wrap break-words p-1"
      style={style}
    >
      {a.text ? (
        renderRichText(a.text)
      ) : (
        <span className="opacity-40">
          {a.bold ? "見出し" : "テキスト"}
        </span>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- sticky

function StickyView({
  a,
  zoom,
  editing,
  selected,
  onCommit,
  onCancel,
  onReact,
}: {
  a: StickyAnnotation;
  zoom: number;
  editing: boolean;
  selected: boolean;
  onCommit: (text: string) => void;
  onCancel: () => void;
  onReact?: (emoji: string, delta: number) => void;
}) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const [showReactPicker, setShowReactPicker] = useState(false);
  useEffect(() => {
    if (editing) {
      ref.current?.focus();
      ref.current?.select();
    }
  }, [editing]);

  const fs = a.fontSize * zoom;
  const padding = 14 * zoom;
  const tilt = a.tilt ?? 0;
  const shape = a.shape ?? "square";
  const fontFamily = stickyFontFamily(a.fontFamily ?? "sans");
  // Heuristic: dark stickies need light text.
  const isDarkPaper = isDark(a.color);
  const textColor = isDarkPaper ? "#f5f5f5" : "#1a1a22";

  const reactionEntries = Object.entries(a.reactions ?? {}).filter(
    ([, n]) => n > 0,
  );

  const inner = editing ? (
    <textarea
      ref={ref}
      defaultValue={a.text}
      onBlur={(e) => onCommit(e.currentTarget.value)}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          onCancel();
        } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          onCommit((e.currentTarget as HTMLTextAreaElement).value);
        }
        e.stopPropagation();
      }}
      onPointerDown={(e) => e.stopPropagation()}
      className="size-full resize-none border-0 bg-transparent outline-none"
      style={{
        fontSize: fs,
        padding,
        color: textColor,
        lineHeight: 1.3,
        fontWeight: a.bold ? 700 : 500,
        fontStyle: a.italic ? "italic" : "normal",
        textDecoration: a.strike ? "line-through" : "none",
        fontFamily,
      }}
    />
  ) : (
    <div
      className="size-full whitespace-pre-wrap break-words"
      style={{
        fontSize: fs,
        padding,
        lineHeight: 1.3,
        fontWeight: a.bold ? 700 : 500,
        fontStyle: a.italic ? "italic" : "normal",
        textDecoration: a.strike ? "line-through" : "none",
        color: textColor,
        fontFamily,
      }}
    >
      {a.text ? (
        renderRichText(a.text)
      ) : (
        <span style={{ opacity: 0.45 }}>付箋</span>
      )}
    </div>
  );

  // Layered card — paper, optional accent stripe, content, reactions, tilt.
  return (
    <div
      className="size-full"
      style={{
        transform: tilt ? `rotate(${tilt}deg)` : undefined,
        transformOrigin: "50% 50%",
        transition: "transform 200ms ease",
      }}
    >
      {shape === "cloud" || shape === "diamond" ? (
        <ShapeMaskBg shape={shape} color={a.color} accent={a.accent ?? null}>
          <div className="absolute inset-0">{inner}</div>
        </ShapeMaskBg>
      ) : (
        <div
          className="relative size-full overflow-hidden rounded-[6px]"
          style={{
            background: a.color,
            boxShadow:
              "0 8px 18px rgba(0,0,0,0.32), 0 1.5px 0 rgba(255,255,255,0.45) inset",
          }}
        >
          {a.accent && (
            <span
              className="absolute left-0 top-0 h-full"
              style={{ width: 6, background: a.accent }}
              aria-hidden
            />
          )}
          {inner}
        </div>
      )}

      {/* Reaction badges row — bottom-left, only when there are any. */}
      {reactionEntries.length > 0 && (
        <div
          className="pointer-events-auto absolute -bottom-2 left-2 flex max-w-full items-center gap-1"
          style={{ transform: tilt ? `rotate(${-tilt}deg)` : undefined }}
        >
          {reactionEntries.map(([e, n]) => (
            <button
              key={e}
              onPointerDown={(ev) => ev.stopPropagation()}
              onClick={(ev) => {
                ev.stopPropagation();
                onReact?.(e, +1);
              }}
              onContextMenu={(ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                onReact?.(e, -1);
              }}
              className="inline-flex items-center gap-0.5 rounded-full border border-white/30 bg-white/85 px-1.5 py-px font-mono text-[11px] text-black shadow-md hover:bg-white"
              style={{ fontSize: Math.max(10, 12 * Math.min(2, zoom)) }}
            >
              <span>{e}</span>
              <span className="font-semibold tabular-nums">{n}</span>
            </button>
          ))}
        </div>
      )}

      {/* Reaction picker — only when sticky is selected. */}
      {selected && !editing && (
        <div
          className="absolute -top-7 right-1"
          style={{ transform: tilt ? `rotate(${-tilt}deg)` : undefined }}
        >
          <button
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              setShowReactPicker((v) => !v);
            }}
            className="rounded-full border border-white/15 bg-black/65 px-2 py-0.5 text-[11px] text-white/85 shadow backdrop-blur hover:bg-black/80"
          >
            ＋ リアクション
          </button>
          {showReactPicker && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className="absolute right-0 top-full mt-1 flex gap-0.5 rounded-md border border-white/10 bg-black/85 p-1 shadow-2xl backdrop-blur"
            >
              {DEFAULT_REACTIONS.map((e) => (
                <button
                  key={e}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    onReact?.(e, +1);
                    setShowReactPicker(false);
                  }}
                  className="rounded p-1 text-[14px] hover:bg-white/15"
                >
                  {e}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function stickyFontFamily(f: NonNullable<StickyAnnotation["fontFamily"]>): string {
  switch (f) {
    case "serif":
      return '"Source Serif Pro", Georgia, serif';
    case "mono":
      return '"JetBrains Mono", ui-monospace, monospace';
    case "handwritten":
      return '"Caveat", "Comic Sans MS", "Yu Mincho", cursive';
    case "sans":
    default:
      return "Inter, system-ui, -apple-system, sans-serif";
  }
}

function isDark(hex: string): boolean {
  const m = hex.match(/^#?([0-9a-f]{6})$/i);
  if (!m) return false;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 0xff;
  const g = (n >> 8) & 0xff;
  const b = n & 0xff;
  return r * 0.299 + g * 0.587 + b * 0.114 < 90;
}

/**
 * SVG-mask shape backgrounds for cloud / diamond stickies. Draws the shape
 * as the paper layer; children render on top inside the same bounds.
 */
function ShapeMaskBg({
  shape,
  color,
  accent,
  children,
}: {
  shape: "cloud" | "diamond";
  color: string;
  accent: string | null;
  children: React.ReactNode;
}) {
  return (
    <div className="relative size-full">
      <svg
        className="absolute inset-0 h-full w-full drop-shadow-[0_8px_14px_rgba(0,0,0,0.32)]"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
      >
        {shape === "cloud" && (
          <path
            d="M 18 60 Q 4 60 8 44 Q -2 28 18 26 Q 22 8 42 16 Q 56 4 70 18 Q 92 14 90 38 Q 104 50 86 64 Q 88 82 64 80 Q 50 96 32 84 Q 14 88 18 60 Z"
            fill={color}
            stroke="rgba(0,0,0,0.06)"
            strokeWidth="0.7"
          />
        )}
        {shape === "diamond" && (
          <polygon
            points="50,4 96,50 50,96 4,50"
            fill={color}
            stroke="rgba(0,0,0,0.06)"
            strokeWidth="0.7"
          />
        )}
      </svg>
      {accent && (
        <span
          className="absolute left-2 top-3 h-[80%]"
          style={{ width: 5, background: accent, borderRadius: 999 }}
          aria-hidden
        />
      )}
      {children}
    </div>
  );
}

/* --------------------------------------------------------------- draw view */

function DrawView({ a, zoom }: { a: DrawAnnotation; zoom: number }) {
  if (a.points.length < 2) return null;
  const pad = (a.strokeWidth + 4) * zoom;
  const baseW = Math.max(1, a.width);
  const baseH = Math.max(1, a.height);
  const screenPts = a.points.map((p) => ({
    x: p.x * a.width * zoom,
    y: p.y * a.height * zoom,
  }));
  const baseSw = a.strokeWidth * zoom;
  const opacity =
    a.style === "highlighter"
      ? 0.32
      : a.style === "marker"
      ? 0.9
      : a.style === "pencil"
      ? 0.75
      : 1;

  // Variable-width ribbon when pressure data is present and this is a free
  // ink-style stroke. Highlighter / pencil keep constant width — they read
  // better with uniform strokes.
  const useRibbon =
    !!a.widths &&
    a.widths.length === a.points.length &&
    (a.style === "ink" || a.style === "marker" || !a.style);

  return (
    <svg
      className="absolute"
      style={{
        left: -pad,
        top: -pad,
        width: a.width * zoom + pad * 2,
        height: a.height * zoom + pad * 2,
        overflow: "visible",
      }}
      viewBox={`${-pad} ${-pad} ${baseW * zoom + pad * 2} ${baseH * zoom + pad * 2}`}
      preserveAspectRatio="none"
    >
      {useRibbon ? (
        <path
          d={ribbonPath(screenPts, a.widths!.map((w) => w * baseSw))}
          fill={a.stroke}
          opacity={opacity}
        />
      ) : (
        <path
          d={smoothPath(screenPts)}
          fill="none"
          stroke={a.stroke}
          strokeWidth={
            a.style === "highlighter"
              ? baseSw * 2.4
              : a.style === "pencil"
              ? baseSw
              : baseSw
          }
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity={opacity}
        />
      )}
      {a.style === "pencil" && (
        // Layered grain — repeated thin path with low alpha gives a graphite-
        // like texture without a real noise filter.
        <path
          d={smoothPath(screenPts)}
          fill="none"
          stroke={a.stroke}
          strokeWidth={Math.max(0.6, baseSw * 0.6)}
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity={0.4}
        />
      )}
    </svg>
  );
}

/**
 * Catmull-Rom → cubic Bézier converter. Produces an SVG `d` string that runs
 * smoothly through every input point with no kinks. Used by the pen so the
 * stroke reads as a hand-drawn line, not a polyline of GPS points.
 *
 * The tension parameter (0..1) trades sharpness for smoothness — 0.5 gives
 * a centripetal-like feel that doesn't overshoot on tight corners.
 */
export function smoothPath(pts: { x: number; y: number }[]): string {
  if (pts.length < 2) return "";
  if (pts.length === 2) {
    return `M ${pts[0].x} ${pts[0].y} L ${pts[1].x} ${pts[1].y}`;
  }
  const t = 0.5;
  const out: string[] = [`M ${pts[0].x} ${pts[0].y}`];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    const c1x = p1.x + ((p2.x - p0.x) / 6) * t * 2;
    const c1y = p1.y + ((p2.y - p0.y) / 6) * t * 2;
    const c2x = p2.x - ((p3.x - p1.x) / 6) * t * 2;
    const c2y = p2.y - ((p3.y - p1.y) / 6) * t * 2;
    out.push(`C ${c1x} ${c1y} ${c2x} ${c2y} ${p2.x} ${p2.y}`);
  }
  return out.join(" ");
}

/**
 * Generates a closed filled-polygon path that is the convex offset of a
 * polyline at variable widths — this is the technique perfect-freehand uses,
 * boiled down to ~30 lines. Each point gets a perpendicular offset of
 * widths[i]/2 on each side; the polygon walks the right edge forward then
 * the left edge in reverse to close. Because it's a single SVG `<path>`
 * with `fill`, rendering remains cheap even for thousands of strokes.
 *
 * The result reads as a hand-drawn ink line that swells/tapers naturally.
 */
export function ribbonPath(
  pts: { x: number; y: number }[],
  widths: number[],
): string {
  if (pts.length < 2 || widths.length !== pts.length) return "";

  const right: { x: number; y: number }[] = [];
  const left: { x: number; y: number }[] = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    // Tangent: average of neighbors (centripetal-ish).
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(n - 1, i + 1)];
    let tx = next.x - prev.x;
    let ty = next.y - prev.y;
    const len = Math.hypot(tx, ty) || 1;
    tx /= len;
    ty /= len;
    // Perpendicular (rotate 90°).
    const nx = -ty;
    const ny = tx;
    const r = Math.max(0.2, widths[i] / 2);
    right.push({ x: pts[i].x + nx * r, y: pts[i].y + ny * r });
    left.push({ x: pts[i].x - nx * r, y: pts[i].y - ny * r });
  }
  // Build path: M right[0] → smooth right → smooth left reversed → close
  const r0 = right[0];
  const out: string[] = [`M ${r0.x} ${r0.y}`];
  // Right edge — connect with smooth quads.
  for (let i = 1; i < right.length; i++) {
    const a = right[i - 1];
    const b = right[i];
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    out.push(`Q ${a.x} ${a.y} ${mx} ${my}`);
  }
  out.push(`L ${right[right.length - 1].x} ${right[right.length - 1].y}`);
  // End cap — round arc connecting right end to left end.
  const endR = right[right.length - 1];
  const endL = left[left.length - 1];
  const endRadius = widths[widths.length - 1] / 2;
  out.push(`A ${endRadius} ${endRadius} 0 0 1 ${endL.x} ${endL.y}`);
  // Left edge in reverse.
  for (let i = left.length - 2; i >= 0; i--) {
    const a = left[i + 1];
    const b = left[i];
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    out.push(`Q ${a.x} ${a.y} ${mx} ${my}`);
  }
  out.push(`L ${left[0].x} ${left[0].y}`);
  // Start cap — round arc back to right[0].
  const startRadius = widths[0] / 2;
  out.push(`A ${startRadius} ${startRadius} 0 0 1 ${r0.x} ${r0.y}`);
  out.push("Z");
  void endR;
  return out.join(" ");
}

/* --------------------------------------------------------------- stamp view */

/**
 * Image reference annotation — looks like a board tile but lives in the
 * meta DB so the same library item can appear multiple times on one
 * board (or duplicated across a character pipeline's mood/outfit/etc).
 * Asset resolution shares the same path as BoardTile (fileSrcForItem),
 * so cached decodes are reused.
 */
function ImageRefView({ a }: { a: ImageRefAnnotation }) {
  const item = useStore((s) =>
    s.items.find((it) => it.id === a.itemId) ?? null,
  );
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void fileSrcForItem(a.itemId, "file").then((u) => {
      if (alive) setSrc(u);
    });
    return () => {
      alive = false;
    };
  }, [a.itemId]);

  const hasCrop =
    !!a.crop &&
    (a.crop.x > 0 || a.crop.y > 0 || a.crop.w < 1 || a.crop.h < 1) &&
    a.crop.w > 0 &&
    a.crop.h > 0;
  const imgStyle: React.CSSProperties = hasCrop
    ? {
        position: "absolute",
        width: `${100 / a.crop!.w}%`,
        height: `${100 / a.crop!.h}%`,
        left: `${(-100 * a.crop!.x) / a.crop!.w}%`,
        top: `${(-100 * a.crop!.y) / a.crop!.h}%`,
        objectFit: "cover",
      }
    : {
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        objectFit: "contain",
      };
  return (
    <div className="relative size-full overflow-hidden">
      {item && src && (
        <img
          src={src}
          alt=""
          draggable={false}
          className="pointer-events-none"
          style={imgStyle}
          decoding="async"
        />
      )}
      {!src && (
        <div className="skeleton size-full rounded-sm" aria-hidden />
      )}
      {/* Tiny "linked" badge so the user can tell this is a reference
          copy and not the canonical placement. */}
      <span className="pointer-events-none absolute right-1 top-1 rounded bg-black/60 px-1 py-px text-[8px] font-mono text-white/80">
        link
      </span>
    </div>
  );
}

function StampView({ a, zoom }: { a: StampAnnotation; zoom: number }) {
  const size = Math.min(a.width, a.height) * zoom;
  return (
    <div
      className="grid size-full place-items-center"
      style={{
        fontSize: size * 0.85,
        lineHeight: 1,
        userSelect: "none",
        textShadow: "0 2px 6px rgba(0,0,0,0.35)",
      }}
    >
      {a.emoji}
    </div>
  );
}

// ---------------------------------------------------------------- shape

function ShapeView({
  a,
  zoom,
  editing,
  onCommit,
  onCancel,
}: {
  a: ShapeAnnotation;
  zoom: number;
  editing: boolean;
  onCommit: (text: string) => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => {
    if (editing) {
      ref.current?.focus();
      ref.current?.select();
    }
  }, [editing]);
  const sw = Math.max(1, a.strokeWidth * zoom);
  return (
    <div className="relative size-full">
      <div
        className="absolute inset-0"
        style={{
          background: a.fill,
          border: `${sw}px solid ${a.stroke}`,
          borderRadius: a.kind === "ellipse" ? "50%" : 4,
          boxSizing: "border-box",
        }}
      />
      {(editing || a.text) && (
        <div
          className="absolute inset-0 grid place-items-center p-2"
          style={{ color: a.textColor ?? "var(--text)" }}
        >
          {editing ? (
            <textarea
              ref={ref}
              defaultValue={a.text ?? ""}
              onBlur={(e) => onCommit(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  onCancel();
                } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  onCommit((e.currentTarget as HTMLTextAreaElement).value);
                }
                e.stopPropagation();
              }}
              onPointerDown={(e) => e.stopPropagation()}
              className="size-full resize-none border-0 bg-transparent text-center outline-none"
              style={{ fontSize: 14 * zoom, color: a.textColor ?? "var(--text)" }}
            />
          ) : (
            <div
              className="text-center"
              style={{ fontSize: 14 * zoom }}
            >
              {a.text ? renderRichText(a.text) : null}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- frame

function FrameView({ a, zoom }: { a: FrameAnnotation; zoom: number }) {
  const titleSize = 11 * Math.max(0.8, Math.min(1.6, zoom));
  return (
    <div className="relative size-full">
      {/* Frame title — sits OUTSIDE the box, above the top edge. */}
      <div
        className="pointer-events-none absolute left-0 -translate-y-full whitespace-nowrap pb-1 font-medium text-white/85"
        style={{ fontSize: titleSize }}
      >
        {a.name || "フレーム"}
      </div>
      <div
        className="absolute inset-0"
        style={{
          background: a.fill,
          border: `1px solid ${a.stroke}`,
          borderRadius: 4,
        }}
      />
    </div>
  );
}

// ---------------------------------------------------------------- group

function GroupView({
  a,
  zoom,
  selected,
}: {
  a: GroupAnnotation;
  zoom: number;
  selected: boolean;
}) {
  // Stable hue per group — derived from the id so the same group always
  // gets the same color across reloads. Keeps nested groups distinguishable
  // from one another, the way Unreal Engine tints actor folders.
  const hue = hashHue(a.id);
  const stroke = `hsl(${hue}, 70%, 60%)`;
  const fillStrong = `hsla(${hue}, 70%, 55%, 0.10)`;
  const fillIdle = `hsla(${hue}, 70%, 55%, 0.05)`;
  const headerBg = `hsla(${hue}, 70%, 30%, 0.92)`;
  const titleSize = 11 * Math.max(0.85, Math.min(1.6, zoom));
  return (
    <div
      className="absolute inset-0"
      style={{
        // Subtle tinted fill so the group reads as a region, not just an
        // outline. Stronger when selected.
        background: selected ? fillStrong : fillIdle,
        border: `${selected ? 1.5 : 1}px dashed ${stroke}`,
        borderRadius: 6,
        boxShadow: selected
          ? `0 0 0 4px ${fillIdle}, inset 0 0 0 1px rgba(0,0,0,0.25)`
          : "inset 0 0 0 1px rgba(0,0,0,0.2)",
        transition: "background 120ms ease, border-color 120ms ease",
      }}
    >
      {/* Header pill — sits above the top edge, like a UE actor folder. */}
      <div
        className="pointer-events-none absolute left-0 -translate-y-full pb-1"
        style={{ fontSize: titleSize }}
      >
        <span
          className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium text-white shadow-md"
          style={{
            background: headerBg,
            border: `1px solid ${stroke}`,
            backdropFilter: "blur(6px)",
          }}
        >
          <span
            className="inline-block h-1.5 w-1.5 rounded-full"
            style={{ background: stroke }}
          />
          {a.name || "グループ"}
        </span>
      </div>
    </div>
  );
}

/** Stable hue [0..360) from a string id. */
function hashHue(s: string): number {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return Math.abs(h) % 360;
}

// ---------------------------------------------------------------- arrow

function ArrowView({
  a,
  x,
  y,
  width,
  height,
  zoom,
  selected,
  onPointerDown,
  onDoubleClick,
  onEndpointDown,
}: {
  a: ArrowAnnotation;
  x: number;
  y: number;
  width: number;
  height: number;
  zoom: number;
  selected: boolean;
  onPointerDown: (e: React.PointerEvent) => void;
  onDoubleClick: () => void;
  onEndpointDown?: (e: React.PointerEvent, end: "start" | "end") => void;
}) {
  // The wrapper bounds are the screen-space normalized bbox; arrow endpoints
  // live INSIDE that box at the corners that match the original signed deltas.
  const sx = a.width >= 0 ? 0 : Math.abs(width);
  const sy = a.height >= 0 ? 0 : Math.abs(height);
  const ex = a.width >= 0 ? Math.abs(width) : 0;
  const ey = a.height >= 0 ? Math.abs(height) : 0;
  const sw = Math.max(1, a.strokeWidth * zoom);
  const pad = 16; // SVG padding so arrow head isn't clipped
  return (
    <div
      onPointerDown={onPointerDown}
      onDoubleClick={onDoubleClick}
      data-ann-id={a.id}
      style={{
        transform: `translate3d(${x - pad}px, ${y - pad}px, 0)`,
        width: Math.abs(width) + pad * 2,
        height: Math.abs(height) + pad * 2,
        zIndex: a.zOrder,
      }}
      className={cn(
        "board-annotation absolute left-0 top-0 select-none",
        a.locked ? "cursor-default" : "cursor-grab active:cursor-grabbing",
      )}
    >
      <svg
        width="100%"
        height="100%"
        className="pointer-events-none absolute inset-0"
        style={{ overflow: "visible" }}
      >
        <defs>
          <marker
            id={`arrowhead-${a.id}`}
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth={Math.max(4, 6)}
            markerHeight={Math.max(4, 6)}
            orient="auto-start-reverse"
          >
            <path d="M 0 0 L 10 5 L 0 10 z" fill={a.stroke} />
          </marker>
        </defs>
        {/* Hit area — wider invisible stroke so it's easy to grab */}
        <line
          x1={sx + pad}
          y1={sy + pad}
          x2={ex + pad}
          y2={ey + pad}
          stroke="transparent"
          strokeWidth={Math.max(12, sw + 8)}
          style={{ pointerEvents: "stroke" }}
        />
        <line
          x1={sx + pad}
          y1={sy + pad}
          x2={ex + pad}
          y2={ey + pad}
          stroke={a.stroke}
          strokeWidth={sw}
          strokeLinecap="round"
          markerEnd={a.endHead === "arrow" ? `url(#arrowhead-${a.id})` : undefined}
          style={{ pointerEvents: "stroke" }}
        />
      </svg>
      {selected && !a.locked && onEndpointDown && (
        <>
          <span
            onPointerDown={(e) => {
              e.stopPropagation();
              onEndpointDown(e, "start");
            }}
            className="board-handle"
            style={{
              left: sx + pad - 5,
              top: sy + pad - 5,
              cursor: "move",
            }}
          />
          <span
            onPointerDown={(e) => {
              e.stopPropagation();
              onEndpointDown(e, "end");
            }}
            className="board-handle"
            style={{
              left: ex + pad - 5,
              top: ey + pad - 5,
              cursor: "move",
            }}
          />
        </>
      )}
      {selected && (
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            outline: "1.5px solid var(--accent)",
            outlineOffset: 2,
            borderRadius: 2,
          }}
        />
      )}
    </div>
  );
}
