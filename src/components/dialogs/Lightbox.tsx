import React, { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  X,
  ChevronLeft,
  ChevronRight,
  Star,
  ExternalLink,
  Maximize2,
  Minimize2,
  ZoomIn,
  ZoomOut,
  Trash2,
  PanelRightClose,
  PanelRightOpen,
  Sparkles,
  User as UserIcon,
  Globe,
} from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useTranslation } from "react-i18next";
import { useStore } from "../../store";
import { api, fileSrcForItem } from "../../api";
import { formatBytes, formatDate, cn } from "../../lib/utils";
import VideoPlayer from "../common/VideoPlayer";
import { spring } from "../../lib/motion";
import type { Item } from "../../types";

const ZOOM_MIN = 0.1;
const ZOOM_MAX = 8;

export default function Lightbox() {
  const { t } = useTranslation();
  const open = useStore((s) => s.lightboxOpen);
  const close = useStore((s) => s.closeLightbox);
  const item = useStore((s) => s.selected);
  const items = useStore((s) => s.items);
  const selectAdjacent = useStore((s) => s.selectAdjacent);
  const refreshItems = useStore((s) => s.refreshItems);
  const refreshSidebar = useStore((s) => s.refreshSidebar);
  const select = useStore((s) => s.select);
  const setView = useStore((s) => s.setView);

  const [src, setSrc] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [metaOpen, setMetaOpen] = useState(false);
  const dragStart = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!item) return;
    setZoom(1);
    setPan({ x: 0, y: 0 });
    fileSrcForItem(item.id, "file").then(setSrc);
  }, [item?.id, item?.filePath]);

  useEffect(() => {
    if (!open) return;
    const onKey = async (e: KeyboardEvent) => {
      if (e.target && (e.target as HTMLElement).tagName === "INPUT") return;
      if (e.key === "Escape") {
        e.preventDefault();
        close();
      } else if (e.key === "ArrowRight" || e.key === "j" || e.key === "J") {
        e.preventDefault();
        await selectAdjacent(1);
      } else if (e.key === "ArrowLeft" || e.key === "k" || e.key === "K") {
        e.preventDefault();
        await selectAdjacent(-1);
      } else if (e.key === "f" || e.key === "F") {
        e.preventDefault();
        if (item) {
          await api.setItemFavorite(item.id, !item.isFavorite);
          await Promise.all([refreshSidebar(), refreshItems()]);
          await select(item.id);
        }
      } else if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        setZoom((z) => Math.min(ZOOM_MAX, z * 1.25));
      } else if (e.key === "-") {
        e.preventDefault();
        setZoom((z) => Math.max(ZOOM_MIN, z / 1.25));
      } else if (e.key === "0") {
        e.preventDefault();
        setZoom(1);
        setPan({ x: 0, y: 0 });
      } else if (e.key === "i" || e.key === "I") {
        e.preventDefault();
        setMetaOpen((v) => !v);
      } else if (e.key === "Delete" && item) {
        e.preventDefault();
        await api.deleteItem(item.id);
        await Promise.all([refreshSidebar(), refreshItems()]);
        // Move to next item if any remain; otherwise close.
        const next = useStore.getState().items;
        if (next.length === 0) close();
        else await selectAdjacent(1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close, selectAdjacent, item, refreshSidebar, refreshItems, select]);

  const onWheel = (e: React.WheelEvent) => {
    if (!item || item.kind === "video") return;
    e.preventDefault();
    const factor = -e.deltaY > 0 ? 1.1 : 0.9;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const cx = e.clientX - rect.left - rect.width / 2;
    const cy = e.clientY - rect.top - rect.height / 2;
    setZoom((z) => {
      const next = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, z * factor));
      const ratio = next / z;
      // Keep the point under the cursor stationary as we zoom in/out.
      setPan((p) => ({
        x: cx - (cx - p.x) * ratio,
        y: cy - (cy - p.y) * ratio,
      }));
      return next;
    });
  };

  const onMouseDown = (e: React.MouseEvent) => {
    if (zoom === 1) return;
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

  const toggleZoom = () => {
    if (zoom === 1) {
      setZoom(2);
    } else {
      setZoom(1);
      setPan({ x: 0, y: 0 });
    }
  };

  if (!item) return null;

  const isVideo = item.kind === "video";
  const idx = items.findIndex((i) => i.id === item.id);

  const filterByAuthor = () => {
    if (!item.sourceAuthor) return;
    setView({ kind: "author", name: item.sourceAuthor });
    close();
  };
  const filterBySite = () => {
    if (!item.sourceSite) return;
    setView({ kind: "source", site: item.sourceSite });
    close();
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0, backdropFilter: "blur(0px)" }}
          animate={{ opacity: 1, backdropFilter: "blur(14px)" }}
          exit={{ opacity: 0, backdropFilter: "blur(0px)" }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          onClick={(e) => {
            // Click on the backdrop (anywhere outside the image / chrome)
            // dismisses the lightbox. e.currentTarget is this motion.div;
            // inner buttons / image / video stop propagation, so a real
            // background click is the only one that lands here.
            if (e.target === e.currentTarget) close();
          }}
          className="fixed inset-0 z-50 flex flex-col bg-black/72"
        >
          {/* Top bar — gradient ensures legibility against bright images. */}
          <div className="relative flex shrink-0 items-center gap-3 px-4 py-3 bg-gradient-to-b from-black/55 to-transparent">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 text-sm">
                <span className="truncate font-medium text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]">
                  {item.sourceTitle ?? item.filePath.split("/").pop()}
                </span>
                {item.isFavorite && (
                  <Star size={12} className="shrink-0 fill-yellow-400 text-yellow-400" />
                )}
              </div>
              <div className="mt-0.5 flex items-center gap-2.5 text-[11px] text-white/65">
                {idx >= 0 && (
                  <span className="tabular-nums">
                    {idx + 1} / {items.length}
                  </span>
                )}
                {item.sourceSite && (
                  <button
                    onClick={filterBySite}
                    title={t("lightbox.filterBySite", { defaultValue: "このサイトで絞り込む" })}
                    className="uppercase tracking-wide hover:text-[var(--accent)] hover:underline"
                  >
                    {item.sourceSite}
                  </button>
                )}
                {item.sourceAuthor && (
                  <button
                    onClick={filterByAuthor}
                    title={t("lightbox.filterByAuthor", { defaultValue: "この作者で絞り込む" })}
                    className="hover:text-[var(--accent)] hover:underline"
                  >
                    {item.sourceAuthor}
                  </button>
                )}
                {item.width && item.height && (
                  <span className="tabular-nums">
                    {item.width}×{item.height}
                  </span>
                )}
                <span className="tabular-nums">{formatBytes(item.sizeBytes)}</span>
                <span>{formatDate(item.addedAt)}</span>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button
                onClick={async () => {
                  await api.setItemFavorite(item.id, !item.isFavorite);
                  await Promise.all([refreshSidebar(), refreshItems()]);
                  await select(item.id);
                }}
                className={cn(
                  "rounded-md border px-2 py-1 text-xs transition",
                  item.isFavorite
                    ? "border-yellow-400/40 bg-yellow-400/15 text-yellow-300"
                    : "border-white/10 bg-white/5 text-white/80 hover:bg-white/10",
                )}
                title={t("lightbox.favorite", { defaultValue: "お気に入り (F)" })}
              >
                <Star size={13} className={item.isFavorite ? "fill-yellow-400" : ""} />
              </button>
              <button
                onClick={async () => {
                  const { askConfirm } = await import("../common/Dialog");
                  if (
                    !(await askConfirm({
                      title: t("detail.confirmDelete"),
                      danger: true,
                      confirmLabel: t("common.delete", {
                        defaultValue: "削除",
                      }),
                    }))
                  )
                    return;
                  await api.deleteItem(item.id);
                  await Promise.all([refreshSidebar(), refreshItems()]);
                  const next = useStore.getState().items;
                  if (next.length === 0) close();
                  else await selectAdjacent(1);
                }}
                className="rounded-md border border-white/10 bg-white/5 px-2 py-1 text-xs text-white/80 transition hover:border-[var(--danger)]/50 hover:bg-[var(--danger)]/10 hover:text-[var(--danger)]"
                title={t("lightbox.delete", { defaultValue: "ゴミ箱へ (Del)" })}
              >
                <Trash2 size={13} />
              </button>
              {item.sourceUrl && (
                <button
                  onClick={() => openUrl(item.sourceUrl!)}
                  className="rounded-md border border-white/10 bg-white/5 px-2 py-1 text-xs text-white/80 hover:bg-white/10"
                  title={t("lightbox.openSource")}
                >
                  <ExternalLink size={13} />
                </button>
              )}
              <button
                onClick={() => setMetaOpen((v) => !v)}
                className={cn(
                  "rounded-md border px-2 py-1 text-xs transition",
                  metaOpen
                    ? "border-[var(--accent)]/40 bg-[var(--accent)]/15 text-[var(--accent)]"
                    : "border-white/10 bg-white/5 text-white/80 hover:bg-white/10",
                )}
                title={t("lightbox.toggleInfo", { defaultValue: "情報パネル (I)" })}
              >
                {metaOpen ? <PanelRightClose size={13} /> : <PanelRightOpen size={13} />}
              </button>
              <button
                onClick={close}
                className="rounded-md border border-white/10 bg-white/5 p-1.5 text-white/80 hover:bg-white/10"
                title={t("lightbox.close")}
              >
                <X size={16} />
              </button>
            </div>
          </div>

          {/* main row: image area + slide-in side meta panel */}
          <div className="flex min-h-0 flex-1">
          <div
            ref={containerRef}
            onWheel={onWheel}
            onMouseDown={onMouseDown}
            onMouseMove={onMouseMove}
            onMouseUp={onMouseUp}
            onMouseLeave={onMouseUp}
            onClick={(e) => {
              // Click on the empty area around the image (not on the image,
              // nav arrows, or video) closes the lightbox.
              if (e.target === e.currentTarget && !dragging && zoom === 1) {
                close();
              }
            }}
            className={cn(
              "relative flex flex-1 select-none items-center justify-center overflow-hidden",
              zoom > 1 ? (dragging ? "cursor-grabbing" : "cursor-grab") : "cursor-zoom-in",
              isVideo && "cursor-default",
            )}
          >
            {/* nav arrows */}
            {items.length > 1 && (
              <>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    void selectAdjacent(-1);
                  }}
                  className="absolute left-3 top-1/2 z-10 -translate-y-1/2 rounded-full bg-black/60 p-2 text-white/80 backdrop-blur hover:bg-black/80 hover:text-white"
                  title={t("lightbox.prev")}
                >
                  <ChevronLeft size={20} />
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    void selectAdjacent(1);
                  }}
                  className="absolute right-3 top-1/2 z-10 -translate-y-1/2 rounded-full bg-black/60 p-2 text-white/80 backdrop-blur hover:bg-black/80 hover:text-white"
                  title={t("lightbox.next")}
                >
                  <ChevronRight size={20} />
                </button>
              </>
            )}

            {src &&
              (isVideo ? (
                <div
                  key={item.id}
                  className="absolute inset-0"
                >
                  <VideoPlayer src={src} itemKey={item.id} fill />
                </div>
              ) : (
                <motion.img
                  key={item.id}
                  src={src}
                  alt=""
                  draggable={false}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: 0.15 }}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!dragging) toggleZoom();
                  }}
                  className="max-h-full max-w-full object-contain transition-transform"
                  style={{
                    transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                    transformOrigin: "center center",
                  }}
                />
              ))}
          </div>

          {/* slide-in meta panel */}
          <AnimatePresence>
            {metaOpen && (
              <motion.aside
                initial={{ width: 0, opacity: 0 }}
                animate={{ width: 320, opacity: 1 }}
                exit={{ width: 0, opacity: 0 }}
                transition={spring.gentle}
                className="shrink-0 overflow-hidden border-l border-white/10 bg-black/40 backdrop-blur-md"
              >
                <MetaPanel item={item} />
              </motion.aside>
            )}
          </AnimatePresence>
          </div>

          {/* bottom: zoom controls (compact) + filmstrip */}
          <div className="flex shrink-0 items-center gap-3 border-t border-white/5 bg-gradient-to-t from-black/60 to-black/20 px-3 py-2 backdrop-blur-sm">
            {!isVideo && (
              <div className="flex shrink-0 items-center gap-0.5 rounded-md border border-white/10 bg-white/[0.04] p-0.5">
                <Tool
                  label={t("lightbox.zoomOut")}
                  shortcut="-"
                  onClick={() => setZoom((z) => Math.max(ZOOM_MIN, z / 1.25))}
                >
                  <ZoomOut size={13} />
                </Tool>
                <div className="min-w-[52px] text-center font-mono text-[11px] tabular-nums text-white/70">
                  {Math.round(zoom * 100)}%
                </div>
                <Tool
                  label={t("lightbox.zoomIn")}
                  shortcut="+"
                  onClick={() => setZoom((z) => Math.min(ZOOM_MAX, z * 1.25))}
                >
                  <ZoomIn size={13} />
                </Tool>
                <div className="mx-1 h-4 w-px bg-white/10" />
                <Tool
                  label={t("lightbox.fit")}
                  shortcut="0"
                  onClick={() => {
                    setZoom(1);
                    setPan({ x: 0, y: 0 });
                  }}
                >
                  <Minimize2 size={13} />
                </Tool>
                <Tool
                  label={t("lightbox.twoX")}
                  onClick={() => {
                    setZoom(2);
                    setPan({ x: 0, y: 0 });
                  }}
                >
                  <Maximize2 size={13} />
                </Tool>
              </div>
            )}
            <Filmstrip
              items={items}
              activeId={item.id}
              onPick={(id) => void select(id)}
            />
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* Horizontal scrollable strip of thumbnails, like Lightroom / Apple Photos.
 * Active thumb sticks center-ish via scrollIntoView; clicking a thumb
 * selects it (which propagates back through select() and updates main). */
function Filmstrip({
  items,
  activeId,
  onPick,
}: {
  items: Item[];
  activeId: number;
  onPick: (id: number) => void;
}) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const activeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    activeRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "nearest",
      inline: "center",
    });
  }, [activeId]);

  if (items.length <= 1) return null;

  return (
    <div
      ref={trackRef}
      className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto scroll-smooth"
      style={{ scrollbarWidth: "thin" }}
    >
      {items.map((it) => {
        const active = it.id === activeId;
        return (
          <FilmstripThumb
            key={it.id}
            ref={active ? activeRef : undefined}
            item={it}
            active={active}
            onClick={() => onPick(it.id)}
          />
        );
      })}
    </div>
  );
}

const FilmstripThumb = React.forwardRef<
  HTMLButtonElement,
  { item: Item; active: boolean; onClick: () => void }
>(function FilmstripThumb({ item, active, onClick }, ref) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    fileSrcForItem(item.id, "thumb").then((s) => {
      if (alive) setSrc(s);
    });
    return () => {
      alive = false;
    };
  }, [item.id]);
  return (
    <button
      ref={ref}
      onClick={onClick}
      className={cn(
        "relative h-12 shrink-0 overflow-hidden rounded-md bg-black/60 transition-all",
        active
          ? "h-14 ring-2 ring-[var(--select)] shadow-[0_4px_18px_var(--select-glow)]"
          : "ring-1 ring-white/[0.06] hover:ring-white/30",
      )}
      style={{ width: active ? 80 : 64 }}
      title={item.sourceTitle ?? item.filePath.split(/[\\/]/).pop()}
    >
      {src ? (
        <img
          src={src}
          alt=""
          draggable={false}
          className="size-full object-cover"
          loading="lazy"
        />
      ) : (
        <div className="skeleton size-full" />
      )}
      {item.isFavorite && (
        <Star
          size={9}
          className="absolute right-0.5 top-0.5 fill-yellow-400 text-yellow-400 drop-shadow"
        />
      )}
    </button>
  );
});

/* Right-side info panel — read-only summary of the focused item. Editing
 * still happens in the main DetailPanel; here we just give the user the
 * full context without leaving the lightbox. */
function MetaPanel({ item }: { item: Item }) {
  const { t } = useTranslation();
  const tags = item.tags ?? [];
  const aiTags = item.aiTags ?? [];

  return (
    <div className="flex h-full w-80 flex-col gap-4 overflow-y-auto px-5 py-4">
      <Section label={t("lightbox.meta.title", { defaultValue: "情報" })}>
        <div className="text-[13px] font-semibold leading-snug text-white">
          {item.sourceTitle?.trim() || item.filePath.split(/[\\/]/).pop()}
        </div>
        <div className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-[11.5px]">
          {item.width && item.height && (
            <>
              <Lbl>{t("lightbox.meta.dim", { defaultValue: "寸法" })}</Lbl>
              <Val>
                <span className="tabular-nums">
                  {item.width}×{item.height}
                </span>
              </Val>
            </>
          )}
          <Lbl>{t("lightbox.meta.size", { defaultValue: "サイズ" })}</Lbl>
          <Val>
            <span className="tabular-nums">{formatBytes(item.sizeBytes)}</span>
          </Val>
          <Lbl>{t("lightbox.meta.format", { defaultValue: "形式" })}</Lbl>
          <Val>
            <span className="uppercase tracking-wider">
              {item.mime?.split("/")[1] ?? item.kind}
            </span>
          </Val>
          <Lbl>{t("lightbox.meta.added", { defaultValue: "取り込み" })}</Lbl>
          <Val>{formatDate(item.addedAt)}</Val>
        </div>
      </Section>

      {(item.sourceSite || item.sourceAuthor || item.sourceUrl) && (
        <Section label={t("lightbox.meta.source", { defaultValue: "ソース" })}>
          <div className="space-y-1.5 text-[12px]">
            {item.sourceSite && (
              <div className="flex items-center gap-2 text-white/85">
                <Globe size={12} className="text-[var(--text-dim)]" />
                <span className="uppercase tracking-wide">{item.sourceSite}</span>
              </div>
            )}
            {item.sourceAuthor && (
              <div className="flex items-center gap-2 text-white/85">
                <UserIcon size={12} className="text-[var(--text-dim)]" />
                <span>{item.sourceAuthor}</span>
              </div>
            )}
            {item.sourceUrl && (
              <button
                onClick={() => openUrl(item.sourceUrl!)}
                className="inline-flex items-center gap-1 text-[11px] text-[var(--accent)] hover:underline"
              >
                <ExternalLink size={11} />
                {t("lightbox.meta.openSource", { defaultValue: "外部で開く" })}
              </button>
            )}
          </div>
        </Section>
      )}

      {tags.length > 0 && (
        <Section label={t("lightbox.meta.tags", { defaultValue: "タグ" })}>
          <div className="flex flex-wrap gap-1.5">
            {tags.map((tg) => (
              <span
                key={tg}
                className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[11px] text-white/85"
              >
                {tg}
              </span>
            ))}
          </div>
        </Section>
      )}

      {aiTags.length > 0 && (
        <Section
          label={
            <span className="inline-flex items-center gap-1.5">
              <Sparkles size={11} className="text-[var(--accent)]" />
              {t("lightbox.meta.aiTags", { defaultValue: "AI タグ" })}
            </span>
          }
        >
          <div className="flex flex-wrap gap-1.5">
            {aiTags.slice(0, 24).map((tg) => (
              <span
                key={tg}
                className="rounded-full border border-[var(--accent)]/30 bg-[var(--accent)]/10 px-2 py-0.5 text-[11px] text-[var(--accent)]"
              >
                {tg}
              </span>
            ))}
            {aiTags.length > 24 && (
              <span className="text-[10.5px] text-white/50">
                +{aiTags.length - 24}
              </span>
            )}
          </div>
        </Section>
      )}

      {item.notes?.trim() && (
        <Section label={t("lightbox.meta.notes", { defaultValue: "ノート" })}>
          <div className="whitespace-pre-wrap rounded-md border border-white/10 bg-white/5 px-3 py-2 text-[11.5px] leading-relaxed text-white/85">
            {item.notes}
          </div>
        </Section>
      )}
    </div>
  );
}

function Section({
  label,
  children,
}: {
  label: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="mb-2 text-[10px] font-bold uppercase tracking-[0.18em] text-white/45">
        {label}
      </div>
      {children}
    </div>
  );
}

function Lbl({ children }: { children: React.ReactNode }) {
  return <div className="text-white/45">{children}</div>;
}
function Val({ children }: { children: React.ReactNode }) {
  return <div className="text-white/90">{children}</div>;
}

function Tool({
  label,
  shortcut,
  onClick,
  children,
}: {
  label: string;
  shortcut?: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      title={shortcut ? `${label} (${shortcut})` : label}
      className="inline-flex h-6 items-center gap-1.5 rounded px-1.5 text-[11px] text-white/75 transition hover:bg-white/10 hover:text-white"
    >
      {children}
      <span className="hidden md:inline">{label}</span>
    </button>
  );
}
