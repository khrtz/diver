import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Star } from "lucide-react";
import type { Item } from "../../types";
import { fileSrcForItem } from "../../api";
import { cn } from "../../lib/utils";
import VideoPlayer from "../common/VideoPlayer";
import { useTileMedia } from "../common/Tile";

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

const STRIP_HEIGHT = 96;

export default function PreviewView({
  items,
  selectedId,
  onSelect,
  onActivate,
  onThumbReady,
  onDragStartItem,
}: Props) {
  const item =
    items.find((i) => i.id === selectedId) ?? items[0] ?? null;

  if (!item) {
    return (
      <div className="grid h-full place-items-center text-sm text-[var(--text-dim)]">
        画像なし
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="relative min-h-0 flex-1 overflow-hidden bg-[var(--bg-deep,#0a0a0c)]">
        <PreviewArea item={item} />
        <NavButtons
          items={items}
          selectedId={item.id}
          onSelect={(id) => onSelect(id)}
        />
      </div>
      <ThumbStrip
        items={items}
        selectedId={item.id}
        onSelect={onSelect}
        onActivate={onActivate}
        onThumbReady={onThumbReady}
        onDragStartItem={onDragStartItem}
      />
    </div>
  );
}

function PreviewArea({ item }: { item: Item }) {
  const [src, setSrc] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragStart = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const isVideo = item.kind === "video";

  useEffect(() => {
    let alive = true;
    setSrc(null);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    fileSrcForItem(item.id, "file").then((s) => {
      if (alive) setSrc(s);
    });
    return () => {
      alive = false;
    };
  }, [item.id]);

  const onWheel = (e: React.WheelEvent) => {
    if (isVideo) return;
    e.preventDefault();
    const factor = -e.deltaY > 0 ? 1.1 : 0.9;
    setZoom((z) => Math.max(0.1, Math.min(8, z * factor)));
  };
  const onMouseDown = (e: React.MouseEvent) => {
    if (zoom === 1 || isVideo) return;
    setDragging(true);
    dragStart.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
  };
  const onMouseMove = (e: React.MouseEvent) => {
    if (!dragging || !dragStart.current) return;
    setPan({
      x: dragStart.current.px + (e.clientX - dragStart.current.x),
      y: dragStart.current.py + (e.clientY - dragStart.current.y),
    });
  };
  const onMouseUp = () => setDragging(false);
  const onDoubleClick = () => {
    if (isVideo) return;
    if (zoom === 1) setZoom(2);
    else {
      setZoom(1);
      setPan({ x: 0, y: 0 });
    }
  };

  if (!src) {
    return (
      <div className="absolute inset-0 grid place-items-center text-xs text-[var(--text-dim)]">
        …
      </div>
    );
  }

  if (isVideo) {
    return (
      <div className="absolute inset-0">
        <VideoPlayer src={src} itemKey={item.id} fill autoPlay />
      </div>
    );
  }

  return (
    <div
      onWheel={onWheel}
      onMouseDown={onMouseDown}
      onMouseMove={onMouseMove}
      onMouseUp={onMouseUp}
      onMouseLeave={onMouseUp}
      onDoubleClick={onDoubleClick}
      className={cn(
        "absolute inset-0 flex select-none items-center justify-center overflow-hidden",
        zoom > 1 ? (dragging ? "cursor-grabbing" : "cursor-grab") : "cursor-zoom-in",
      )}
    >
      <img
        src={src}
        alt=""
        draggable={false}
        className="max-h-full max-w-full object-contain"
        style={{
          transform:
            zoom === 1 && pan.x === 0 && pan.y === 0
              ? undefined
              : `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          transformOrigin: "center center",
          transition: dragging ? "none" : "transform 0.12s ease-out",
        }}
      />
    </div>
  );
}

function NavButtons({
  items,
  selectedId,
  onSelect,
}: {
  items: Item[];
  selectedId: number;
  onSelect: (id: number) => void;
}) {
  const idx = items.findIndex((i) => i.id === selectedId);
  if (items.length <= 1) return null;
  const prev = items[idx - 1];
  const next = items[idx + 1];
  return (
    <>
      {prev && (
        <button
          onClick={() => onSelect(prev.id)}
          className="absolute left-3 top-1/2 z-10 -translate-y-1/2 rounded-full bg-black/55 p-2 text-white/85 backdrop-blur hover:bg-black/80"
          title="前 (←)"
        >
          <ChevronLeft size={20} />
        </button>
      )}
      {next && (
        <button
          onClick={() => onSelect(next.id)}
          className="absolute right-3 top-1/2 z-10 -translate-y-1/2 rounded-full bg-black/55 p-2 text-white/85 backdrop-blur hover:bg-black/80"
          title="次 (→)"
        >
          <ChevronRight size={20} />
        </button>
      )}
    </>
  );
}

function ThumbStrip({
  items,
  selectedId,
  onSelect,
  onActivate,
  onThumbReady,
  onDragStartItem,
}: {
  items: Item[];
  selectedId: number;
  onSelect: (id: number, e?: React.MouseEvent) => void;
  onActivate: (id: number) => void;
  onThumbReady: () => void;
  onDragStartItem: (id: number, e: React.DragEvent) => void;
}) {
  const stripRef = useRef<HTMLDivElement | null>(null);

  // Auto-scroll to keep selected tile visible.
  useEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;
    const el = strip.querySelector<HTMLElement>(`[data-id="${selectedId}"]`);
    if (el) el.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
  }, [selectedId]);

  return (
    <div
      ref={stripRef}
      className="flex shrink-0 items-center gap-2 overflow-x-auto overflow-y-hidden border-t border-[var(--border)] bg-[var(--panel)] px-3 py-2"
      style={{ height: STRIP_HEIGHT }}
    >
      {items.map((it) => (
        <StripTile
          key={it.id}
          item={it}
          active={it.id === selectedId}
          onSelect={onSelect}
          onActivate={onActivate}
          onThumbReady={onThumbReady}
          onDragStartItem={onDragStartItem}
        />
      ))}
    </div>
  );
}

function StripTile({
  item,
  active,
  onSelect,
  onActivate,
  onThumbReady,
  onDragStartItem,
}: {
  item: Item;
  active: boolean;
  onSelect: (id: number, e?: React.MouseEvent) => void;
  onActivate: (id: number) => void;
  onThumbReady: () => void;
  onDragStartItem: (id: number, e: React.DragEvent) => void;
}) {
  const { thumbSrc, ref, isVideo } = useTileMedia(item, onThumbReady);
  return (
    <div
      ref={ref}
      data-id={item.id}
      onClick={(e) => onSelect(item.id, e)}
      onDoubleClick={() => onActivate(item.id)}
      draggable
      onDragStart={(e) => onDragStartItem(item.id, e)}
      className={cn(
        "group relative h-full shrink-0 cursor-pointer overflow-hidden rounded-md border bg-[var(--panel-2)] transition",
        active
          ? "border-[var(--select)] ring-1 ring-[var(--select)]"
          : "border-transparent hover:border-white/15",
      )}
      style={{ aspectRatio: aspectFor(item) }}
      title={item.sourceTitle ?? ""}
    >
      {thumbSrc ? (
        <img
          src={thumbSrc}
          alt=""
          draggable={false}
          className={cn(
            "block h-full w-full object-cover",
            active ? "" : "opacity-85 group-hover:opacity-100",
          )}
        />
      ) : (
        <div className="h-full w-full bg-[var(--panel-2)]" />
      )}
      {isVideo && (
        <span className="absolute bottom-1 right-1 rounded bg-black/60 px-1 py-[1px] text-[9px] font-medium uppercase tracking-wider text-white">
          ▶
        </span>
      )}
      {item.isFavorite && (
        <Star
          size={11}
          className="absolute left-1 top-1 fill-yellow-400 text-yellow-400 drop-shadow"
        />
      )}
    </div>
  );
}

function aspectFor(item: Item): number {
  if (item.width && item.height && item.width > 0 && item.height > 0) {
    return item.width / item.height;
  }
  return 1;
}
