import { memo, useEffect, useRef, useState } from "react";
import { Play } from "lucide-react";
import type { Item } from "../../../types";
import { cn } from "../../../lib/utils";
import { fileSrcForItem } from "../../../api";

type Handle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

/** Preload an image and resolve once the browser has decoded it, so we can
 *  swap from low-res to high-res in a single paint with no blur flash. */
function decodeImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
    if ("decode" in img) {
      img.decode().then(() => resolve(img)).catch(() => resolve(img));
    }
  });
}

interface Props {
  item: Item;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
  zOrder: number;
  selected: boolean;
  /** Display crop, 0..1 of the natural image. When set, only that region
   *  shows inside the placement box (the rest is clipped). */
  crop?: { x: number; y: number; w: number; h: number } | null;
  onPointerDown: (e: React.PointerEvent) => void;
  onResizeStart: (e: React.PointerEvent, handle: Handle) => void;
  onRotateStart?: (e: React.PointerEvent) => void;
}

/**
 * Board tile loads full-resolution media (not thumbnail) so the user can zoom
 * into the canvas without the image blurring. The thumbnail is shown first as
 * a placeholder while the full file resolves.
 */
function useBoardMedia(item: Item) {
  const [thumbSrc, setThumbSrc] = useState<string | null>(null);
  const [fileSrc, setFileSrc] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement | null>(null);
  const isVideo = item.kind === "video";

  // Boards have a bounded item count so we skip the lazy-load gate the grid
  // uses. Every tile loads thumb + full as soon as it mounts.
  useEffect(() => {
    let alive = true;
    fileSrcForItem(item.id, "thumb").then((s) => {
      if (alive) setThumbSrc(s);
    });
    return () => {
      alive = false;
    };
  }, [item.id, item.thumbPath]);

  useEffect(() => {
    if (isVideo) return;
    let alive = true;
    fileSrcForItem(item.id, "file").then(async (s) => {
      // Pre-decode if available so the swap-in is paint-perfect, but never
      // block on it — set src either way.
      try {
        await decodeImage(s);
      } catch {}
      if (alive) setFileSrc(s);
    });
    return () => {
      alive = false;
    };
  }, [item.id, isVideo]);

  useEffect(() => {
    if (!isVideo) return;
    let alive = true;
    fileSrcForItem(item.id, "file").then((s) => {
      if (alive) setFileSrc(s);
    });
    return () => {
      alive = false;
    };
  }, [item.id, isVideo]);

  return { thumbSrc, fileSrc, ref, isVideo };
}

function BoardTileImpl({
  item,
  x,
  y,
  width,
  height,
  rotation = 0,
  zOrder,
  selected,
  crop,
  onPointerDown,
  onResizeStart,
  onRotateStart,
}: Props) {
  const { thumbSrc, fileSrc, ref, isVideo } = useBoardMedia(item);
  const rot = rotation || 0;
  // Promote to a dedicated GPU layer ONLY when the tile is in active
  // use (selected, being dragged via the resize/rotate handles, etc).
  // Non-active tiles use plain 2D translate so they share a single
  // compositor layer with their wrapper — at 500+ tiles this trims GPU
  // memory by an order of magnitude vs the old "translate3d everywhere"
  // approach that promoted every tile to its own layer.
  const promote = selected;
  // Crop math: scale the source image so only the cropped region fills the
  // placement box, then nudge it left/up by the crop offset. Tile's own
  // overflow:hidden clips the rest. Yields zero-blur display at any zoom.
  const hasCrop =
    !!crop &&
    (crop.x > 0 || crop.y > 0 || crop.w < 1 || crop.h < 1) &&
    crop.w > 0 &&
    crop.h > 0;
  const imgStyle: React.CSSProperties = hasCrop
    ? {
        position: "absolute",
        width: `${100 / crop!.w}%`,
        height: `${100 / crop!.h}%`,
        left: `${(-100 * crop!.x) / crop!.w}%`,
        top: `${(-100 * crop!.y) / crop!.h}%`,
        objectFit: "cover",
      }
    : {};

  return (
    <div
      ref={ref}
      onPointerDown={onPointerDown}
      style={{
        transform: promote
          ? `translate3d(${x}px, ${y}px, 0)${rot ? ` rotate(${rot}deg)` : ""}`
          : `translate(${x}px, ${y}px)${rot ? ` rotate(${rot}deg)` : ""}`,
        transformOrigin: "50% 50%",
        width: `${width}px`,
        height: `${height}px`,
        zIndex: zOrder,
        // content-visibility: auto lets the browser skip layout / paint
        // for tiles that are currently off-screen. It needs an intrinsic
        // size hint so the page's scrollheight stays stable while the
        // contents are deferred — we feed it the placement size.
        contentVisibility: "auto",
        containIntrinsicSize: `${width}px ${height}px`,
        // Strict containment: the browser knows this subtree's layout /
        // paint / style is independent of everything else. Lets it skip
        // re-layout cascades when neighbour tiles change.
        contain: "layout paint size style",
        // Hint the compositor only when this tile is actually moving.
        willChange: promote ? "transform" : "auto",
      }}
      className={cn(
        "board-tile absolute left-0 top-0 cursor-grab select-none overflow-hidden",
        "active:cursor-grabbing",
        selected && "outline outline-2 outline-[var(--select)]",
      )}
    >
      {isVideo && fileSrc && (
        <video
          src={fileSrc}
          muted
          loop
          autoPlay
          playsInline
          poster={thumbSrc ?? undefined}
          draggable={false}
          className="pointer-events-none block size-full object-contain"
        />
      )}
      {!isVideo && (
        <>
          {/* LQIP placeholder — visible until the full file decodes. */}
          {thumbSrc && (
            <img
              src={thumbSrc}
              alt=""
              draggable={false}
              className={cn(
                "pointer-events-none",
                hasCrop ? "" : "absolute inset-0 size-full object-contain",
              )}
              style={hasCrop ? imgStyle : undefined}
              decoding="async"
            />
          )}
          {/* Full-resolution layer — ready (decoded) before it mounts, so it
              paints sharp on first frame with no scale-up blur. */}
          {fileSrc && (
            <img
              src={fileSrc}
              alt=""
              draggable={false}
              className={cn(
                "pointer-events-none",
                hasCrop ? "" : "absolute inset-0 size-full object-contain",
              )}
              style={hasCrop ? imgStyle : undefined}
              decoding="sync"
            />
          )}
        </>
      )}

      {item.kind === "video" && (
        <span className="pointer-events-none absolute left-1.5 top-1.5 rounded bg-black/70 px-1 py-px text-[9px] font-medium text-white">
          <Play size={8} className="-mt-0.5 mr-0.5 inline" />
        </span>
      )}

      {selected && (
        <>
          {(["nw", "n", "ne", "e", "se", "s", "sw", "w"] as Handle[]).map((h) => (
            <span
              key={h}
              onPointerDown={(e) => {
                e.stopPropagation();
                onResizeStart(e, h);
              }}
              className={`board-handle board-handle--${h}`}
              aria-hidden
            />
          ))}
          {onRotateStart && (
            <span
              onPointerDown={(e) => {
                e.stopPropagation();
                onRotateStart(e);
              }}
              className="board-handle board-handle--rot"
              title="ドラッグで回転"
              aria-hidden
            />
          )}
        </>
      )}
    </div>
  );
}

/**
 * Memoized — at 500+ tiles, naive re-renders on every parent state
 * change (zoom, selection, drag) thrash the reconciler. We compare the
 * intrinsic per-tile state explicitly and trust the parent to pass
 * stable callback identities (via the dispatcher-ref pattern in
 * BoardCanvas). Crop is compared by reference because it lives in
 * meta.imageMeta and is a fresh object only when actually edited.
 */
const BoardTile = memo(BoardTileImpl, (a, b) => {
  return (
    a.item === b.item &&
    a.x === b.x &&
    a.y === b.y &&
    a.width === b.width &&
    a.height === b.height &&
    a.rotation === b.rotation &&
    a.zOrder === b.zOrder &&
    a.selected === b.selected &&
    a.crop === b.crop &&
    // Callbacks come from a stable dispatcher in the parent — same
    // identity across renders, so this check is essentially free.
    a.onPointerDown === b.onPointerDown &&
    a.onResizeStart === b.onResizeStart &&
    a.onRotateStart === b.onRotateStart
  );
});

export default BoardTile;
