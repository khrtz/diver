import { useEffect, useMemo, useRef, useState } from "react";
import { memo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Calendar, Check, Sparkles, Star, Play } from "lucide-react";
import { useTileMedia } from "../common/Tile";
import { openContextMenu } from "../common/ContextMenu";
import { buildItemMenu } from "../../hooks/useItemMenu";
import type { Item } from "../../types";
import { cn } from "../../lib/utils";
import { spring } from "../../lib/motion";

interface Props {
  items: Item[];
  selectedId: number | null;
  selectedIds: Set<number>;
  onSelect: (id: number, e?: React.MouseEvent) => void;
  onActivate: (id: number) => void;
  onThumbReady: () => void;
  onDragStartItem: (id: number, e: React.DragEvent) => void;
}

interface Day {
  key: string;
  /** "2026-05-04" */
  iso: string;
  date: Date;
  items: Item[];
}
interface YearBucket {
  year: number;
  totalItems: number;
  days: Day[];
}

/* Apple Photos / Google Photos style temporal browser. Items are bucketed
 * by the day they were added. Year banners sit sticky at the top of the
 * viewport as the user scrolls; a left-rail mini-timeline lets them jump
 * between years instantly. */
export default function TimelineView({
  items,
  selectedId,
  selectedIds,
  onSelect,
  onActivate,
  onThumbReady,
  onDragStartItem,
}: Props) {
  const buckets = useMemo(() => bucketize(items), [items]);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [stickyYear, setStickyYear] = useState<number | null>(
    buckets[0]?.year ?? null,
  );

  // Track which year the user is reading. Each year section reports its
  // intersection; the topmost intersecting section wins. Cheap-enough at
  // a few dozen years.
  const yearRefs = useRef(new Map<number, HTMLElement>());
  useEffect(() => {
    const root = scrollRef.current;
    if (!root) return;
    const obs = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .map((e) => Number(e.target.getAttribute("data-year")))
          .sort((a, b) => b - a); // newest year that's visible
        if (visible.length > 0) setStickyYear(visible[0]);
      },
      { root, threshold: 0, rootMargin: "0px 0px -70% 0px" },
    );
    yearRefs.current.forEach((el) => obs.observe(el));
    return () => obs.disconnect();
  }, [buckets]);

  const jumpToYear = (year: number) => {
    const el = yearRefs.current.get(year);
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  if (items.length === 0) return null;

  return (
    <div className="relative flex h-full">
      {/* Left rail — mini-timeline of years. Click to jump. */}
      <div className="flex h-full shrink-0 flex-col items-stretch gap-0.5 border-r border-[var(--border)] bg-[var(--bg-1)]/50 px-2 py-3 text-[10.5px]">
        {buckets.map((b) => {
          const active = stickyYear === b.year;
          return (
            <button
              key={b.year}
              onClick={() => jumpToYear(b.year)}
              className={cn(
                "group/yr flex items-center gap-2 rounded px-2 py-1 text-left transition-colors",
                active
                  ? "bg-[var(--accent)]/15 text-[var(--accent)]"
                  : "text-[var(--text-dim)] hover:bg-white/[0.04] hover:text-[var(--text)]",
              )}
              title={`${b.year} 年 — ${b.totalItems} 件`}
            >
              <span className="font-bold tabular-nums">{b.year}</span>
              <span className="ml-auto rounded-full bg-white/[0.06] px-1.5 py-px text-[9.5px] tabular-nums tracking-normal text-[var(--text-muted)]">
                {b.totalItems}
              </span>
            </button>
          );
        })}
      </div>

      {/* Scroll body */}
      <div ref={scrollRef} className="relative flex-1 overflow-y-auto">
        {/* Floating year banner — fades to current year as user scrolls */}
        <AnimatePresence mode="wait">
          {stickyYear != null && (
            <motion.div
              key={stickyYear}
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={spring.gentle}
              className="pointer-events-none sticky top-3 z-20 mx-auto w-fit rounded-full border border-white/10 bg-[var(--panel-solid)]/80 px-3 py-1 text-[11.5px] font-semibold tabular-nums text-[var(--text)] shadow-lg backdrop-blur"
            >
              <Calendar size={11} className="-mt-0.5 mr-1.5 inline text-[var(--accent)]" />
              {stickyYear}
            </motion.div>
          )}
        </AnimatePresence>

        <div className="px-6 pb-12">
          {buckets.map((b) => (
            <section
              key={b.year}
              data-year={b.year}
              ref={(el) => {
                if (el) yearRefs.current.set(b.year, el);
                else yearRefs.current.delete(b.year);
              }}
              className="pt-8 first:pt-4"
            >
              <header className="mb-4 flex items-baseline gap-3">
                <h2 className="text-[26px] font-bold tracking-tight tabular-nums text-[var(--text)]">
                  {b.year}
                </h2>
                <span className="text-[11.5px] tabular-nums text-[var(--text-dim)]">
                  {b.totalItems} 件 / {b.days.length} 日
                </span>
              </header>
              <div className="space-y-6">
                {b.days.map((d) => (
                  <DaySection
                    key={d.key}
                    day={d}
                    selectedId={selectedId}
                    selectedIds={selectedIds}
                    onSelect={onSelect}
                    onActivate={onActivate}
                    onThumbReady={onThumbReady}
                    onDragStartItem={onDragStartItem}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

function DaySection({
  day,
  selectedId,
  selectedIds,
  onSelect,
  onActivate,
  onThumbReady,
  onDragStartItem,
}: {
  day: Day;
  selectedId: number | null;
  selectedIds: Set<number>;
  onSelect: (id: number, e?: React.MouseEvent) => void;
  onActivate: (id: number) => void;
  onThumbReady: () => void;
  onDragStartItem: (id: number, e: React.DragEvent) => void;
}) {
  const label = formatJaDate(day.date);
  return (
    <div>
      <div className="mb-2 flex items-baseline gap-2 text-[12px]">
        <span className="font-semibold text-[var(--text)]">{label}</span>
        <span className="text-[10.5px] tabular-nums text-[var(--text-muted)]">
          {day.items.length}
        </span>
        {day.items.length >= 12 && (
          <span className="rounded-full border border-[var(--accent)]/30 bg-[var(--accent)]/10 px-1.5 py-px text-[9.5px] uppercase tracking-wider text-[var(--accent)]">
            <Sparkles size={9} className="-mt-0.5 mr-0.5 inline" />
            ピーク
          </span>
        )}
      </div>
      <div
        className="grid auto-rows-[120px] gap-1.5"
        style={{ gridTemplateColumns: "repeat(auto-fill, minmax(120px, 1fr))" }}
      >
        {day.items.map((it) => (
          <TimelineTile
            key={it.id}
            item={it}
            selected={selectedIds.has(it.id)}
            isAnchor={selectedId === it.id}
            onClick={(e) => onSelect(it.id, e)}
            onDoubleClick={() => onActivate(it.id)}
            onThumbReady={onThumbReady}
            onDragStartItem={onDragStartItem}
          />
        ))}
      </div>
    </div>
  );
}

const TimelineTile = memo(TimelineTileImpl, (a, b) => {
  return (
    a.item === b.item &&
    a.selected === b.selected &&
    a.isAnchor === b.isAnchor
  );
});

function TimelineTileImpl({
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
  const { thumbSrc, fileSrc, visible, ref, isVideo } = useTileMedia(
    item,
    onThumbReady,
  );
  const hasMedia = visible && ((isVideo && fileSrc) || (!isVideo && thumbSrc));
  const aiTagged = item.aiTags.length > 0;

  return (
    <motion.div
      ref={ref}
      initial={false}
      draggable
      onDragStart={(e) =>
        onDragStartItem?.(item.id, e as unknown as React.DragEvent)
      }
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      onContextMenu={(e) => openContextMenu(e, buildItemMenu(item))}
      whileHover={selected || isAnchor ? undefined : { y: -2, scale: 1.012 }}
      transition={{ duration: 0.24, ease: [0.32, 0.72, 0, 1] }}
      style={{
        contentVisibility: "auto",
        contain: "layout paint size style",
      }}
      className={cn(
        "group relative cursor-pointer overflow-hidden rounded-lg bg-[var(--panel-2-solid)] ring-1 ring-inset ring-white/[0.06]",
        "transition-[box-shadow] duration-200 ease-out",
        !selected &&
          !isAnchor &&
          "hover:shadow-[0_14px_30px_-12px_rgba(0,0,0,0.55)] hover:ring-2 hover:ring-[var(--select-ring)]",
        selected &&
          "ring-2 ring-[var(--select)] shadow-[0_8px_22px_-8px_var(--select-glow)]",
        isAnchor &&
          "z-10 ring-[3px] ring-[var(--select)] shadow-[0_0_0_3px_var(--bg),0_0_0_5px_var(--select),0_0_28px_var(--select-glow)]",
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

      {item.kind === "video" && (
        <span className="pointer-events-none absolute left-1.5 top-1.5 rounded bg-black/70 px-1 py-px text-[8.5px] font-semibold tracking-wide text-white backdrop-blur-sm">
          <Play size={7} className="-mt-0.5 mr-px inline" />
        </span>
      )}

      <div className="pointer-events-none absolute right-1.5 top-1.5 flex flex-col items-end gap-1">
        {item.isFavorite && (
          <span className="grid size-5 place-items-center rounded-full bg-black/55 backdrop-blur-sm">
            <Star
              size={10}
              className="fill-yellow-400 text-yellow-400 drop-shadow-[0_1px_2px_rgba(0,0,0,0.4)]"
            />
          </span>
        )}
        {aiTagged && (
          <span className="grid size-5 place-items-center rounded-full bg-black/55 text-[var(--accent)] backdrop-blur-sm opacity-0 transition-opacity group-hover:opacity-100">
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
            className="pointer-events-none absolute bottom-1.5 right-1.5 grid size-5 place-items-center rounded-full bg-[var(--select)] text-white shadow-[0_0_0_2px_rgba(255,255,255,0.22),0_3px_10px_var(--select-glow)] ring-1 ring-white/40"
            aria-hidden
          >
            <Check size={10} strokeWidth={3} />
          </motion.span>
        )}
      </AnimatePresence>

      {/* Bottom hover caption (compact) */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-2 pb-1 pt-4 opacity-0 transition group-hover:opacity-100">
        <div className="line-clamp-1 text-[10px] font-medium leading-snug text-white drop-shadow">
          {item.sourceTitle?.trim() ||
            item.filePath.split(/[\\/]/).pop() ||
            ""}
        </div>
        {item.sourceSite && (
          <div className="mt-0.5 line-clamp-1 text-[9px] uppercase tracking-wider text-white/70">
            {item.sourceSite}
            {item.sourceAuthor && (
              <span className="ml-1.5 normal-case tracking-normal">
                · {item.sourceAuthor}
              </span>
            )}
          </div>
        )}
      </div>
    </motion.div>
  );
}

/* Bucket items by year and within each year by day. items are assumed
 * sorted newest-first by addedAt. */
function bucketize(items: Item[]): YearBucket[] {
  const byYear = new Map<number, Map<string, Day>>();
  for (const it of items) {
    const ts = parseAddedAt(it.addedAt);
    if (!ts) continue;
    const year = ts.getFullYear();
    const dayIso = formatIsoDay(ts);
    let yearMap = byYear.get(year);
    if (!yearMap) {
      yearMap = new Map();
      byYear.set(year, yearMap);
    }
    let day = yearMap.get(dayIso);
    if (!day) {
      day = { key: dayIso, iso: dayIso, date: stripTime(ts), items: [] };
      yearMap.set(dayIso, day);
    }
    day.items.push(it);
  }
  const out: YearBucket[] = [];
  const years = Array.from(byYear.keys()).sort((a, b) => b - a);
  for (const y of years) {
    const dayMap = byYear.get(y)!;
    const days = Array.from(dayMap.values()).sort((a, b) =>
      b.iso.localeCompare(a.iso),
    );
    let total = 0;
    for (const d of days) total += d.items.length;
    out.push({ year: y, totalItems: total, days });
  }
  return out;
}

function parseAddedAt(s: string | null | undefined): Date | null {
  if (!s) return null;
  const d = new Date(s);
  return Number.isFinite(d.getTime()) ? d : null;
}

function stripTime(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function formatIsoDay(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function formatJaDate(d: Date): string {
  const today = stripTime(new Date());
  const target = stripTime(d);
  const diff = (today.getTime() - target.getTime()) / 86400000;
  if (diff === 0) return "今日";
  if (diff === 1) return "昨日";
  if (diff < 7) {
    const wk = ["日", "月", "火", "水", "木", "金", "土"][d.getDay()];
    return `${Math.round(diff)} 日前 (${wk})`;
  }
  const m = String(d.getMonth() + 1);
  const day = String(d.getDate());
  return `${m} 月 ${day} 日`;
}

