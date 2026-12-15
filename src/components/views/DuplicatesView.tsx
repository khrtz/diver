import { useEffect, useMemo, useRef, useState } from "react";
import { Star, Play, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Item } from "../../types";
import { cn } from "../../lib/utils";
import { useTileMedia } from "../common/Tile";
import { useStore } from "../../store";
import { api } from "../../api";

interface Props {
  items: Item[];
  selectedId: number | null;
  selectedIds: Set<number>;
  onSelect: (id: number, e?: React.MouseEvent) => void;
  onActivate: (id: number) => void;
  onThumbReady: () => void;
  onDragStartItem: (id: number, e: React.DragEvent) => void;
}

export default function DuplicatesView({
  items,
  selectedId,
  selectedIds,
  onSelect,
  onActivate,
  onThumbReady,
  onDragStartItem,
}: Props) {
  const { t } = useTranslation();
  const groups = useStore((s) => s.duplicateGroups);
  const refreshItems = useStore((s) => s.refreshItems);

  const itemsById = useMemo(() => {
    const m = new Map<number, Item>();
    for (const i of items) m.set(i.id, i);
    return m;
  }, [items]);

  const renderedGroups = useMemo(() => {
    return groups
      .map((g) => g.itemIds.map((id) => itemsById.get(id)).filter(Boolean) as Item[])
      .filter((arr) => arr.length > 1);
  }, [groups, itemsById]);

  const onDeleteOthers = async (keepId: number, group: Item[]) => {
    const others = group.filter((i) => i.id !== keepId);
    if (others.length === 0) return;
    const { askConfirm } = await import("../common/Dialog");
    if (
      !(await askConfirm({
        title: t("duplicates.confirmDeleteOthers", { count: others.length }),
        danger: true,
        confirmLabel: t("common.delete", { defaultValue: "削除" }),
      }))
    ) {
      return;
    }
    await Promise.all(others.map((it) => api.deleteItem(it.id)));
    await refreshItems();
  };

  if (renderedGroups.length === 0) {
    return (
      <div className="grid h-full place-items-center px-8 text-center">
        <div>
          <div className="text-base font-medium text-white">
            {t("duplicates.noneTitle")}
          </div>
          <div className="mt-1 text-sm text-[var(--text-dim)]">
            {t("duplicates.noneDesc")}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto px-6 py-4">
      <div className="mb-3 text-[12px] text-[var(--text-dim)]">
        {t("duplicates.summary", {
          groups: renderedGroups.length,
          total: renderedGroups.reduce((a, g) => a + g.length, 0),
        })}
      </div>
      <div className="space-y-5">
        {renderedGroups.map((group, gi) => (
          <div
            key={gi}
            className="rounded-xl border border-[var(--border)] bg-[var(--panel-2-solid)]/40 p-3"
          >
            <div className="mb-2 flex items-center justify-between">
              <div className="text-[12px] text-[var(--text-dim)]">
                {t("duplicates.groupHeader", { index: gi + 1, count: group.length })}
              </div>
            </div>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2">
              {group.map((item) => (
                <DupTile
                  key={item.id}
                  item={item}
                  selected={selectedIds.has(item.id)}
                  isAnchor={selectedId === item.id}
                  onClick={(e) => onSelect(item.id, e)}
                  onDoubleClick={() => onActivate(item.id)}
                  onThumbReady={onThumbReady}
                  onDragStartItem={onDragStartItem}
                  onKeepThis={() => onDeleteOthers(item.id, group)}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function DupTile({
  item,
  selected,
  isAnchor,
  onClick,
  onDoubleClick,
  onThumbReady,
  onDragStartItem,
  onKeepThis,
}: {
  item: Item;
  selected: boolean;
  isAnchor: boolean;
  onClick: (e: React.MouseEvent) => void;
  onDoubleClick: () => void;
  onThumbReady: () => void;
  onDragStartItem: (id: number, e: React.DragEvent) => void;
  onKeepThis: () => void;
}) {
  const { t } = useTranslation();
  const { thumbSrc, fileSrc, visible, ref, isVideo } = useTileMedia(
    item,
    onThumbReady,
  );
  const [hover, setHover] = useState(false);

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

  const sizeKb = Math.round(item.sizeBytes / 1024);
  const dim = item.width && item.height ? `${item.width}×${item.height}` : "";

  return (
    <div
      ref={ref}
      draggable
      onDragStart={(e) => onDragStartItem(item.id, e)}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      className={cn(
        "group relative aspect-square cursor-pointer overflow-hidden rounded-lg bg-[var(--panel-2-solid)] ring-1 ring-inset ring-white/[0.06] transition",
        selected && "ring-2 ring-[var(--select)]",
        isAnchor && "ring-[3px] ring-[var(--select)]",
      )}
    >
      {visible && isVideo && fileSrc && (
        <video
          src={fileSrc}
          muted
          loop
          playsInline
          poster={thumbSrc ?? undefined}
          draggable={false}
          className="pointer-events-none size-full object-cover"
        />
      )}
      {visible && thumbSrc && !fileSrc && (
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
          <span className="rounded bg-black/70 px-1 py-px text-[9px] font-medium text-white">
            <Play size={8} className="-mt-0.5 mr-0.5 inline" />{t("tile.video")}
          </span>
        )}
      </div>
      {item.isFavorite && (
        <Star
          size={12}
          className="pointer-events-none absolute right-1.5 top-1.5 fill-yellow-400 text-yellow-400 drop-shadow"
        />
      )}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-2 pb-1.5 pt-6 text-[9.5px] text-white/85">
        {dim} ・ {sizeKb} KB
      </div>
      {hover && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            onKeepThis();
          }}
          className="absolute right-1 top-1 rounded-md bg-black/70 px-1.5 py-0.5 text-[10px] font-medium text-white ring-1 ring-white/20 hover:bg-[var(--danger)] hover:ring-[var(--danger)]"
          title={t("duplicates.keepThisTip")}
        >
          <Trash2 size={10} className="mr-0.5 inline" />
          {t("duplicates.keepThis")}
        </button>
      )}
    </div>
  );
}
