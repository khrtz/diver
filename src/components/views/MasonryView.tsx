import { memo, useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Star, Play, Sparkles, Check } from "lucide-react";
import { ease, duration } from "../../lib/motion";
import { useTranslation } from "react-i18next";
import type { Item } from "../../types";
import { cn } from "../../lib/utils";
import { hostOf, useTileMedia } from "../common/Tile";
import { groupCards, type Card } from "../../lib/group";
import GroupTile from "../common/GroupTile";
import { openContextMenu } from "../common/ContextMenu";
import { buildItemMenu } from "../../hooks/useItemMenu";
import { useStore } from "../../store";

const GRID_GAP = 16;
const GRID_PAD_X = 32;

interface Props {
  items: Item[];
  selectedId: number | null;
  selectedIds: Set<number>;
  onSelect: (id: number, e?: React.MouseEvent) => void;
  onActivate: (id: number) => void;
  onThumbReady: () => void;
  onDragStartItem: (id: number, e: React.DragEvent) => void;
  groupBySource: boolean;
}

/**
 * Masonry layout with viewport virtualization.
 *
 * Cards are bin-packed into columns (shortest column first) and laid
 * out as ABSOLUTELY positioned children on a container of computed
 * total height. We track scrollTop and render only the cards whose
 * vertical extent intersects the viewport (plus an overscan band so
 * fast scrolling doesn't pop tiles in/out at the edges).
 *
 * For libraries with thousands of items the old "render every card"
 * flexbox layout was the heaviest view in the app. This rewrite drops
 * the rendered DOM count to roughly the number of tiles fitting on
 * screen — typically 30–60 — regardless of total item count.
 */
export default function MasonryView({
  items,
  selectedId,
  selectedIds,
  onSelect,
  onActivate,
  onThumbReady,
  onDragStartItem,
  groupBySource,
}: Props) {
  const [containerW, setContainerW] = useState(0);
  const [containerH, setContainerH] = useState(0);
  const [scrollTop, setScrollTop] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const tileSize = useStore((s) => s.tileSize);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      setContainerW(el.clientWidth);
      setContainerH(el.clientHeight);
    });
    ro.observe(el);
    setContainerW(el.clientWidth);
    setContainerH(el.clientHeight);
    return () => ro.disconnect();
  }, []);

  const usable = Math.max(0, containerW - GRID_PAD_X * 2);
  const cols = Math.max(
    2,
    Math.round((usable + GRID_GAP) / (tileSize + GRID_GAP)),
  );
  const colW = cols > 0 ? (usable - GRID_GAP * (cols - 1)) / cols : 0;

  // Pre-compute every card's absolute (x, y, w, h) so virtualization
  // only needs cheap overlap tests. Re-runs only when items / cols /
  // grouping change, not on every scroll.
  const layout = useMemo(() => {
    const cards = groupCards(items, groupBySource);
    const heights = new Array(cols).fill(0);
    type Pos = { card: Card; x: number; y: number; w: number; h: number };
    const positioned: Pos[] = [];
    for (const card of cards) {
      const ratio = aspectRatio(card);
      const h = colW * ratio;
      // Shortest-column packing: place in the column with the smallest
      // running height. Ties go left-most.
      let col = 0;
      for (let i = 1; i < cols; i++) {
        if (heights[i] < heights[col]) col = i;
      }
      const x = GRID_PAD_X + col * (colW + GRID_GAP);
      const y = heights[col];
      positioned.push({ card, x, y, w: colW, h });
      heights[col] = y + h + GRID_GAP;
    }
    const totalH = Math.max(...heights, 0) - GRID_GAP + 24;
    return { positioned, totalH };
  }, [items, cols, colW, groupBySource]);

  // Visible range — keep `OVERSCAN` worth of pixels above & below the
  // viewport so smooth scrolling doesn't flash empty space.
  const OVERSCAN = 800;
  const top = scrollTop + 16 - OVERSCAN;
  const bot = scrollTop + 16 + containerH + OVERSCAN;
  const visible = layout.positioned.filter(
    (p) => p.y + p.h >= top && p.y <= bot,
  );

  return (
    <div
      ref={containerRef}
      className="h-full overflow-y-auto"
      onScroll={(e) => setScrollTop((e.target as HTMLDivElement).scrollTop)}
    >
      {/* Spacer that gives the scrollbar an accurate range. The
          absolutely-positioned tiles ride on top of it. */}
      <div
        className="relative w-full"
        style={{
          height: layout.totalH + 24,
          paddingTop: 16,
        }}
      >
        {visible.map(({ card, x, y, w, h }) =>
          card.kind === "single" ? (
            <div
              key={card.key}
              className="absolute"
              style={{
                left: x,
                top: y + 16,
                width: w,
                height: h,
                contentVisibility: "auto",
                containIntrinsicSize: `${w}px ${h}px`,
                contain: "layout paint size style",
              }}
            >
              <Tile
                item={card.item}
                selected={selectedIds.has(card.item.id)}
                isAnchor={selectedId === card.item.id}
                onClick={(e) => onSelect(card.item.id, e)}
                onDoubleClick={() => onActivate(card.item.id)}
                onThumbReady={onThumbReady}
                onDragStartItem={onDragStartItem}
              />
            </div>
          ) : (
            <div
              key={card.key}
              className="absolute"
              style={{
                left: x,
                top: y + 16,
                width: w,
                height: h,
                contentVisibility: "auto",
                containIntrinsicSize: `${w}px ${h}px`,
                contain: "layout paint size style",
              }}
            >
              <GroupTile
                items={card.items}
                selectedId={selectedId}
                selectedIds={selectedIds}
                onSelect={onSelect}
                onActivate={onActivate}
                onThumbReady={onThumbReady}
                onDragStartItem={onDragStartItem}
                aspect={1}
              />
            </div>
          ),
        )}
      </div>
    </div>
  );
}

function aspectRatio(card: Card): number {
  if (card.kind === "single") {
    const it = card.item;
    return it.height && it.width ? it.height / it.width : 1;
  }
  return 1;
}

const Tile = memo(TileImpl, (a, b) => {
  return (
    a.item === b.item &&
    a.selected === b.selected &&
    a.isAnchor === b.isAnchor
  );
});

function TileImpl({
  item,
  selected,
  isAnchor,
  onClick,
  onDoubleClick,
  onThumbReady,
  onDragStartItem,
}: {
  item: Item;
  selected: boolean;
  isAnchor?: boolean;
  onClick: (e: React.MouseEvent) => void;
  onDoubleClick: () => void;
  onThumbReady: () => void;
  onDragStartItem?: (id: number, e: React.DragEvent) => void;
}) {
  const { t } = useTranslation();
  const { thumbSrc, fileSrc, visible, ref, isVideo } = useTileMedia(item, onThumbReady);
  const ratio = item.height && item.width ? item.height / item.width : 1;

  // Only scroll when the anchor *transitions* into this tile, not when the
  // tile mounts already-anchored (which happens on every view-mode switch).
  const wasAnchor = useRef(isAnchor);
  useEffect(() => {
    if (isAnchor && !wasAnchor.current && ref.current) {
      ref.current.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
        inline: "nearest",
      });
    }
    wasAnchor.current = isAnchor;
  }, [isAnchor, ref]);

  const hasMedia = visible && ((isVideo && fileSrc) || (!isVideo && thumbSrc));
  const aiTagged = item.aiTags.length > 0;

  return (
    <motion.div
      ref={ref}
      // No `layout` — framer's layout animations cause the perceived
      // "initial display animation" the user disliked. Tiles now appear
      // instantly when the list mounts.
      initial={false}
      draggable
      onDragStart={(e) =>
        onDragStartItem?.(item.id, e as unknown as React.DragEvent)
      }
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      onContextMenu={(e) => openContextMenu(e, buildItemMenu(item))}
      transition={{ duration: duration.hover, ease: ease.apple }}
      className={cn(
        "group relative cursor-pointer overflow-hidden rounded-xl bg-[var(--panel-2-solid)]",
        // outline (not ring/box-shadow) is painted ABOVE content, so it
        // never gets hidden by the image. -outline-offset pulls it inside
        // the rounded corners.
        "outline outline-1 -outline-offset-[1px] outline-white/[0.07]",
        "transition-[outline-color,outline-width,box-shadow] duration-150 ease-out",
        !selected &&
          !isAnchor &&
          "hover:outline-2 hover:-outline-offset-[2px] hover:outline-[var(--select-ring)] hover:shadow-[0_18px_38px_-12px_rgba(0,0,0,0.55)]",
        selected &&
          "outline-2 -outline-offset-[2px] outline-[var(--select)] shadow-[0_10px_30px_-8px_var(--select-glow)]",
        isAnchor &&
          "z-10 outline-2 -outline-offset-[2px] outline-[var(--select)] shadow-[0_0_0_3px_var(--select-glow),0_0_36px_var(--select-glow)]",
      )}
      style={{
        aspectRatio: `1 / ${ratio}`,
        // Skip painting / layout for off-screen tiles. With many thousands of
        // items in a single masonry column this matters a lot — the browser
        // gets to defer rendering until the tile scrolls into view, and
        // contain-intrinsic-size keeps the column heights stable.
        contentVisibility: "auto",
        containIntrinsicSize: `300px`,
      }}
    >
      {/* Shimmer placeholder while the thumbnail decodes. Single-frame mask
       * gradient feels less jittery than a pulse and keeps GPU cost low. */}
      {!hasMedia && <div className="skeleton absolute inset-0" aria-hidden />}

      {visible && isVideo && fileSrc && (
        <video
          src={fileSrc}
          autoPlay
          muted
          loop
          playsInline
          preload="metadata"
          poster={thumbSrc ?? undefined}
          draggable={false}
          className="pointer-events-none size-full object-cover"
        />
      )}
      {visible && !isVideo && thumbSrc && (
        <img
          src={thumbSrc}
          alt=""
          draggable={false}
          className="pointer-events-none size-full object-cover"
          loading="lazy"
          decoding="async"
        />
      )}

      {/* Top-left: kind badges (video / gif) */}
      <div className="pointer-events-none absolute left-2 top-2 flex gap-1">
        {item.kind === "video" && (
          <span className="rounded-md bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-white backdrop-blur-sm">
            <Play size={9} className="-mt-0.5 mr-0.5 inline" /> {t("tile.video")}
          </span>
        )}
        {item.kind === "gif" && (
          <span className="rounded-md bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-white backdrop-blur-sm">
            GIF
          </span>
        )}
      </div>

      {/* Top-right: badge stack — favorite (always), AI sparkle if tagged */}
      <div className="pointer-events-none absolute right-2 top-2 flex flex-col items-end gap-1">
        {item.isFavorite && (
          <span className="grid size-6 place-items-center rounded-full bg-black/55 backdrop-blur-sm">
            <Star
              size={12}
              className="fill-yellow-400 text-yellow-400 drop-shadow-[0_1px_2px_rgba(0,0,0,0.4)]"
            />
          </span>
        )}
        {aiTagged && (
          <span
            className="grid size-6 place-items-center rounded-full bg-black/55 text-[var(--accent)] backdrop-blur-sm opacity-0 transition-opacity group-hover:opacity-100"
            title={`AI: ${item.aiTags.slice(0, 3).join(", ")}${item.aiTags.length > 3 ? "…" : ""}`}
          >
            <Sparkles size={11} />
          </span>
        )}
      </div>

      {/* Selection check — springs in from scale 0. Bigger and on a
       *  white halo ring so it reads as a deliberate badge. The image
       *  itself stays untouched: in an image-management app, tinting
       *  the content under selection misrepresents color and is a
       *  no-go. Outline + badge does the job. */}
      <AnimatePresence>
        {selected && (
          <motion.span
            initial={{ scale: 0.6, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.6, opacity: 0 }}
            transition={{ duration: duration.tap, ease: ease.appleSoft }}
            className="pointer-events-none absolute bottom-2.5 right-2.5 grid size-7 place-items-center rounded-full bg-[var(--select)] text-white shadow-[0_0_0_3px_rgba(255,255,255,0.25),0_4px_14px_var(--select-glow)] ring-1 ring-white/40"
            aria-hidden
          >
            <Check size={14} strokeWidth={3} />
          </motion.span>
        )}
      </AnimatePresence>

      <HoverCaption item={item} />
    </motion.div>
  );
}

function HoverCaption({ item }: { item: Item }) {
  const filename = item.filePath.split(/[\\/]/).pop() ?? "";
  const title = item.sourceTitle?.trim();
  const author = item.sourceAuthor?.trim();
  const url = item.sourceUrl ?? null;
  if (!(title || author || url || item.sourceSite)) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/55 to-transparent px-2.5 pb-2 pt-7 opacity-0 transition group-hover:opacity-100">
      <div className="line-clamp-2 text-[11px] font-medium leading-snug text-white drop-shadow">
        {title ?? filename}
      </div>
      <div className="mt-0.5 flex items-center gap-1.5 text-[9.5px] uppercase tracking-wider text-white/70">
        {item.sourceSite && (
          <span className="rounded bg-white/15 px-1 py-px font-semibold text-white/90">
            {item.sourceSite}
          </span>
        )}
        {author && (
          <span className="truncate normal-case tracking-normal text-white/80">{author}</span>
        )}
        {url && !author && (
          <span className="truncate normal-case tracking-normal text-white/60">{hostOf(url)}</span>
        )}
      </div>
    </div>
  );
}
