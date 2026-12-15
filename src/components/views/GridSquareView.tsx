import { memo, useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Star, Play, Sparkles, Check } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { Item } from "../../types";
import { cn } from "../../lib/utils";
import { hostOf, useTileMedia } from "../common/Tile";
import { groupCards } from "../../lib/group";
import GroupTile from "../common/GroupTile";
import { openContextMenu } from "../common/ContextMenu";
import { buildItemMenu } from "../../hooks/useItemMenu";
import { useStore } from "../../store";

const GAP = 10;
const PAD_X = 24;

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

export default function GridSquareView({
  items,
  selectedId,
  selectedIds,
  onSelect,
  onActivate,
  onThumbReady,
  onDragStartItem,
  groupBySource,
}: Props) {
  const cards = groupCards(items, groupBySource);
  const [containerW, setContainerW] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const tileSize = useStore((s) => s.tileSize);

  useEffect(() => {
    const onResize = () => {
      const el = containerRef.current;
      if (el) setContainerW(el.clientWidth);
    };
    onResize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const usable = Math.max(0, containerW - PAD_X * 2);
  const target = Math.max(80, tileSize - 40);
  const cols = Math.max(2, Math.round((usable + GAP) / (target + GAP)));
  const cellW = (usable - GAP * (cols - 1)) / cols;
  const rowHeight = cellW + GAP; // square tile + gap

  // Bucket cards into rows for virtualization. Each row is a fixed-height
  // strip with `cols` cells; the virtualizer only mounts visible rows.
  const rows = useMemo(() => {
    const out: typeof cards[] = [];
    for (let i = 0; i < cards.length; i += cols) {
      out.push(cards.slice(i, i + cols));
    }
    return out;
  }, [cards, cols]);

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => containerRef.current,
    estimateSize: () => rowHeight,
    overscan: 4,
  });

  return (
    <div
      ref={containerRef}
      className="h-full overflow-y-auto"
      style={{
        paddingLeft: PAD_X,
        paddingRight: PAD_X,
        paddingTop: 16,
        paddingBottom: 24,
      }}
    >
      <div
        style={{
          height: virtualizer.getTotalSize(),
          position: "relative",
          width: "100%",
        }}
      >
        {virtualizer.getVirtualItems().map((vrow) => {
          const row = rows[vrow.index];
          return (
            <div
              key={vrow.index}
              className="grid w-full"
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                right: 0,
                transform: `translateY(${vrow.start}px)`,
                gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
                gap: GAP,
                height: rowHeight - GAP,
              }}
            >
              {row.map((card) =>
                card.kind === "single" ? (
                  <Tile
                    key={card.key}
                    item={card.item}
                    selected={selectedIds.has(card.item.id)}
                    isAnchor={selectedId === card.item.id}
                    onClick={(e) => onSelect(card.item.id, e)}
                    onDoubleClick={() => onActivate(card.item.id)}
                    onThumbReady={onThumbReady}
                    onDragStartItem={onDragStartItem}
                  />
                ) : (
                  <GroupTile
                    key={card.key}
                    items={card.items}
                    selectedId={selectedId}
                    selectedIds={selectedIds}
                    onSelect={onSelect}
                    onActivate={onActivate}
                    onThumbReady={onThumbReady}
                    onDragStartItem={onDragStartItem}
                    aspect={1}
                    rounded="rounded-lg"
                  />
                ),
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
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
      initial={false}
      draggable
      onDragStart={(e) => onDragStartItem?.(item.id, e as unknown as React.DragEvent)}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      onContextMenu={(e) => openContextMenu(e, buildItemMenu(item))}
      transition={{ duration: 0.24, ease: [0.32, 0.72, 0, 1] }}
      style={{
        contentVisibility: "auto",
        contain: "layout paint size style",
      }}
      className={cn(
        "group relative aspect-square cursor-pointer overflow-hidden rounded-lg bg-[var(--panel-2-solid)]",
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
    >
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

      <div className="pointer-events-none absolute left-1.5 top-1.5 flex gap-1">
        {item.kind === "video" && (
          <span className="rounded-md bg-black/70 px-1 py-px text-[9px] font-semibold tracking-wide text-white backdrop-blur-sm">
            <Play size={8} className="-mt-0.5 mr-0.5 inline" />{t("tile.video")}
          </span>
        )}
        {item.kind === "gif" && (
          <span className="rounded-md bg-black/70 px-1 py-px text-[9px] font-semibold tracking-wide text-white backdrop-blur-sm">GIF</span>
        )}
      </div>

      <div className="pointer-events-none absolute right-1.5 top-1.5 flex flex-col items-end gap-1">
        {item.isFavorite && (
          <span className="grid size-5 place-items-center rounded-full bg-black/55 backdrop-blur-sm">
            <Star
              size={11}
              className="fill-yellow-400 text-yellow-400 drop-shadow-[0_1px_2px_rgba(0,0,0,0.4)]"
            />
          </span>
        )}
        {aiTagged && (
          <span
            className="grid size-5 place-items-center rounded-full bg-black/55 text-[var(--accent)] backdrop-blur-sm opacity-0 transition-opacity group-hover:opacity-100"
            title={`AI: ${item.aiTags.slice(0, 3).join(", ")}${item.aiTags.length > 3 ? "…" : ""}`}
          >
            <Sparkles size={10} />
          </span>
        )}
      </div>

      <AnimatePresence>
        {selected && (
          <motion.span
            initial={{ scale: 0.6, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.6, opacity: 0 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="pointer-events-none absolute bottom-2 right-2 grid size-6 place-items-center rounded-full bg-[var(--select)] text-white shadow-[0_0_0_3px_rgba(255,255,255,0.22),0_4px_14px_var(--select-glow)] ring-1 ring-white/40"
            aria-hidden
          >
            <Check size={12} strokeWidth={3} />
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
    <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/55 to-transparent px-2 pb-1.5 pt-6 opacity-0 transition group-hover:opacity-100">
      <div className="line-clamp-2 text-[10.5px] font-medium leading-snug text-white drop-shadow">
        {title ?? filename}
      </div>
      <div className="mt-0.5 flex items-center gap-1.5 text-[9px] uppercase tracking-wider text-white/70">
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
