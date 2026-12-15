import { useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Search,
  Folder as FolderIcon,
  Tag as TagIcon,
  Bookmark,
  Library as LibraryIcon,
  Layers,
  Image as ImageIcon,
  Star,
  Trash,
  Copy,
  Globe,
  User,
  Settings as SettingsIcon,
  FolderTree,
  ArrowRight,
  CornerDownLeft,
  Sparkles,
} from "lucide-react";
import { useStore, type View } from "../../store";
import { api, fileSrcForItem } from "../../api";
import { cn, formatBytes } from "../../lib/utils";
import { spring } from "../../lib/motion";
import type { Item } from "../../types";

interface BaseCmd {
  id: string;
  label: string;
  hint?: string;
  icon: React.ReactNode;
  /** Lower-cased searchable text. */
  keywords: string;
  run: () => void;
}

interface ItemCmd extends BaseCmd {
  kind: "item";
  item: Item;
}
interface NavCmd extends BaseCmd {
  kind: "nav";
}
type Cmd = NavCmd | ItemCmd;

/** Cmd+K (Ctrl+K) command palette — Spotlight-class surface for nav,
 *  actions, AND image items. Live preview pane to the right of the
 *  results list updates as the user navigates with arrow keys. */
export default function CommandPalette() {
  const open = useStore((s) => s.commandPaletteOpen);
  const close = useStore((s) => s.closeCommandPalette);
  const setView = useStore((s) => s.setView);
  const setActiveLibrary = useStore((s) => s.setActiveLibrary);
  const folders = useStore((s) => s.folders);
  const collections = useStore((s) => s.collections);
  const tags = useStore((s) => s.tags);
  const boards = useStore((s) => s.boards);
  const libraries = useStore((s) => s.libraries);
  const sourceSites = useStore((s) => s.sourceSites);
  const authors = useStore((s) => s.authors);
  const activeLibraryId = useStore((s) => s.activeLibraryId);
  const select = useStore((s) => s.select);
  const openLightbox = useStore((s) => s.openLightbox);
  const openSettings = useStore((s) => s.openSettings);
  const openUrlImport = useStore((s) => s.openUrlImport);
  const setViewMode = useStore((s) => s.setViewMode);

  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [hits, setHits] = useState<Item[]>([]);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Reset on open and focus the input.
  useEffect(() => {
    if (open) {
      setQuery("");
      setActive(0);
      setHits([]);
      // Defer focus so the input exists in the DOM.
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  // Debounced library-wide image search. Triggers when the user types 2+
  // characters; results merge into the cmd list as a separate "Image" group.
  useEffect(() => {
    const q = query.trim();
    if (!open || q.length < 2) {
      setHits([]);
      return;
    }
    const handle = setTimeout(async () => {
      try {
        const items = await api.queryItems({
          search: q,
          libraryId: activeLibraryId ?? undefined,
          limit: 12,
          sort: "added_desc",
        });
        setHits(items);
      } catch (e) {
        console.error("palette query failed", e);
        setHits([]);
      }
    }, 160);
    return () => clearTimeout(handle);
  }, [query, open, activeLibraryId]);

  const cmds = useMemo<Cmd[]>(() => {
    const go = (v: View) => () => {
      setView(v);
      close();
    };
    const list: Cmd[] = [];

    // Top-level views
    list.push(
      {
        kind: "nav",
        id: "view:all",
        label: "すべて",
        icon: <ImageIcon size={13} />,
        keywords: "all すべて 画像",
        run: go({ kind: "all" }),
      },
      {
        kind: "nav",
        id: "view:favorites",
        label: "お気に入り",
        icon: <Star size={13} />,
        keywords: "favorites favs お気に入り",
        run: go({ kind: "favorites" }),
      },
      {
        kind: "nav",
        id: "view:duplicates",
        label: "重複",
        icon: <Copy size={13} />,
        keywords: "duplicates 重複 dup",
        run: go({ kind: "duplicates" }),
      },
      {
        kind: "nav",
        id: "view:trash",
        label: "ゴミ箱",
        icon: <Trash size={13} />,
        keywords: "trash ゴミ箱",
        run: go({ kind: "trash" }),
      },
    );

    // Mode switches
    list.push(
      {
        kind: "nav",
        id: "mode:explorer",
        label: "エクスプローラ表示",
        hint: "Mode",
        icon: <FolderTree size={13} />,
        keywords: "explorer エクスプローラ",
        run: () => {
          setViewMode("explorer");
          close();
        },
      },
      {
        kind: "nav",
        id: "mode:masonry",
        label: "メイソンリー表示",
        hint: "Mode",
        icon: <ImageIcon size={13} />,
        keywords: "masonry メイソンリー grid",
        run: () => {
          setViewMode("masonry");
          close();
        },
      },
    );

    // Actions
    list.push(
      {
        kind: "nav",
        id: "action:settings",
        label: "設定を開く",
        hint: "Action",
        icon: <SettingsIcon size={13} />,
        keywords: "settings 設定",
        run: () => {
          openSettings();
          close();
        },
      },
      {
        kind: "nav",
        id: "action:url-import",
        label: "URL から取り込み",
        hint: "Action",
        icon: <Globe size={13} />,
        keywords: "url import 取り込み",
        run: () => {
          openUrlImport();
          close();
        },
      },
    );

    for (const lib of libraries) {
      list.push({
        kind: "nav",
        id: `lib:${lib.id}`,
        label: lib.name,
        hint: "Library",
        icon: <LibraryIcon size={13} />,
        keywords: `library ${lib.name}`,
        run: () => {
          void setActiveLibrary(lib.id);
          setView({ kind: "library", id: lib.id });
          close();
        },
      });
    }
    for (const f of folders) {
      list.push({
        kind: "nav",
        id: `folder:${f.id}`,
        label: f.name,
        hint: "Folder",
        icon: <FolderIcon size={13} />,
        keywords: `folder ${f.name}`,
        run: go({ kind: "folder", id: f.id }),
      });
    }
    for (const c of collections) {
      list.push({
        kind: "nav",
        id: `coll:${c.id}`,
        label: c.name,
        hint: "Collection",
        icon: <Bookmark size={13} />,
        keywords: `collection ${c.name}`,
        run: go({ kind: "collection", id: c.id }),
      });
    }
    for (const t of tags) {
      list.push({
        kind: "nav",
        id: `tag:${t.id}`,
        label: t.name,
        hint: "Tag",
        icon: <TagIcon size={13} />,
        keywords: `tag ${t.name}`,
        run: go({ kind: "tag", id: t.id }),
      });
    }
    for (const b of boards) {
      list.push({
        kind: "nav",
        id: `board:${b.id}`,
        label: b.name,
        hint: "Board",
        icon: <Layers size={13} />,
        keywords: `board ${b.name}`,
        run: go({ kind: "board", id: b.id }),
      });
    }
    for (const s of sourceSites) {
      list.push({
        kind: "nav",
        id: `src:${s.name}`,
        label: s.name,
        hint: "Source",
        icon: <Globe size={13} />,
        keywords: `source ${s.name}`,
        run: go({ kind: "source", site: s.name }),
      });
    }
    for (const a of authors) {
      list.push({
        kind: "nav",
        id: `author:${a.name}`,
        label: a.name,
        hint: "Author",
        icon: <User size={13} />,
        keywords: `author ${a.name}`,
        run: go({ kind: "author", name: a.name }),
      });
    }
    return list;
  }, [
    libraries,
    folders,
    collections,
    tags,
    boards,
    sourceSites,
    authors,
    setView,
    setViewMode,
    setActiveLibrary,
    openSettings,
    openUrlImport,
    close,
  ]);

  // Item commands generated from the async hits above. Run = focus item +
  // open lightbox so users can preview the match without leaving the keyboard.
  const itemCmds = useMemo<ItemCmd[]>(() => {
    return hits.map((it) => ({
      kind: "item" as const,
      id: `item:${it.id}`,
      label:
        it.sourceTitle?.trim() ||
        it.filePath.split(/[\\/]/).pop() ||
        `#${it.id}`,
      hint: "Image",
      icon: <ImageIcon size={13} />,
      keywords: `${it.sourceTitle ?? ""} ${it.filePath} ${(it.tags ?? []).join(" ")} ${(it.aiTags ?? []).join(" ")}`,
      item: it,
      run: () => {
        void select(it.id).then(() => {
          openLightbox();
          close();
        });
      },
    }));
  }, [hits, select, openLightbox, close]);

  const filtered = useMemo<Cmd[]>(() => {
    const q = query.trim().toLowerCase();
    // Always show navigation results first, then image hits.
    if (!q) return cmds.slice(0, 80);
    const out: { c: Cmd; score: number }[] = [];
    for (const c of cmds) {
      const hay = (c.label + " " + c.keywords).toLowerCase();
      if (!hay.includes(q)) continue;
      let score = 0;
      if (c.label.toLowerCase() === q) score = 100;
      else if (c.label.toLowerCase().startsWith(q)) score = 80;
      else if (hay.startsWith(q)) score = 60;
      else score = 30;
      out.push({ c, score });
    }
    out.sort((a, b) => b.score - a.score);
    const navResults = out.slice(0, 40).map((x) => x.c);
    return [...navResults, ...itemCmds];
  }, [cmds, itemCmds, query]);

  // Clamp active index when filter changes.
  useEffect(() => {
    if (active >= filtered.length) setActive(Math.max(0, filtered.length - 1));
  }, [filtered.length, active]);

  // Keep the focused row in view as the user arrows through long lists.
  const listRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(
      `[data-cmd-idx="${active}"]`,
    );
    el?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const focused = filtered[active];

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={close}
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 px-4 pt-[12vh] backdrop-blur-sm"
        >
          <motion.div
            initial={{ scale: 0.97, y: -8, opacity: 0 }}
            animate={{ scale: 1, y: 0, opacity: 1 }}
            exit={{ scale: 0.97, y: -8, opacity: 0 }}
            transition={spring.gentle}
            onClick={(e) => e.stopPropagation()}
            className="flex w-full max-w-[820px] flex-col overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--panel-solid)] shadow-2xl"
          >
            <div className="flex items-center gap-2 border-b border-[var(--border)] px-4 py-3">
              <Search size={14} className="text-[var(--text-muted)]" />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActive(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setActive((i) => Math.min(filtered.length - 1, i + 1));
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setActive((i) => Math.max(0, i - 1));
                  } else if (e.key === "Enter") {
                    e.preventDefault();
                    filtered[active]?.run();
                  } else if (e.key === "Escape") {
                    e.preventDefault();
                    close();
                  }
                }}
                placeholder="検索 — フォルダ / タグ / コレクション / 画像アイテム…"
                className="flex-1 bg-transparent text-[13px] text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-none"
              />
              <kbd className="rounded bg-white/8 px-1.5 py-0.5 font-mono text-[9.5px] text-[var(--text-dim)]">
                ESC
              </kbd>
            </div>

            <div className="flex min-h-[360px]">
              {/* Results list */}
              <div
                ref={listRef}
                className="w-[340px] shrink-0 overflow-y-auto border-r border-[var(--border)] py-1"
              >
                {filtered.length === 0 ? (
                  <div className="px-4 py-6 text-center text-[12px] text-[var(--text-dim)]">
                    該当なし
                  </div>
                ) : (
                  filtered.map((c, i) => (
                    <button
                      key={c.id}
                      data-cmd-idx={i}
                      onClick={c.run}
                      onMouseEnter={() => setActive(i)}
                      className={cn(
                        "flex w-full items-center gap-3 px-4 py-1.5 text-left text-[12.5px] transition",
                        i === active
                          ? "bg-[var(--accent)]/15 text-white"
                          : "text-[var(--text)] hover:bg-white/[0.04]",
                      )}
                    >
                      <span
                        className={cn(
                          "grid size-5 shrink-0 place-items-center transition-colors",
                          i === active ? "text-[var(--accent)]" : "text-[var(--text-dim)]",
                        )}
                      >
                        {c.icon}
                      </span>
                      <span className="min-w-0 flex-1 truncate">{c.label}</span>
                      {c.hint && (
                        <span className="shrink-0 rounded bg-white/8 px-1.5 py-0.5 text-[9.5px] uppercase tracking-wider text-[var(--text-muted)]">
                          {c.hint}
                        </span>
                      )}
                    </button>
                  ))
                )}
              </div>

              {/* Live preview pane */}
              <div className="flex-1 bg-[var(--bg-1)]/40 p-4">
                <PreviewPane cmd={focused} />
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-[var(--border)] bg-[var(--bg-1)]/40 px-4 py-2 text-[10px] text-[var(--text-muted)]">
              <div className="flex items-center gap-3">
                <span className="inline-flex items-center gap-1">
                  <kbd className="rounded bg-white/8 px-1 py-px font-mono text-[9px]">↑↓</kbd>
                  移動
                </span>
                <span className="inline-flex items-center gap-1">
                  <kbd className="rounded bg-white/8 px-1 py-px font-mono text-[9px]">
                    <CornerDownLeft size={9} />
                  </kbd>
                  開く
                </span>
              </div>
              <span className="tabular-nums">{filtered.length} 件</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* Preview pane for the focused result. For image items: render the
 * thumbnail + meta. For nav items: render a big icon + label + hint
 * + a "Press Enter" affordance. */
function PreviewPane({ cmd }: { cmd: Cmd | undefined }) {
  if (!cmd) {
    return (
      <div className="flex h-full items-center justify-center text-[12px] text-[var(--text-muted)]">
        結果を選んでください
      </div>
    );
  }

  if (cmd.kind === "item") {
    return <ItemPreview item={cmd.item} />;
  }

  // Generic nav preview
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
      <div className="grid size-16 place-items-center rounded-2xl bg-gradient-to-br from-[var(--accent)]/20 to-[var(--accent-2)]/10 ring-1 ring-inset ring-white/[0.08] text-[var(--accent)]">
        {cmd.icon}
      </div>
      <div className="text-[14px] font-semibold">{cmd.label}</div>
      {cmd.hint && (
        <div className="rounded-full bg-white/8 px-2 py-0.5 text-[10px] uppercase tracking-wider text-[var(--text-dim)]">
          {cmd.hint}
        </div>
      )}
      <div className="mt-2 inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
        <kbd className="rounded bg-white/8 px-1.5 py-0.5 font-mono">Enter</kbd>
        で開く
        <ArrowRight size={11} />
      </div>
    </div>
  );
}

function ItemPreview({ item }: { item: Item }) {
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
    <div className="flex h-full flex-col gap-3">
      <div className="relative flex h-[200px] items-center justify-center overflow-hidden rounded-lg bg-black ring-1 ring-inset ring-white/10">
        {src ? (
          <img
            src={src}
            alt=""
            className="max-h-full max-w-full object-contain"
            draggable={false}
          />
        ) : (
          <div className="skeleton size-full" />
        )}
        {item.isFavorite && (
          <span className="absolute right-2 top-2 grid size-6 place-items-center rounded-full bg-black/60 backdrop-blur-sm">
            <Star size={11} className="fill-yellow-400 text-yellow-400" />
          </span>
        )}
      </div>
      <div className="min-w-0">
        <div className="truncate text-[13px] font-semibold text-[var(--text)]">
          {item.sourceTitle?.trim() || item.filePath.split(/[\\/]/).pop()}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10.5px] text-[var(--text-dim)]">
          {item.width && item.height && (
            <span className="tabular-nums">
              {item.width}×{item.height}
            </span>
          )}
          <span className="tabular-nums">{formatBytes(item.sizeBytes)}</span>
          <span className="uppercase tracking-wider">
            {item.mime?.split("/")[1] ?? item.kind}
          </span>
          {item.sourceSite && (
            <span className="uppercase tracking-wider">{item.sourceSite}</span>
          )}
          {item.sourceAuthor && <span>{item.sourceAuthor}</span>}
        </div>
        {(item.tags?.length ?? 0) + (item.aiTags?.length ?? 0) > 0 && (
          <div className="mt-2 flex flex-wrap gap-1">
            {(item.tags ?? []).slice(0, 6).map((tg) => (
              <span
                key={tg}
                className="rounded-full border border-white/10 bg-white/5 px-1.5 py-px text-[10px] text-[var(--text-dim)]"
              >
                {tg}
              </span>
            ))}
            {(item.aiTags ?? []).slice(0, 6).map((tg) => (
              <span
                key={`ai-${tg}`}
                className="inline-flex items-center gap-0.5 rounded-full border border-[var(--accent)]/30 bg-[var(--accent)]/10 px-1.5 py-px text-[10px] text-[var(--accent)]"
              >
                <Sparkles size={8} />
                {tg}
              </span>
            ))}
          </div>
        )}
      </div>
      <div className="mt-auto inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
        <kbd className="rounded bg-white/8 px-1.5 py-0.5 font-mono">Enter</kbd>
        Lightbox で開く
      </div>
    </div>
  );
}
