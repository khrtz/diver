import { memo, useRef } from "react";
import { Star, Play, ExternalLink, Layers } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useTranslation } from "react-i18next";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { Item } from "../../types";
import { cn, formatBytes, formatDate } from "../../lib/utils";
import { hostOf, useTileMedia } from "../common/Tile";
import { groupCards } from "../../lib/group";
import { openContextMenu } from "../common/ContextMenu";
import { buildItemMenu } from "../../hooks/useItemMenu";

const ROW_HEIGHT = 80; // 64px thumb + 8px padding × 2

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

export default function ListView({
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
  const parentRef = useRef<HTMLDivElement | null>(null);

  // Fixed-height row virtualization. With tens of thousands of cards only the
  // ~20 visible rows + small overscan render — DOM stays tiny.
  const virtualizer = useVirtualizer({
    count: cards.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => ROW_HEIGHT + 6, // include row gap
    overscan: 8,
  });

  return (
    <div ref={parentRef} className="h-full overflow-y-auto px-4 py-3">
      <div
        style={{ height: virtualizer.getTotalSize(), position: "relative" }}
      >
        {virtualizer.getVirtualItems().map((vrow) => {
          const card = cards[vrow.index];
          return (
            <div
              key={card.key}
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                right: 0,
                transform: `translateY(${vrow.start}px)`,
              }}
            >
              {card.kind === "single" ? (
                <Row
                  item={card.item}
                  selected={selectedIds.has(card.item.id)}
                  onClick={(e) => onSelect(card.item.id, e)}
                  onDoubleClick={() => onActivate(card.item.id)}
                  onThumbReady={onThumbReady}
                  onDragStartItem={onDragStartItem}
                />
              ) : (
                <GroupRow
                  items={card.items}
                  selectedId={selectedId}
                  selectedIds={selectedIds}
                  onSelect={onSelect}
                  onActivate={onActivate}
                  onThumbReady={onThumbReady}
                  onDragStartItem={onDragStartItem}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

interface RowProps {
  item: Item;
  selected: boolean;
  onClick: (e: React.MouseEvent) => void;
  onDoubleClick: () => void;
  onThumbReady: () => void;
  onDragStartItem?: (id: number, e: React.DragEvent) => void;
}

const Row = memo(RowImpl, (a, b) => {
  return a.item === b.item && a.selected === b.selected;
});

function RowImpl({
  item,
  selected,
  onClick,
  onDoubleClick,
  onThumbReady,
  onDragStartItem,
}: RowProps) {
  const { t } = useTranslation();
  const { thumbSrc, fileSrc, visible, ref, isVideo } = useTileMedia(item, onThumbReady);

  const hasMedia = visible && ((isVideo && fileSrc) || (!isVideo && thumbSrc));

  return (
    <div
      ref={ref}
      draggable
      onDragStart={(e) => onDragStartItem?.(item.id, e)}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      onContextMenu={(e) => openContextMenu(e, buildItemMenu(item))}
      className={cn(
        "group relative flex cursor-pointer items-center gap-3 rounded-lg border border-transparent p-2 transition-colors",
        "hover:bg-white/[0.04]",
        selected && "bg-[var(--accent)]/[0.08]",
      )}
    >
      {selected && (
        <span
          className="absolute left-0 top-2 h-[calc(100%-16px)] w-[2px] rounded-r-full bg-[var(--accent)] shadow-[0_0_8px_var(--accent-glow)]"
          aria-hidden
        />
      )}
      <div className="relative h-16 w-24 shrink-0 overflow-hidden rounded-md bg-black">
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
        {item.kind === "video" && (
          <span className="absolute left-1 top-1 rounded-md bg-black/70 px-1 py-px text-[8.5px] font-semibold tracking-wide text-white backdrop-blur-sm">
            <Play size={7} className="-mt-0.5 mr-px inline" />{t("tile.video")}
          </span>
        )}
        {item.kind === "gif" && (
          <span className="absolute left-1 top-1 rounded-md bg-black/70 px-1 py-px text-[8.5px] font-semibold tracking-wide text-white backdrop-blur-sm">
            GIF
          </span>
        )}
      </div>

      <RowBody item={item} />
    </div>
  );
}

function GroupRow({
  items,
  selectedId,
  selectedIds,
  onSelect,
  onActivate,
  onThumbReady,
  onDragStartItem,
}: {
  items: Item[];
  selectedId: number | null;
  selectedIds: Set<number>;
  onSelect: (id: number, e?: React.MouseEvent) => void;
  onActivate: (id: number) => void;
  onThumbReady: () => void;
  onDragStartItem?: (id: number, e: React.DragEvent) => void;
}) {
  void selectedIds;
  const lead = items[0];
  const visible = items.slice(0, 4);
  const extra = items.length - visible.length;
  const groupSelected = items.some((it) => it.id === selectedId);

  return (
    <div
      draggable
      onDragStart={(e) => onDragStartItem?.(lead.id, e)}
      onClick={(e) => onSelect(lead.id, e)}
      onDoubleClick={() => onActivate(lead.id)}
      className={cn(
        "group relative flex cursor-pointer items-center gap-3 rounded-lg border border-transparent p-2 transition-colors",
        "hover:bg-white/[0.04]",
        groupSelected && "bg-[var(--accent)]/[0.08]",
      )}
    >
      {groupSelected && (
        <span
          className="absolute left-0 top-2 h-[calc(100%-16px)] w-[2px] rounded-r-full bg-[var(--accent)] shadow-[0_0_8px_var(--accent-glow)]"
          aria-hidden
        />
      )}
      <div className="relative h-16 w-24 shrink-0 overflow-hidden rounded-md bg-black">
        <div
          className={cn(
            "grid size-full gap-px",
            visible.length === 2
              ? "grid-cols-2 grid-rows-1"
              : "grid-cols-2 grid-rows-2",
          )}
        >
          {visible.map((it, i) => (
            <MiniCell
              key={it.id}
              item={it}
              selected={selectedId === it.id}
              onClick={() => onSelect(it.id)}
              onDoubleClick={() => onActivate(it.id)}
              onThumbReady={onThumbReady}
              spanRow={visible.length === 3 && i === 0}
              overlay={i === visible.length - 1 && extra > 0 ? extra : 0}
            />
          ))}
        </div>
        <span className="absolute left-1 top-1 inline-flex items-center gap-0.5 rounded-md bg-black/75 px-1 py-px text-[8.5px] font-semibold tracking-wide text-white backdrop-blur-sm">
          <Layers size={8} /> <span className="tabular-nums">{items.length}</span>
        </span>
      </div>

      <RowBody item={lead} groupSize={items.length} />
    </div>
  );
}

function MiniCell({
  item,
  selected,
  onClick,
  onDoubleClick,
  onThumbReady,
  spanRow,
  overlay,
}: {
  item: Item;
  selected: boolean;
  onClick: () => void;
  onDoubleClick: () => void;
  onThumbReady: () => void;
  spanRow: boolean;
  overlay: number;
}) {
  const { thumbSrc, fileSrc, visible, ref, isVideo } = useTileMedia(item, onThumbReady);
  return (
    <div
      ref={ref}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onDoubleClick();
      }}
      className={cn(
        "relative cursor-pointer overflow-hidden bg-black/50 transition hover:brightness-110",
        spanRow && "row-span-2",
        selected && "outline outline-2 -outline-offset-2 outline-[var(--accent)]",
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
          className="size-full object-cover"
        />
      )}
      {visible && !isVideo && thumbSrc && (
        <img src={thumbSrc} alt="" className="size-full object-cover" loading="lazy" decoding="async" />
      )}
      {overlay > 0 && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center bg-black/55 text-white">
          <span className="text-[11px] font-semibold">+{overlay}</span>
        </div>
      )}
    </div>
  );
}

function RowBody({ item, groupSize }: { item: Item; groupSize?: number }) {
  const { t } = useTranslation();
  return (
    <div className="min-w-0 flex-1">
      <div className="flex items-center gap-1.5">
        <div
          className="min-w-0 flex-1 truncate text-sm font-medium text-white"
          title={item.sourceTitle ?? ""}
        >
          {item.sourceTitle?.trim() || (item.filePath.split(/[\\/]/).pop() ?? "")}
        </div>
        {groupSize && groupSize > 1 && (
          <span className="shrink-0 rounded bg-white/8 px-1.5 py-px text-[10px] font-medium text-white/80">
            {groupSize} {t("tile.imagesCountSuffix")}
          </span>
        )}
        {item.isFavorite && (
          <Star size={12} className="shrink-0 fill-yellow-400 text-yellow-400" />
        )}
      </div>
      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--text-dim)]">
        {item.sourceSite && (
          <span className="rounded bg-white/8 px-1.5 py-px text-[10px] font-medium uppercase tracking-wide text-white/80">
            {item.sourceSite}
          </span>
        )}
        {item.sourceAuthor && <span className="truncate">{item.sourceAuthor}</span>}
        {item.width && item.height && (
          <span className="tabular-nums">
            {item.width}×{item.height}
          </span>
        )}
        <span>{formatBytes(item.sizeBytes)}</span>
        <span>{formatDate(item.addedAt)}</span>
        {item.tags.length > 0 && (
          <span className="truncate">
            {item.tags.slice(0, 4).map((t) => `#${t}`).join(" ")}
          </span>
        )}
      </div>
      {item.sourceUrl && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            openUrl(item.sourceUrl!);
          }}
          className="mt-1 inline-flex max-w-full items-center gap-1 truncate rounded text-[10.5px] text-[var(--text-dim)] hover:text-[var(--accent)]"
          title={item.sourceUrl}
        >
          <ExternalLink size={10} className="shrink-0" />
          <span className="truncate">{hostOf(item.sourceUrl)}</span>
        </button>
      )}
    </div>
  );
}
