import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { motion } from "framer-motion";
import {
  Plus,
  Upload,
  Link as LinkIcon,
  Scissors,
  ArrowRight,
  Layers,
  Sparkles,
} from "lucide-react";
import { useStore } from "../../store";
import { api, fileSrcForItem } from "../../api";
import { runImport } from "../../activity";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { cn } from "../../lib/utils";
import type { Board, Item } from "../../types";

/**
 * "Atelier" home view — the first screen the user sees on launch when no
 * specific filter / search is active. Built so opening the app feels like
 * walking back into a working studio:
 *   1. A bold time-of-day greeting + status line
 *   2. Continue-working horizontal carousel of recent boards
 *   3. A small recent-imports strip
 *   4. Quick-action tiles for the four import paths
 *   5. The full grid is just below — keep scrolling and you're in the
 *      familiar library.
 *
 * This component renders ABOVE GridView's main content; GridView still
 * draws the full library underneath so power users keep their grid.
 */
export default function HomeView() {
  const { t } = useTranslation();
  const boards = useStore((s) => s.boards);
  const items = useStore((s) => s.items);
  const setView = useStore((s) => s.setView);
  const openUrlImport = useStore((s) => s.openUrlImport);
  const refreshSidebar = useStore((s) => s.refreshSidebar);
  const refreshItems = useStore((s) => s.refreshItems);

  // Recent boards — top 8 by updatedAt; item-count > 0 preferred so the
  // cards have actual artwork to show rather than empty canvases.
  const recentBoards = useMemo(() => {
    return [...boards]
      .sort((a, b) => (b.updatedAt > a.updatedAt ? 1 : -1))
      .slice(0, 8);
  }, [boards]);

  // Recent imports — top 12 from the live items array (already sorted
  // newest first by the store).
  const recentItems = useMemo(() => items.slice(0, 12), [items]);

  // Today's import count — used in the status line.
  const todayCount = useMemo(() => {
    const since = new Date();
    since.setHours(0, 0, 0, 0);
    const sinceMs = since.getTime();
    return items.filter((it) => Date.parse(it.addedAt) >= sinceMs).length;
  }, [items]);

  const onUpload = async () => {
    const selected = await openDialog({
      multiple: true,
      filters: [
        {
          name: "Media",
          extensions: ["jpg", "jpeg", "png", "gif", "webp", "avif", "bmp", "mp4", "webm", "mov"],
        },
      ],
    });
    if (!selected) return;
    const paths = Array.isArray(selected) ? selected : [selected];
    const label =
      paths.length === 1
        ? paths[0].split(/[\\/]/).pop() || t("import.fileFallback")
        : t("import.filesCount", { count: paths.length });
    void runImport(label, (sessionId) => api.importPaths(sessionId, paths))
      .then(() => Promise.all([refreshSidebar(), refreshItems()]))
      .catch((err) => console.error("import failed", err));
  };

  const onScreenshot = () => {
    void runImport(t("topbar.screenshotRunning"), (sid) =>
      api.captureScreenshot(sid),
    )
      .then(() => Promise.all([refreshSidebar(), refreshItems()]))
      .catch((e) => console.error("screenshot failed", e));
  };

  return (
    <div className="relative">
      {/* Subtle ambient glow behind the hero — premium 'something is alive
       * in the background' feel without being distracting. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-[420px] opacity-60"
        style={{
          background:
            "radial-gradient(60% 60% at 25% 0%, rgba(16,185,129,0.08), transparent 70%), radial-gradient(50% 50% at 75% 10%, rgba(92,200,255,0.06), transparent 70%)",
        }}
      />

      <div className="relative px-8 pb-8 pt-8">
        {/* Stat strip — text-light, monospace numbers, no chatty copy.
         * Three stats: 今日, 進行中, 総数. Numbers do the talking. */}
        <motion.div
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
          className="flex items-end gap-8"
        >
          <Stat label="今日" value={todayCount} accent />
          <Stat label="ボード" value={boards.length} />
          <Stat label="総数" value={items.length} muted />
        </motion.div>

        {/* Quick actions — four big tactile tiles across the top. */}
        <div className="mt-7 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <QuickTile
            tone="accent"
            icon={<Plus size={16} />}
            label={t("home.newBoard", { defaultValue: "新規ボード" })}
            hint={t("home.newBoardHint", { defaultValue: "空のキャンバスから" })}
            onClick={async () => {
              const { askInput } = await import("../common/Dialog");
              const name = await askInput({
                title: t("home.newBoard", { defaultValue: "新規ボード" }),
                message: t("home.newBoardPrompt", { defaultValue: "ボード名" }),
                confirmLabel: t("common.create", { defaultValue: "作成" }),
              });
              if (!name?.trim()) return;
              const id = await api.createBoard(name.trim(), null, null);
              await refreshSidebar();
              setView({ kind: "board", id });
            }}
          />
          <QuickTile
            icon={<Upload size={16} />}
            label={t("topbar.upload")}
            hint={t("home.uploadHint", { defaultValue: "ファイルを取り込む" })}
            onClick={onUpload}
          />
          <QuickTile
            icon={<LinkIcon size={16} />}
            label={t("topbar.url")}
            hint={t("home.urlHint", { defaultValue: "URL から保存" })}
            onClick={openUrlImport}
          />
          <QuickTile
            icon={<Scissors size={16} />}
            label={t("topbar.screenshot")}
            hint={t("home.screenshotHint", { defaultValue: "範囲をキャプチャ" })}
            onClick={onScreenshot}
          />
        </div>

        {/* Continue working — recent boards as cinematic horizontal cards. */}
        {recentBoards.length > 0 && (
          <Section
            title={t("home.continue", { defaultValue: "続きから" })}
            icon={<Layers size={13} />}
          >
            <div className="-mx-1.5 flex gap-3 overflow-x-auto px-1.5 pb-2 [scrollbar-width:thin]">
              {recentBoards.map((b, i) => (
                <BoardCard
                  key={b.id}
                  board={b}
                  index={i}
                  onOpen={() => setView({ kind: "board", id: b.id })}
                />
              ))}
            </div>
          </Section>
        )}

        {/* Recent imports — small strip just enough to remind the user
         * what they were last working with. */}
        {recentItems.length > 0 && (
          <Section
            title={t("home.recent", { defaultValue: "最近の取り込み" })}
            icon={<Sparkles size={13} />}
            actionLabel={t("home.viewAll", { defaultValue: "すべて見る" })}
            onAction={() => setView({ kind: "all" })}
          >
            <div className="grid grid-cols-6 gap-2 sm:grid-cols-8 md:grid-cols-12">
              {recentItems.map((it, i) => (
                <RecentTile key={it.id} item={it} index={i} />
              ))}
            </div>
          </Section>
        )}
      </div>

      {/* Soft divider between hero and the underlying library grid. */}
      <div className="mx-8 h-px bg-gradient-to-r from-transparent via-[var(--border)] to-transparent" />
    </div>
  );
}

function Stat({
  label,
  value,
  accent,
  muted,
}: {
  label: string;
  value: number;
  accent?: boolean;
  muted?: boolean;
}) {
  return (
    <div className="flex flex-col">
      <div
        className={cn(
          "font-mono text-[40px] font-light leading-none tracking-tight tabular-nums",
          accent
            ? "bg-gradient-to-br from-[var(--accent)] to-[var(--accent-hover)] bg-clip-text text-transparent"
            : muted
            ? "text-[var(--text-muted)]"
            : "text-[var(--text)]",
        )}
      >
        {value.toLocaleString()}
      </div>
      <div className="mt-1.5 text-[10px] font-semibold uppercase tracking-[0.22em] text-[var(--text-muted)]">
        {label}
      </div>
    </div>
  );
}

function Section({
  title,
  icon,
  actionLabel,
  onAction,
  children,
}: {
  title: string;
  icon?: React.ReactNode;
  actionLabel?: string;
  onAction?: () => void;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-7">
      <div className="mb-2.5 flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-[10.5px] font-bold uppercase tracking-[0.22em] text-[var(--text-muted)]">
          {icon && <span className="text-[var(--accent)]">{icon}</span>}
          {title}
        </h2>
        {actionLabel && onAction && (
          <button
            onClick={onAction}
            className="inline-flex items-center gap-1 text-[10.5px] uppercase tracking-wider text-[var(--text-dim)] transition hover:text-[var(--accent)]"
          >
            {actionLabel}
            <ArrowRight size={11} />
          </button>
        )}
      </div>
      {children}
    </section>
  );
}

function QuickTile({
  tone,
  icon,
  label,
  hint,
  onClick,
}: {
  tone?: "accent";
  icon: React.ReactNode;
  label: string;
  hint: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "group relative flex flex-col items-start gap-2 overflow-hidden rounded-xl border p-3.5 text-left transition-all",
        "hover:-translate-y-0.5 hover:shadow-[0_8px_24px_-8px_rgba(0,0,0,0.5)]",
        tone === "accent"
          ? "border-[var(--accent)]/40 bg-gradient-to-br from-[var(--accent)]/12 to-[var(--accent)]/[0.03] hover:border-[var(--accent)]/70"
          : "border-[var(--border)] bg-[var(--panel-2)]/60 hover:border-[var(--accent)]/40 hover:bg-[var(--panel-2)]",
      )}
    >
      <span
        className={cn(
          "grid size-8 place-items-center rounded-lg transition",
          tone === "accent"
            ? "bg-[var(--accent)]/20 text-[var(--accent)] group-hover:bg-[var(--accent)]/30"
            : "bg-white/[0.04] text-[var(--text-dim)] group-hover:bg-white/[0.08] group-hover:text-[var(--text)]",
        )}
      >
        {icon}
      </span>
      <span className="block">
        <span
          className={cn(
            "block text-[13px] font-semibold",
            tone === "accent" ? "text-[var(--accent)]" : "text-[var(--text)]",
          )}
        >
          {label}
        </span>
        <span className="mt-0.5 block text-[11px] text-[var(--text-dim)]">{hint}</span>
      </span>
    </button>
  );
}

function BoardCard({
  board,
  index,
  onOpen,
}: {
  board: Board;
  index: number;
  onOpen: () => void;
}) {
  // Pull a thumbnail from the first image item placed on the board.
  const [thumb, setThumb] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const items = await api.getBoardItems(board.id);
        if (!items || items.length === 0) return;
        const src = await fileSrcForItem(items[0].itemId, "thumb");
        if (alive) setThumb(src);
      } catch {
        // best-effort; placeholder shows when missing
      }
    })();
    return () => {
      alive = false;
    };
  }, [board.id]);

  return (
    <motion.button
      onClick={onOpen}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay: 0.05 + index * 0.04, ease: [0.22, 1, 0.36, 1] }}
      className="group relative flex h-[160px] w-[260px] shrink-0 flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--panel-2)] text-left transition-all hover:-translate-y-0.5 hover:border-[var(--accent)]/50 hover:shadow-[0_12px_32px_-12px_rgba(0,0,0,0.6)]"
    >
      <div className="relative flex-1 overflow-hidden bg-black">
        {thumb ? (
          <img
            src={thumb}
            alt=""
            className="size-full object-cover opacity-90 transition-opacity group-hover:opacity-100"
          />
        ) : (
          <div className="grid size-full place-items-center text-[var(--text-muted)]">
            <Layers size={32} className="opacity-40" />
          </div>
        )}
        <div
          aria-hidden
          className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/85 via-black/30 to-transparent"
        />
      </div>
      <div className="absolute inset-x-0 bottom-0 px-3 pb-2.5 pt-2">
        <div className="truncate text-[13px] font-semibold text-white drop-shadow">
          {board.name}
        </div>
        <div className="mt-0.5 flex items-center gap-2 text-[10.5px] text-white/65">
          <span className="tabular-nums">{board.itemCount} アイテム</span>
          <span className="opacity-50">·</span>
          <span>{relativeDate(board.updatedAt)}</span>
        </div>
      </div>
    </motion.button>
  );
}

function RecentTile({ item, index }: { item: Item; index: number }) {
  const [src, setSrc] = useState<string | null>(null);
  const select = useStore((s) => s.select);
  const openLightbox = useStore((s) => s.openLightbox);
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
    <motion.button
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.3, delay: 0.05 + index * 0.025 }}
      onClick={async () => {
        await select(item.id);
        openLightbox();
      }}
      className="group relative aspect-square overflow-hidden rounded-lg bg-[var(--panel-2)] ring-1 ring-white/5 transition-all hover:ring-[var(--accent)]/50"
    >
      {src ? (
        <img
          src={src}
          alt=""
          className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
          loading="lazy"
        />
      ) : (
        <div className="skeleton size-full" />
      )}
    </motion.button>
  );
}

function relativeDate(iso: string) {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  const diff = Date.now() - ts;
  const m = Math.floor(diff / 60_000);
  if (m < 1) return "たった今";
  if (m < 60) return `${m} 分前`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} 時間前`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d} 日前`;
  return new Date(ts).toLocaleDateString();
}
