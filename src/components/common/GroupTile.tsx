import { Star, Layers, Play } from "lucide-react";
import type { Item } from "../../types";
import { cn } from "../../lib/utils";
import { hostOf, useTileMedia } from "./Tile";

const VISIBLE_MAX = 4;

interface Props {
  items: Item[];
  selectedId: number | null;
  selectedIds?: Set<number>;
  onSelect: (id: number, e?: React.MouseEvent) => void;
  onActivate: (id: number) => void;
  onThumbReady: () => void;
  onDragStartItem?: (id: number, e: React.DragEvent) => void;
  /** Outer aspect ratio (height/width). 1 = square. */
  aspect?: number;
  rounded?: string;
}

export default function GroupTile({
  items,
  selectedId,
  selectedIds,
  onSelect,
  onActivate,
  onThumbReady,
  onDragStartItem,
  aspect = 1,
  rounded = "rounded-xl",
}: Props) {
  const visible = items.slice(0, VISIBLE_MAX);
  const extra = items.length - visible.length;
  const groupSelected = items.some((it) => it.id === selectedId);

  // Layout selection
  const n = visible.length;
  const cellClass = (i: number): string => {
    if (n === 2) return ""; // 2 columns, 1 row → handled by grid
    if (n === 3) return i === 0 ? "row-span-2" : ""; // 1 big left, 2 stacked right
    return ""; // 4 → 2x2
  };

  const gridClass =
    n === 2
      ? "grid-cols-2 grid-rows-1"
      : n === 3
        ? "grid-cols-2 grid-rows-2"
        : "grid-cols-2 grid-rows-2";

  // Lead item used for the hover caption (title/source/author)
  const lead = items[0];
  const filename = lead.filePath.split(/[\\/]/).pop() ?? "";
  const title = lead.sourceTitle?.trim();
  const author = lead.sourceAuthor?.trim();

  return (
    <div
      className={cn(
        "group relative cursor-pointer overflow-hidden bg-[var(--panel-2)]",
        rounded,
        "ring-1 ring-inset ring-white/[0.06]",
        "transition-[transform,box-shadow,ring] duration-200 ease-out",
        "hover:-translate-y-[3px] hover:scale-[1.012] hover:shadow-[0_18px_38px_-12px_rgba(0,0,0,0.55)] hover:ring-2 hover:ring-[var(--select-ring)]",
        groupSelected &&
          "ring-2 ring-[var(--select)] hover:ring-[var(--select)] shadow-[0_10px_30px_-8px_var(--select-glow)]",
      )}
      style={{ aspectRatio: `1 / ${aspect}` }}
    >
      <div className={cn("grid size-full gap-0.5", gridClass)}>
        {visible.map((it, i) => (
          <SubCell
            key={it.id}
            item={it}
            selected={selectedIds ? selectedIds.has(it.id) : selectedId === it.id}
            onClick={(e) => onSelect(it.id, e)}
            onDoubleClick={() => onActivate(it.id)}
            onThumbReady={onThumbReady}
            onDragStartItem={onDragStartItem}
            className={cellClass(i)}
            overlayCount={i === visible.length - 1 && extra > 0 ? extra : 0}
          />
        ))}
      </div>

      {/* Group badge — frosted pill with layer icon + tnum count */}
      <div className="pointer-events-none absolute left-2 top-2 inline-flex items-center gap-1 rounded-md bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-white backdrop-blur-sm">
        <Layers size={10} />
        <span className="tabular-nums">{items.length}</span>
      </div>

      {items.some((it) => it.isFavorite) && (
        <span className="pointer-events-none absolute right-2 top-2 grid size-6 place-items-center rounded-full bg-black/55 backdrop-blur-sm">
          <Star
            size={12}
            className="fill-yellow-400 text-yellow-400 drop-shadow-[0_1px_2px_rgba(0,0,0,0.4)]"
          />
        </span>
      )}

      {/* hover caption */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/55 to-transparent px-2.5 pb-2 pt-7 opacity-0 transition group-hover:opacity-100">
        {title ? (
          <div className="line-clamp-2 text-[11px] font-medium leading-snug text-white drop-shadow">
            {title}
          </div>
        ) : (
          <div className="line-clamp-1 text-[11px] font-medium leading-snug text-white/90 drop-shadow">
            {filename}
          </div>
        )}
        <div className="mt-0.5 flex items-center gap-1.5 text-[9.5px] uppercase tracking-wider text-white/70">
          {lead.sourceSite && (
            <span className="rounded bg-white/15 px-1 py-px font-semibold text-white/90">
              {lead.sourceSite}
            </span>
          )}
          {author && (
            <span className="truncate normal-case tracking-normal text-white/80">
              {author}
            </span>
          )}
          {!author && lead.sourceUrl && (
            <span className="truncate normal-case tracking-normal text-white/60">
              {hostOf(lead.sourceUrl)}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

function SubCell({
  item,
  selected,
  onClick,
  onDoubleClick,
  onThumbReady,
  onDragStartItem,
  className,
  overlayCount,
}: {
  item: Item;
  selected: boolean;
  onClick: (e: React.MouseEvent) => void;
  onDoubleClick: () => void;
  onThumbReady: () => void;
  onDragStartItem?: (id: number, e: React.DragEvent) => void;
  className?: string;
  overlayCount: number;
}) {
  const { thumbSrc, fileSrc, visible, ref, isVideo } = useTileMedia(item, onThumbReady);

  return (
    <div
      ref={ref}
      draggable
      onDragStart={(e) => {
        e.stopPropagation();
        onDragStartItem?.(item.id, e);
      }}
      onClick={(e) => {
        e.stopPropagation();
        onClick(e);
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onDoubleClick();
      }}
      className={cn(
        "relative cursor-pointer overflow-hidden bg-black/30 transition",
        "hover:brightness-110",
        selected && "outline outline-2 -outline-offset-2 outline-[var(--accent)]",
        className,
      )}
    >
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
      {item.kind === "video" && (
        <div className="pointer-events-none absolute right-1 top-1 grid size-5 place-items-center rounded-full bg-black/60 text-white">
          <Play size={9} />
        </div>
      )}
      {overlayCount > 0 && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center bg-black/55 text-white backdrop-blur-[1px]">
          <span className="rounded-full border border-white/20 bg-black/50 px-3 py-1 text-base font-semibold tabular-nums shadow-2xl">
            +{overlayCount}
          </span>
        </div>
      )}
    </div>
  );
}
