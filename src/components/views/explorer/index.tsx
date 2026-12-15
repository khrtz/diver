import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronRight,
  Library as LibraryIcon,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Folder as FolderIcon,
  FolderPlus,
  FileImage,
  FileVideo,
  File as FileIcon,
  Star,
} from "lucide-react";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { Folder, Item } from "../../../types";
import { useStore } from "../../../store";
import { api } from "../../../api";
import { cn, formatBytes, formatDate } from "../../../lib/utils";
import { openContextMenu } from "../../common/ContextMenu";
import { buildItemMenu, buildBatchMenu } from "../../../hooks/useItemMenu";
import { showToast } from "../../common/Toast";
import FolderTreePane from "./FolderTreePane";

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

type Row =
  | { kind: "folder"; folder: Folder }
  | { kind: "item"; item: Item };

const ROW_HEIGHT = 24;

/* ── Column widths (resizable, persisted) ──────────────────────────────── */
type ColId = "kind" | "author" | "source" | "size" | "dim" | "date";
const COL_DEFAULTS: Record<ColId, number> = {
  kind: 56,
  author: 120,
  source: 96,
  size: 88,
  dim: 88,
  date: 104,
};
const COL_MIN = 56;
const COL_MAX = 360;
const COL_KEY = "imagebox.explorer.cols.v1";
function loadCols(): Record<ColId, number> {
  try {
    const raw = localStorage.getItem(COL_KEY);
    if (!raw) return { ...COL_DEFAULTS };
    const parsed = JSON.parse(raw);
    return { ...COL_DEFAULTS, ...parsed };
  } catch {
    return { ...COL_DEFAULTS };
  }
}
function saveCols(c: Record<ColId, number>) {
  try {
    localStorage.setItem(COL_KEY, JSON.stringify(c));
  } catch {}
}

/** Windows Explorer-style details view. ONE unified list of folders + files,
 *  no thumbnails, file-name driven, sortable columns. */
export default function ExplorerView(props: Props) {
  const { items, selectedId, selectedIds, onSelect, onActivate } = props;
  const folders = useStore((s) => s.folders);
  const view = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);
  const activeLibraryId = useStore((s) => s.activeLibraryId);
  const libraries = useStore((s) => s.libraries);
  const refreshSidebar = useStore((s) => s.refreshSidebar);
  const refreshItems = useStore((s) => s.refreshItems);
  /** Inline-rename target — the item id currently in edit mode. */
  const [renamingId, setRenamingId] = useState<number | null>(null);
  /** Resizable column widths. */
  const [cols, setCols] = useState<Record<ColId, number>>(loadCols);
  const resizeCol = (id: ColId, dx: number) =>
    setCols((c) => ({
      ...c,
      [id]: Math.max(COL_MIN, Math.min(COL_MAX, c[id] + dx)),
    }));
  const persistCols = () => saveCols(cols);

  /** Click-on-selected timer — Finder-style "wait then rename" gesture. */
  const lastSelectAt = useRef<{ id: number; t: number } | null>(null);
  const RENAME_DELAY_MS = 600;
  const handleItemClick = (id: number, e: React.MouseEvent) => {
    const last = lastSelectAt.current;
    const now = performance.now();
    // If the same item was selected ≥ delay ago AND no modifier key, enter rename.
    if (
      last &&
      last.id === id &&
      now - last.t > RENAME_DELAY_MS &&
      !e.shiftKey &&
      !e.metaKey &&
      !e.ctrlKey
    ) {
      setRenamingId(id);
      return;
    }
    lastSelectAt.current = { id, t: now };
    onSelect(id, e);
  };

  const currentFolderId = view.kind === "folder" ? view.id : null;
  const currentLibraryId =
    view.kind === "library"
      ? view.id
      : view.kind === "folder"
        ? folders.find((f) => f.id === view.id)?.libraryId ?? activeLibraryId
        : activeLibraryId;

  const [subfolders, setSubfolders] = useState<Folder[]>([]);
  useEffect(() => {
    let alive = true;
    void api
      .listSubfolders(currentLibraryId ?? null, currentFolderId)
      .then((rows) => {
        if (alive) setSubfolders(rows);
      });
    return () => {
      alive = false;
    };
  }, [currentLibraryId, currentFolderId, folders]);

  /* ── Sorting ─────────────────────────────────────────────────────────── */
  type SortKey = "name" | "size" | "kind" | "date" | "source" | "author";
  type SortDir = "asc" | "desc";
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const toggleSort = (k: SortKey) => {
    if (sortKey === k) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortKey(k);
      setSortDir("asc");
    }
  };

  /* ── Build the unified row list ──────────────────────────────────────── */
  const rows: Row[] = useMemo(() => {
    const folderRows: Row[] = subfolders.map((f) => ({ kind: "folder", folder: f }));
    const itemRows: Row[] = items.map((i) => ({ kind: "item", item: i }));

    const cmp = (a: Row, b: Row) => {
      // Folders always above files (Windows Explorer convention).
      if (a.kind !== b.kind) return a.kind === "folder" ? -1 : 1;
      const dir = sortDir === "asc" ? 1 : -1;
      if (a.kind === "folder" && b.kind === "folder") {
        return a.folder.name.localeCompare(b.folder.name) * dir;
      }
      if (a.kind === "item" && b.kind === "item") {
        const A = a.item;
        const B = b.item;
        // Empty values sort to the end regardless of direction.
        const strCmp = (x: string | null | undefined, y: string | null | undefined) => {
          const xs = x?.trim() ?? "";
          const ys = y?.trim() ?? "";
          if (!xs && !ys) return 0;
          if (!xs) return 1;
          if (!ys) return -1;
          return xs.localeCompare(ys) * dir;
        };
        switch (sortKey) {
          case "name":
            return nameOf(A).localeCompare(nameOf(B)) * dir;
          case "size":
            return (A.sizeBytes - B.sizeBytes) * dir;
          case "kind":
            return (A.kind || "").localeCompare(B.kind || "") * dir;
          case "date":
            return (
              (new Date(A.addedAt).getTime() -
                new Date(B.addedAt).getTime()) *
              dir
            );
          case "source":
            return strCmp(A.sourceSite, B.sourceSite);
          case "author":
            return strCmp(A.sourceAuthor, B.sourceAuthor);
        }
      }
      return 0;
    };

    return [...folderRows, ...itemRows].sort(cmp);
  }, [subfolders, items, sortKey, sortDir]);

  /* ── Breadcrumb ──────────────────────────────────────────────────────── */
  const breadcrumb = useMemo(() => {
    const trail: { id: number | null; name: string }[] = [];
    const lib = libraries.find((l) => l.id === currentLibraryId);
    trail.push({ id: null, name: lib?.name ?? "ライブラリ" });
    if (currentFolderId != null) {
      const chain: Folder[] = [];
      let cur = folders.find((f) => f.id === currentFolderId);
      while (cur) {
        chain.unshift(cur);
        cur =
          cur.parentId != null
            ? folders.find((f) => f.id === cur!.parentId)
            : undefined;
      }
      for (const f of chain) trail.push({ id: f.id, name: f.name });
    }
    return trail;
  }, [folders, libraries, currentLibraryId, currentFolderId]);

  const goLibrary = (id?: number) => {
    const lid = id ?? currentLibraryId;
    if (lid != null) setView({ kind: "library", id: lid });
    else setView({ kind: "all" });
  };
  const goFolder = (id: number) => setView({ kind: "folder", id });
  const goUp = () => {
    if (currentFolderId == null) return;
    const cur = folders.find((f) => f.id === currentFolderId);
    if (cur?.parentId != null) goFolder(cur.parentId);
    else goLibrary();
  };
  const onNewFolder = async () => {
    if (currentLibraryId == null) {
      showToast("ライブラリを先に追加してください", "error");
      return;
    }
    const { askInput } = await import("../../common/Dialog");
    const name = await askInput({
      title: currentFolderId == null ? "新規フォルダ" : "新規サブフォルダ",
      placeholder: "フォルダ名",
      confirmLabel: "作成",
    });
    if (!name?.trim()) return;
    const id = await api.createFolder(name.trim(), currentFolderId, currentLibraryId);
    await refreshSidebar();
    void api
      .listSubfolders(currentLibraryId ?? null, currentFolderId)
      .then(setSubfolders);
    goFolder(id);
    showToast(`「${name.trim()}」を作成しました`, "success");
  };

  /* ── Virtualized list ────────────────────────────────────────────────── */
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const virt = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
  });

  /* ── Type-ahead search ───────────────────────────────────────────────── */
  const typeAheadBuf = useRef("");
  const typeAheadTimer = useRef<number | null>(null);

  /* ── Pane-level keyboard nav: ↑↓ moves selection, Enter opens, Del trash,
       F2 rename, Backspace go up. Only active when focus is inside the
       Explorer pane (not in inputs / not in modals). ─────────────────── */
  const paneRef = useRef<HTMLDivElement | null>(null);
  const onKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (renamingId != null) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;

      // Index of the currently selected row (folders first, then items).
      const idx = (() => {
        if (selectedId != null) {
          const i = rows.findIndex(
            (r) => r.kind === "item" && r.item.id === selectedId,
          );
          if (i >= 0) return i;
        }
        return -1;
      })();

      const moveBy = (delta: number) => {
        if (rows.length === 0) return;
        const start = idx < 0 ? (delta > 0 ? -1 : rows.length) : idx;
        for (
          let i = start + delta;
          i >= 0 && i < rows.length;
          i += delta > 0 ? 1 : -1
        ) {
          const r = rows[i];
          if (r.kind === "item") {
            onSelect(r.item.id);
            virt.scrollToIndex(i, { align: "auto" });
            return;
          } else {
            // skip folder rows when navigating items only — but allow folder
            // to be the focused row by clearing item selection instead.
            virt.scrollToIndex(i, { align: "auto" });
          }
        }
      };

      if (e.key === "ArrowDown") {
        e.preventDefault();
        moveBy(1);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        moveBy(-1);
        return;
      }
      if (e.key === "Enter" && selectedId != null) {
        e.preventDefault();
        onActivate(selectedId);
        return;
      }
      if (e.key === "F2" && selectedId != null) {
        e.preventDefault();
        setRenamingId(selectedId);
        return;
      }
      if (e.key === "Backspace") {
        e.preventDefault();
        goUp();
        return;
      }
      if (e.key === "Delete" && selectedId != null) {
        e.preventDefault();
        void api.deleteItem(selectedId).then(() => {
          showToast("ゴミ箱へ移動しました", "success");
          void Promise.all([refreshItems(), refreshSidebar()]);
        });
        return;
      }

      // Type-ahead: alphanumerics jump to first matching row by name.
      if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
        typeAheadBuf.current += e.key.toLowerCase();
        if (typeAheadTimer.current) window.clearTimeout(typeAheadTimer.current);
        typeAheadTimer.current = window.setTimeout(() => {
          typeAheadBuf.current = "";
        }, 700);
        const q = typeAheadBuf.current;
        const hit = rows.findIndex((r) => {
          const name = r.kind === "folder" ? r.folder.name : nameOf(r.item);
          return name.toLowerCase().startsWith(q);
        });
        if (hit >= 0) {
          const r = rows[hit];
          if (r.kind === "item") onSelect(r.item.id);
          virt.scrollToIndex(hit, { align: "auto" });
        }
      }
    },
    [
      rows,
      selectedId,
      onSelect,
      onActivate,
      virt,
      goUp,
      refreshItems,
      refreshSidebar,
      renamingId,
    ],
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Toolbar */}
      <div className="flex shrink-0 items-center gap-2 border-b border-[var(--border)] bg-[var(--panel)] px-4 py-2">
        <NavBtn onClick={goUp} disabled={currentFolderId == null} title="上へ">
          <ArrowUp size={13} />
        </NavBtn>
        <NavBtn onClick={() => history.back()} title="戻る">
          <ArrowLeft size={13} />
        </NavBtn>
        <NavBtn onClick={() => history.forward()} title="進む">
          <ArrowRight size={13} />
        </NavBtn>

        <div className="ml-1 flex min-w-0 flex-1 items-center gap-1 text-[12px]">
          {breadcrumb.map((seg, i) => {
            const last = i === breadcrumb.length - 1;
            return (
              <div key={`${seg.id}-${i}`} className="flex min-w-0 items-center gap-1">
                {i > 0 && (
                  <ChevronRight
                    size={11}
                    className="shrink-0 text-[var(--text-muted)]"
                  />
                )}
                <button
                  disabled={last}
                  onClick={() =>
                    seg.id == null ? goLibrary() : goFolder(seg.id)
                  }
                  className={cn(
                    "flex shrink-0 items-center gap-1 truncate rounded px-1.5 py-0.5 transition",
                    last
                      ? "text-white"
                      : "text-[var(--text-dim)] hover:bg-white/5 hover:text-white",
                  )}
                >
                  {seg.id == null && (
                    <LibraryIcon size={11} className="opacity-70" />
                  )}
                  <span className="truncate">{seg.name}</span>
                </button>
              </div>
            );
          })}
        </div>

        <button
          onClick={onNewFolder}
          className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-2 text-[11px] text-[var(--text-dim)] hover:border-[var(--accent)]/50 hover:text-white"
          title="新規フォルダ"
        >
          <FolderPlus size={12} />
          新規
        </button>
      </div>

      {/* Body: tree + main details list */}
      <div className="flex min-h-0 flex-1">
        <FolderTreePane
          libraries={libraries}
          activeLibraryId={activeLibraryId}
          folders={folders}
          currentFolderId={currentFolderId}
          currentLibraryId={currentLibraryId}
          onSelectLibrary={(id) => goLibrary(id)}
          onSelectFolder={goFolder}
        />

        <main
          ref={paneRef}
          tabIndex={0}
          onKeyDown={onKeyDown}
          onContextMenu={(e) => {
            // Right-click on the blank area (NOT on a row) — show pane menu.
            if ((e.target as HTMLElement).closest("[data-row]")) return;
            e.preventDefault();
            openContextMenu(e, [
              {
                label: "新規フォルダ",
                icon: <FolderPlus size={13} />,
                onClick: onNewFolder,
              },
            ]);
          }}
          className="flex min-w-0 flex-1 flex-col overflow-hidden outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--accent)]/40"
        >
          {/* The scroll container wraps BOTH the sticky header and the rows
              so that scrollbar-gutter reserves equal space on both — no
              column drift when the scrollbar appears. */}
          <div
            ref={scrollRef}
            className="flex-1 overflow-y-auto"
            style={{ scrollbarGutter: "stable" }}
          >
          <div className="sticky top-0 z-20 flex items-center border-b border-[var(--border)] bg-[var(--bg-1)]/95 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] backdrop-blur">
            <Header
              className="flex-1 border-r border-[var(--border)]/60 pl-3"
              sortKey="name"
              current={sortKey}
              dir={sortDir}
              onClick={() => toggleSort("name")}
            >
              名前
            </Header>
            <ResizableHeader
              width={cols.kind}
              onResize={(dx) => resizeCol("kind", dx)}
              onResizeEnd={persistCols}
              sortKey="kind"
              current={sortKey}
              dir={sortDir}
              onClick={() => toggleSort("kind")}
            >
              種別
            </ResizableHeader>
            <ResizableHeader
              width={cols.author}
              onResize={(dx) => resizeCol("author", dx)}
              onResizeEnd={persistCols}
              sortKey="author"
              current={sortKey}
              dir={sortDir}
              onClick={() => toggleSort("author")}
            >
              作者
            </ResizableHeader>
            <ResizableHeader
              width={cols.source}
              onResize={(dx) => resizeCol("source", dx)}
              onResizeEnd={persistCols}
              sortKey="source"
              current={sortKey}
              dir={sortDir}
              onClick={() => toggleSort("source")}
            >
              ソース
            </ResizableHeader>
            <ResizableHeader
              width={cols.size}
              onResize={(dx) => resizeCol("size", dx)}
              onResizeEnd={persistCols}
              sortKey="size"
              current={sortKey}
              dir={sortDir}
              onClick={() => toggleSort("size")}
            >
              サイズ
            </ResizableHeader>
            <ResizableHeader
              width={cols.dim}
              onResize={(dx) => resizeCol("dim", dx)}
              onResizeEnd={persistCols}
              sortKey="kind"
              current={sortKey}
              dir={sortDir}
              onClick={() => {}}
            >
              寸法
            </ResizableHeader>
            <Header
              style={{ width: cols.date }}
              className="pr-3 text-right"
              sortKey="date"
              current={sortKey}
              dir={sortDir}
              onClick={() => toggleSort("date")}
            >
              追加日
            </Header>
          </div>

            {/* Rows */}
            {rows.length === 0 ? (
              <div className="grid h-full place-items-center text-[11px] text-[var(--text-dim)]/70">
                このフォルダは空です
              </div>
            ) : (
              <div
                style={{ height: virt.getTotalSize(), position: "relative" }}
              >
                {virt.getVirtualItems().map((vrow) => {
                  const row = rows[vrow.index];
                  const top = vrow.start;
                  // Subtle zebra: every other row gets a hair-tinted bg so
                  // long lists scan more easily without being noisy.
                  const zebra = vrow.index % 2 === 1;
                  return (
                    <div
                      key={
                        row.kind === "folder"
                          ? `f-${row.folder.id}`
                          : `i-${row.item.id}`
                      }
                      style={{
                        position: "absolute",
                        top: 0,
                        left: 0,
                        right: 0,
                        height: ROW_HEIGHT,
                        transform: `translateY(${top}px)`,
                      }}
                      className={zebra ? "bg-white/[0.015]" : ""}
                    >
                      {row.kind === "folder" ? (
                        <FolderRow
                          folder={row.folder}
                          cols={cols}
                          onOpen={() => goFolder(row.folder.id)}
                        />
                      ) : (
                        <ItemRow
                          item={row.item}
                          cols={cols}
                          selected={
                            selectedIds.has(row.item.id) ||
                            selectedId === row.item.id
                          }
                          renaming={renamingId === row.item.id}
                          onSelect={(e) => handleItemClick(row.item.id, e)}
                          onActivate={() => onActivate(row.item.id)}
                          onContextMenu={(e) => {
                            // If the right-clicked item is part of a
                            // multi-selection, show a batch menu; otherwise
                            // single-item menu.
                            const ids = selectedIds.has(row.item.id)
                              ? Array.from(selectedIds)
                              : [row.item.id];
                            if (ids.length > 1) {
                              openContextMenu(e, buildBatchMenu(ids));
                            } else {
                              openContextMenu(
                                e,
                                buildItemMenu(row.item, {
                                  onStartRename: (it) => setRenamingId(it.id),
                                }),
                              );
                            }
                          }}
                          onCommitRename={async (next) => {
                            const trimmed = next.trim();
                            await api.setItemTitle(
                              row.item.id,
                              trimmed.length > 0 ? trimmed : null,
                            );
                            setRenamingId(null);
                            await refreshItems();
                            showToast("名前を変更しました", "success");
                          }}
                          onCancelRename={() => setRenamingId(null)}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}

/* ── Pieces ────────────────────────────────────────────────────────────── */

function NavBtn({
  onClick,
  disabled,
  title,
  children,
}: {
  onClick: () => void;
  disabled?: boolean;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={title}
      className="grid size-7 place-items-center rounded-md border border-[var(--border)] bg-[var(--panel-2)] text-[var(--text-dim)] transition hover:border-[var(--accent)]/50 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
    >
      {children}
    </button>
  );
}

function Header({
  children,
  className,
  style,
  sortKey,
  current,
  dir,
  onClick,
}: {
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
  sortKey: string;
  current: string;
  dir: "asc" | "desc";
  onClick: () => void;
}) {
  const active = sortKey === current;
  return (
    <button
      onClick={onClick}
      style={style}
      className={cn(
        "flex h-7 items-center gap-1 px-2 text-left transition hover:text-white",
        active && "text-white",
        className,
      )}
    >
      <span className="truncate">{children}</span>
      {active && (
        <span className="text-[9px] text-[var(--accent)]">
          {dir === "asc" ? "▲" : "▼"}
        </span>
      )}
    </button>
  );
}

function ResizableHeader({
  width,
  onResize,
  onResizeEnd,
  ...rest
}: {
  width: number;
  onResize: (dx: number) => void;
  onResizeEnd: () => void;
  children: React.ReactNode;
  sortKey: string;
  current: string;
  dir: "asc" | "desc";
  onClick: () => void;
}) {
  const startX = useRef(0);
  const dragging = useRef(false);
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!dragging.current) return;
      const dx = e.clientX - startX.current;
      onResize(dx);
      startX.current = e.clientX;
    };
    const onUp = () => {
      if (!dragging.current) return;
      dragging.current = false;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      onResizeEnd();
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [onResize, onResizeEnd]);
  return (
    <div
      className="relative flex shrink-0 border-r border-[var(--border)]/60"
      style={{ width }}
    >
      <Header {...rest} className="flex-1" />
      {/* Hit area lives ENTIRELY inside this column (right-0, no overhang)
          so dragging never accidentally targets the next column. The
          parent's right border is the visible boundary line. */}
      <div
        onMouseDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
          dragging.current = true;
          startX.current = e.clientX;
          document.body.style.cursor = "ew-resize";
          document.body.style.userSelect = "none";
        }}
        className="group absolute right-0 top-0 z-10 flex h-full w-1.5 cursor-ew-resize items-stretch justify-end"
      >
        <span className="block w-px bg-[var(--accent)]/0 transition-colors group-hover:bg-[var(--accent)]/80 group-active:bg-[var(--accent)]" />
      </div>
    </div>
  );
}

function FolderRow({
  folder,
  cols,
  onOpen,
}: {
  folder: Folder;
  cols: Record<ColId, number>;
  onOpen: () => void;
}) {
  const refreshItems = useStore((s) => s.refreshItems);
  const refreshSidebar = useStore((s) => s.refreshSidebar);
  const [dragOver, setDragOver] = useState(false);
  return (
    <button
      data-row="folder"
      onDoubleClick={onOpen}
      onClick={onOpen}
      onDragOver={(e) => {
        // Accept item drops onto a folder row (mirrors sidebar folder drop).
        const dragIds = (() => {
          try {
            return JSON.parse(
              e.dataTransfer.getData("application/x-imagebox-ids") ?? "[]",
            ) as number[];
          } catch {
            return [];
          }
        })();
        if (dragIds.length === 0) {
          // Without preventing default, drop won't fire. We still allow it
          // because the dataTransfer hasn't necessarily been read yet.
          e.preventDefault();
          setDragOver(true);
          return;
        }
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={async (e) => {
        e.preventDefault();
        setDragOver(false);
        let ids: number[] = [];
        try {
          ids = JSON.parse(
            e.dataTransfer.getData("application/x-imagebox-ids") ?? "[]",
          );
        } catch {}
        if (ids.length === 0) return;
        await Promise.all(ids.map((id) => api.setItemFolder(id, folder.id)));
        await Promise.all([refreshItems(), refreshSidebar()]);
        showToast(
          `${ids.length} 件を「${folder.name}」へ移動しました`,
          "success",
        );
      }}
      className={cn(
        "group flex h-full w-full items-center text-[12px] transition focus:outline-none",
        dragOver
          ? "bg-[var(--accent)]/25 ring-1 ring-inset ring-[var(--accent)]/60"
          : "hover:bg-[var(--accent)]/10 focus:bg-[var(--accent)]/10",
      )}
    >
      <span className="flex flex-1 items-center gap-2 truncate pl-3">
        <FolderIcon size={14} className="shrink-0 text-[var(--accent)]/80" />
        <span className="truncate text-white">{folder.name}</span>
      </span>
      <Cell width={cols.kind} className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
        FOLDER
      </Cell>
      <Cell width={cols.author} className="text-[var(--text-muted)]">
        —
      </Cell>
      <Cell width={cols.source} className="text-[var(--text-muted)]">
        —
      </Cell>
      <Cell width={cols.size} className="tabular-nums text-[var(--text-dim)]">
        {folder.itemCount} 件
      </Cell>
      <Cell width={cols.dim} className="text-[var(--text-muted)]">
        —
      </Cell>
      <Cell width={cols.date} className="text-[var(--text-muted)]" pr>
        {folder.createdAt
          ? new Date(folder.createdAt).toLocaleDateString()
          : ""}
      </Cell>
    </button>
  );
}

function Cell({
  width,
  className,
  children,
  pr,
}: {
  width: number;
  className?: string;
  children: React.ReactNode;
  pr?: boolean;
}) {
  return (
    <span
      style={{ width }}
      className={cn(
        "shrink-0 truncate text-left text-[11px]",
        pr ? "pr-3 pl-2" : "px-2",
        className,
      )}
    >
      {children}
    </span>
  );
}

function ItemRow({
  item,
  cols,
  selected,
  renaming,
  onSelect,
  onActivate,
  onContextMenu,
  onCommitRename,
  onCancelRename,
}: {
  item: Item;
  cols: Record<ColId, number>;
  selected: boolean;
  renaming: boolean;
  onSelect: (e: React.MouseEvent) => void;
  onActivate: () => void;
  onContextMenu: (e: React.MouseEvent) => void;
  onCommitRename: (next: string) => void;
  onCancelRename: () => void;
}) {
  const Icon =
    item.kind === "video" || item.kind === "gif"
      ? FileVideo
      : item.kind === "image"
        ? FileImage
        : FileIcon;
  const ext =
    item.mime?.split("/")[1]?.toUpperCase() ??
    item.kind?.toUpperCase() ??
    "";
  return (
    <div
      data-row="item"
      role="row"
      aria-selected={selected}
      onClick={onSelect}
      onDoubleClick={onActivate}
      onContextMenu={onContextMenu}
      className={cn(
        "relative flex h-full w-full cursor-pointer items-center text-[12px] transition",
        selected
          ? "bg-[var(--accent)]/15 text-white"
          : "hover:bg-white/[0.04]",
      )}
    >
      {selected && (
        <span
          aria-hidden
          className="absolute inset-y-0 left-0 w-[2px] bg-[var(--accent)]"
        />
      )}
      <span className="flex min-w-0 flex-1 items-center gap-2 truncate pl-3">
        <Icon
          size={14}
          className={cn(
            "shrink-0",
            item.kind === "video" || item.kind === "gif"
              ? "text-purple-300/80"
              : "text-sky-300/80",
          )}
        />
        {renaming ? (
          <RenameInput
            initial={nameOf(item)}
            onCommit={onCommitRename}
            onCancel={onCancelRename}
          />
        ) : (
          <span className="min-w-0 flex-1 truncate" title={nameOf(item)}>
            {nameOf(item)}
          </span>
        )}
        {!renaming && item.isFavorite && (
          <Star size={10} className="shrink-0 fill-yellow-400 text-yellow-400" />
        )}
      </span>
      <Cell width={cols.kind} className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
        {ext}
      </Cell>
      <Cell width={cols.author} className="text-[var(--text-dim)]">
        <span title={item.sourceAuthor ?? ""}>{item.sourceAuthor || "—"}</span>
      </Cell>
      <Cell width={cols.source} className="uppercase tracking-wider text-[var(--text-dim)]">
        <span title={item.sourceSite ?? ""}>{item.sourceSite || "—"}</span>
      </Cell>
      <Cell width={cols.size} className="tabular-nums text-[var(--text-dim)]">
        {formatBytes(item.sizeBytes)}
      </Cell>
      <Cell width={cols.dim} className="tabular-nums text-[var(--text-muted)]">
        {item.width && item.height ? `${item.width}×${item.height}` : "—"}
      </Cell>
      <Cell width={cols.date} className="text-[var(--text-muted)]" pr>
        {formatDate(item.addedAt)}
      </Cell>
    </div>
  );
}

function RenameInput({
  initial,
  onCommit,
  onCancel,
}: {
  initial: string;
  onCommit: (next: string) => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLInputElement | null>(null);
  const [value, setValue] = useState(initial);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    el.select();
  }, []);
  return (
    <input
      ref={ref}
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") onCommit(value);
        else if (e.key === "Escape") onCancel();
      }}
      onBlur={() => onCommit(value)}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      className="min-w-0 flex-1 rounded-sm border border-[var(--accent)]/60 bg-[var(--bg)] px-1 py-0 text-[12px] text-white outline-none"
    />
  );
}

function nameOf(item: Item): string {
  return (
    item.sourceTitle?.trim() ||
    item.filePath.split(/[\\/]/).pop() ||
    `#${item.id}`
  );
}
