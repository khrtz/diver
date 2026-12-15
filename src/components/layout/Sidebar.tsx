import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ResizeHandle from "../common/ResizeHandle";

const TREE_EXPANSION_KEY = "imagebox.tree.expansion.v1";

/**
 * Per-node expanded state, persisted to localStorage so collapsing a branch
 * sticks across reloads and view switches. We store ONLY the deviations
 * from each branch's default — that keeps the payload small and lets us
 * change the default later without invalidating saved state.
 */
function loadExpansionMap(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(TREE_EXPANSION_KEY);
    if (!raw) return {};
    const o = JSON.parse(raw) as Record<string, boolean>;
    return o && typeof o === "object" ? o : {};
  } catch {
    return {};
  }
}

let _expansionMap: Record<string, boolean> | null = null;
const _expansionListeners = new Set<() => void>();
function getExpansionMap(): Record<string, boolean> {
  if (_expansionMap === null) _expansionMap = loadExpansionMap();
  return _expansionMap;
}
function writeExpansion(key: string, value: boolean | undefined) {
  const m = { ...getExpansionMap() };
  if (value === undefined) delete m[key];
  else m[key] = value;
  _expansionMap = m;
  try {
    localStorage.setItem(TREE_EXPANSION_KEY, JSON.stringify(m));
  } catch {}
  for (const l of _expansionListeners) l();
}
function usePersistedExpansion(
  key: string,
  defaultValue: boolean,
): [boolean, (next: boolean | ((prev: boolean) => boolean)) => void] {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    _expansionListeners.add(l);
    return () => {
      _expansionListeners.delete(l);
    };
  }, []);
  const current = getExpansionMap()[key];
  const value = current === undefined ? defaultValue : current;
  const setValue = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      const cur = getExpansionMap()[key];
      const prev = cur === undefined ? defaultValue : cur;
      const v = typeof next === "function" ? (next as (p: boolean) => boolean)(prev) : next;
      // If user lands back on the default, drop the override.
      if (v === defaultValue) writeExpansion(key, undefined);
      else writeExpansion(key, v);
    },
    [key, defaultValue],
  );
  return [value, setValue];
}

const SIDEBAR_WIDTH_KEY = "imagebox.sidebar.width";
const SIDEBAR_MIN = 180;
const SIDEBAR_MAX = 480;
const SIDEBAR_DEFAULT = 240; // matches the original Tailwind w-60
function loadSidebarWidth(): number {
  const v = parseInt(localStorage.getItem(SIDEBAR_WIDTH_KEY) ?? "", 10);
  return Number.isFinite(v) && v >= SIDEBAR_MIN && v <= SIDEBAR_MAX
    ? v
    : SIDEBAR_DEFAULT;
}
import {
  FolderTree,
  Folder as FolderIcon,
  FolderOpen as FolderOpenIcon,
  Bookmark,
  BookmarkCheck,
  Tag as TagIcon,
  Plus,
  ChevronRight,
  ChevronDown,
  Trash2,
  Library as LibraryIcon,
  Check,
  Cloud,
  Layers,
  Globe,
  User,
  Pencil,
  Sparkles,
} from "lucide-react";
import { openContextMenu } from "../common/ContextMenu";
import { showToast } from "../common/Toast";
import { askInput, askConfirm, notify } from "../common/Dialog";
import { useTranslation } from "react-i18next";
import { useStore, type View } from "../../store";
import { api } from "../../api";
import { cn } from "../../lib/utils";
import { getDragIds } from "../../lib/dnd";
import type { Collection, Folder, SourceFacet, Tag } from "../../types";

type Section =
  | "libraries"
  | "folders"
  | "collections"
  | "boards"
  | "smart"
  | "tags"
  | "sources"
  | "authors";

export default function Sidebar() {
  const { t } = useTranslation();
  const view = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);
  const folders = useStore((s) => s.folders);
  const collections = useStore((s) => s.collections);
  const tags = useStore((s) => s.tags);
  const sourceSites = useStore((s) => s.sourceSites);
  const authors = useStore((s) => s.authors);
  const boards = useStore((s) => s.boards);
  const smartFolders = useStore((s) => s.smartFolders);
  const saveCurrentAsSmartFolder = useStore((s) => s.saveCurrentAsSmartFolder);
  const applySmartFolder = useStore((s) => s.applySmartFolder);
  const deleteSmartFolder = useStore((s) => s.deleteSmartFolder);
  const renameSmartFolder = useStore((s) => s.renameSmartFolder);

  const onCreateCharacterSet = useCallback(async () => {
    const name = await askInput({
      title: "キャラクター設計セットを作成",
      message:
        "フォルダ + 6 ボード (mood / silhouette / anatomy / outfit / color / turnaround) + Character Bible を一括生成します。",
      placeholder: "例: アリス・グレイヴ",
      confirmLabel: "作成",
    });
    if (!name?.trim()) return;
    try {
      const { createCharacterPipeline } = await import(
        "../views/board/services/characterPipeline"
      );
      const result = await createCharacterPipeline({ name: name.trim() });
      // Open the bible board immediately — that's where the user does
      // the most setup work.
      if (result.bibleBoardId != null) {
        useStore.getState().setView({
          kind: "board",
          id: result.bibleBoardId,
        });
      }
      showToast(
        `${result.boardIds.length} 個のボードを作成: キャラ_${name.trim()}`,
      );
    } catch (e) {
      console.error("createCharacterPipeline failed", e);
      showToast("作成に失敗しました");
    }
  }, []);
  const libraries = useStore((s) => s.libraries);
  const activeLibraryId = useStore((s) => s.activeLibraryId);
  const setActiveLibrary = useStore((s) => s.setActiveLibrary);
  const refreshSidebar = useStore((s) => s.refreshSidebar);
  const refreshItems = useStore((s) => s.refreshItems);
  const libraryCloud = useStore((s) => s.libraryCloud);

  const onDropToFolder = async (folderId: number, e: React.DragEvent) => {
    e.preventDefault();
    const ids = getDragIds(e);
    if (!ids || ids.length === 0) return;
    await Promise.all(ids.map((id) => api.setItemFolder(id, folderId)));
    await Promise.all([refreshSidebar(), refreshItems()]);
  };
  const onDropToCollection = async (collectionId: number, e: React.DragEvent) => {
    e.preventDefault();
    const ids = getDragIds(e);
    if (!ids || ids.length === 0) return;
    await Promise.all(
      ids.map((id) => api.addItemToCollection(id, collectionId)),
    );
    await Promise.all([refreshSidebar(), refreshItems()]);
  };

  const [open, setOpen] = useState<Record<Section, boolean>>({
    libraries: true,
    folders: true,
    collections: true,
    boards: true,
    smart: true,
    tags: false,
    sources: true,
    authors: false,
  });
  const [tagQuery, setTagQuery] = useState("");
  const [authorQuery, setAuthorQuery] = useState("");
  const [tagShowAll, setTagShowAll] = useState(false);
  const [authorShowAll, setAuthorShowAll] = useState(false);

  const folderTree = useMemo(() => buildFolderTree(folders), [folders]);

  const [sidebarWidth, setSidebarWidth] = useState<number>(loadSidebarWidth);
  const onSidebarResize = (dx: number) =>
    setSidebarWidth((w) =>
      Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, w + dx)),
    );
  const persistSidebarWidth = () =>
    localStorage.setItem(SIDEBAR_WIDTH_KEY, String(sidebarWidth));
  const collectionTree = useMemo(
    () => buildCollectionTree(collections),
    [collections],
  );

  const isActive = (v: View) => JSON.stringify(view) === JSON.stringify(v);

  const onAddFolder = async (parentId: number | null = null) => {
    const libId = view.kind === "library" ? view.id : activeLibraryId;
    if (libId == null) {
      await notify({
        title: t("sidebar.addLibraryFirst"),
        tone: "warn",
      });
      return;
    }
    const targetLib = libraries.find((l) => l.id === libId);
    const parentName =
      parentId != null ? folders.find((f) => f.id === parentId)?.name : null;
    const name = await askInput({
      title: t("sidebar.folders"),
      message:
        parentName != null
          ? t("sidebar.promptChildFolder", { parent: parentName })
          : targetLib
            ? t("sidebar.promptFolderInLib", { lib: targetLib.name })
            : t("sidebar.promptFolder"),
      confirmLabel: t("common.create", { defaultValue: "作成" }),
    });
    if (!name?.trim()) return;
    await api.createFolder(name.trim(), parentId, libId);
    await refreshSidebar();
  };
  const onAddCollection = async (parentId: number | null = null) => {
    const parentName =
      parentId != null
        ? collections.find((c) => c.id === parentId)?.name
        : null;
    const name = await askInput({
      title: t("sidebar.collections"),
      message:
        parentName != null
          ? t("sidebar.promptChildCollection", { parent: parentName })
          : t("sidebar.promptCollection"),
      confirmLabel: t("common.create", { defaultValue: "作成" }),
    });
    if (!name?.trim()) return;
    await api.createCollection(name.trim(), parentId);
    await refreshSidebar();
  };
  const onDeleteFolder = async (id: number) => {
    if (
      !(await askConfirm({
        title: t("sidebar.confirmDeleteFolder"),
        danger: true,
        confirmLabel: t("common.delete", { defaultValue: "削除" }),
      }))
    )
      return;
    await api.deleteFolder(id);
    await refreshSidebar();
  };
  const onAddBoard = async () => {
    const libId = view.kind === "library" ? view.id : activeLibraryId;
    if (libId == null) {
      await notify({ title: t("sidebar.addLibraryFirst"), tone: "warn" });
      return;
    }
    const name = await askInput({
      title: t("sidebar.boards", { defaultValue: "ボード" }),
      message: t("sidebar.promptBoard", { defaultValue: "ボード名" }),
      confirmLabel: t("common.create", { defaultValue: "作成" }),
    });
    if (!name?.trim()) return;
    const id = await api.createBoard(name.trim(), libId);
    await refreshSidebar();
    setView({ kind: "board", id });
  };
  const onDeleteBoard = async (id: number) => {
    if (
      !(await askConfirm({
        title: t("sidebar.confirmDeleteBoard", {
          defaultValue: "このボードを削除しますか？",
        }),
        message: "画像はライブラリに残ります。",
        danger: true,
        confirmLabel: t("common.delete", { defaultValue: "削除" }),
      }))
    )
      return;
    await api.deleteBoard(id);
    await refreshSidebar();
  };
  const onDeleteCollection = async (id: number) => {
    if (
      !(await askConfirm({
        title: t("sidebar.confirmDeleteCollection"),
        danger: true,
        confirmLabel: t("common.delete", { defaultValue: "削除" }),
      }))
    )
      return;
    await api.deleteCollection(id);
    await refreshSidebar();
  };

  return (
    <aside
      style={{ width: sidebarWidth }}
      className="glass lit relative flex h-full shrink-0 flex-col overflow-y-auto border-r border-[var(--border)]"
    >
      <ResizeHandle
        edge="right"
        onResize={onSidebarResize}
        onEnd={persistSidebarWidth}
      />
      {/* Workspace header — shows the active library at-a-glance.
       * Clicking switches to the library view; long-press / right-click
       * could later cycle libraries. Replaces the previous "LIBRARY"
       * eyebrow with something that actually carries information. */}
      <WorkspaceHeader />
      <PinnedRail
        view={view}
        setView={setView}
        isActive={isActive}
      />

      {/* ── Organized: containers the user authors ─────────────── */}
      <SectionHeader
        icon={<LibraryIcon size={14} />}
        label={t("sidebar.libraries")}
        open={open.libraries}
        onToggle={() => setOpen((s) => ({ ...s, libraries: !s.libraries }))}
      />
      {open.libraries && (
        <div className="px-1">
          {libraries.length === 0 && <Empty>{t("sidebar.empty")}</Empty>}
          {libraries.map((lib) => {
            const cloud = libraryCloud[lib.id];
            const synced = cloud?.synced ?? false;
            return (
              <NavItem
                key={lib.id}
                icon={
                  lib.id === activeLibraryId ? (
                    <Check size={12} className="text-[var(--accent)]" />
                  ) : (
                    <LibraryIcon size={12} className="opacity-60" />
                  )
                }
                label={lib.name}
                count={lib.itemCount}
                active={isActive({ kind: "library", id: lib.id })}
                onClick={() => setView({ kind: "library", id: lib.id })}
                onAuxClick={() => setActiveLibrary(lib.id)}
                auxTitle={t("sidebar.makeActive")}
                badge={
                  synced ? (
                    <Cloud size={10} className="text-sky-300/90" />
                  ) : undefined
                }
                badgeTitle={
                  synced
                    ? t("sidebar.cloudSynced", {
                        provider: cloud?.provider ?? t("sidebar.cloudFallback"),
                      })
                    : undefined
                }
              />
            );
          })}
        </div>
      )}

      <SectionHeader
        icon={<FolderTree size={14} />}
        label={t("sidebar.folders")}
        open={open.folders}
        onToggle={() => setOpen((s) => ({ ...s, folders: !s.folders }))}
        onAdd={() => onAddFolder(null)}
      />
      {open.folders && (
        <div className="px-1">
          {folderTree.length === 0 && <Empty>{t("sidebar.emptyFolders")}</Empty>}
          <FolderTreeView
            nodes={folderTree}
            isActive={isActive}
            onSelect={(id) => setView({ kind: "folder", id })}
            onAddChild={(pid) => onAddFolder(pid)}
            onDelete={onDeleteFolder}
            onDrop={onDropToFolder}
            onContextMenu={(id, e) => {
              const folder = folders.find((f) => f.id === id);
              if (!folder) return;
              openContextMenu(e, [
                {
                  label: "開く",
                  icon: <FolderTree size={13} />,
                  onClick: () => setView({ kind: "folder", id }),
                },
                { kind: "separator" },
                {
                  label: "新規子フォルダ",
                  icon: <Plus size={13} />,
                  onClick: () => onAddFolder(id),
                },
                {
                  label: "名前を変更",
                  icon: <Pencil size={13} />,
                  onClick: async () => {
                    const next = await askInput({
                      title: "フォルダ名を変更",
                      initial: folder.name,
                      confirmLabel: "保存",
                    });
                    if (!next?.trim() || next.trim() === folder.name) return;
                    await api.renameFolder(id, next.trim());
                    await refreshSidebar();
                    showToast("フォルダ名を変更しました", "success");
                  },
                },
                { kind: "separator" },
                {
                  label: "削除",
                  icon: <Trash2 size={13} />,
                  danger: true,
                  onClick: () => onDeleteFolder(id),
                },
              ]);
            }}
          />
        </div>
      )}

      <SectionHeader
        icon={<Bookmark size={14} />}
        label={t("sidebar.collections")}
        open={open.collections}
        onToggle={() => setOpen((s) => ({ ...s, collections: !s.collections }))}
        onAdd={() => onAddCollection(null)}
      />
      {open.collections && (
        <div className="px-1">
          {collectionTree.length === 0 && <Empty>{t("sidebar.empty")}</Empty>}
          <CollectionTreeView
            nodes={collectionTree}
            isActive={isActive}
            onSelect={(id) => setView({ kind: "collection", id })}
            onAddChild={(pid) => onAddCollection(pid)}
            onDelete={onDeleteCollection}
            onDrop={onDropToCollection}
          />
        </div>
      )}

      <SectionHeader
        icon={<Layers size={14} className="text-[var(--accent)]" />}
        label={t("sidebar.boards", { defaultValue: "ボード" })}
        accent
        open={open.boards}
        onToggle={() => setOpen((s) => ({ ...s, boards: !s.boards }))}
        onAdd={onAddBoard}
      />
      {open.boards && (
        <div className="px-2 pb-1 pt-0.5">
          <button
            onClick={onCreateCharacterSet}
            className="group/btn flex w-full items-center gap-2 rounded-md border border-[var(--accent)]/25 bg-[var(--accent)]/[0.06] px-2 py-1.5 text-left text-[11.5px] text-[var(--text-dim)] transition hover:border-[var(--accent)]/50 hover:bg-[var(--accent)]/[0.12] hover:text-[var(--text)]"
            title="フォルダ + 6 ボード (mood/silhouette/anatomy/outfit/color/turnaround) + Character Bible を一括作成"
          >
            <Sparkles
              size={12}
              className="text-[var(--accent)] transition group-hover/btn:rotate-12"
            />
            <span className="flex-1 truncate">
              キャラクター設計セットを作成
            </span>
          </button>
        </div>
      )}
      {open.boards && (
        <div className="px-1">
          {boards.length === 0 ? (
            <button
              onClick={onAddBoard}
              className="group mx-1 mb-1 mt-1 flex w-[calc(100%-0.5rem)] flex-col items-stretch gap-1.5 rounded-lg border border-dashed border-[var(--accent)]/50 bg-gradient-to-br from-[var(--accent)]/[0.07] via-transparent to-transparent p-3 text-left transition hover:border-[var(--accent)] hover:from-[var(--accent)]/[0.12]"
            >
              <div className="flex items-center gap-2">
                <span className="grid size-7 place-items-center rounded-md bg-[var(--accent)]/15 text-[var(--accent)] transition group-hover:bg-[var(--accent)]/25">
                  <Plus size={14} strokeWidth={2.5} />
                </span>
                <span className="text-[12.5px] font-semibold text-[var(--text)]">
                  最初のボードを作る
                </span>
              </div>
              <p className="text-[10.5px] leading-snug text-[var(--text-dim)]">
                画像を自由に並べて、付箋・矢印・ペンで考えをまとめる無限キャンバス。
                <span className="text-[var(--text-muted)]">
                  PureRef + Miro 風。
                </span>
              </p>
            </button>
          ) : (
            boards.map((b) => (
              <NavItem
                key={b.id}
                icon={<Layers size={12} className="opacity-60" />}
                label={b.name}
                count={b.itemCount}
                active={isActive({ kind: "board", id: b.id })}
                onClick={() => setView({ kind: "board", id: b.id })}
                onDelete={() => onDeleteBoard(b.id)}
              />
            ))
          )}
        </div>
      )}

      <SectionHeader
        icon={<Sparkles size={14} />}
        label="スマートフォルダ"
        open={open.smart}
        onToggle={() => setOpen((s) => ({ ...s, smart: !s.smart }))}
        onAdd={() => {
          if (view.kind === "smart") return;
          void (async () => {
            const name = await askInput({
              title: "スマートフォルダを作成",
              message: "現在の検索 + フィルタを保存します。",
              placeholder: "名前",
              confirmLabel: "保存",
            });
            if (!name?.trim()) return;
            saveCurrentAsSmartFolder(name.trim());
          })();
        }}
      />
      {open.smart && (
        <div className="px-1">
          {smartFolders.length === 0 && (
            <div className="px-3 py-1.5 text-[10.5px] leading-snug text-[var(--text-muted)]">
              現在の検索/フィルタを + ボタンで保存。
            </div>
          )}
          {smartFolders.map((sf) => (
            <NavItem
              key={sf.id}
              icon={<Sparkles size={12} className="opacity-60" />}
              label={sf.name}
              active={isActive({ kind: "smart", id: sf.id })}
              onClick={() => applySmartFolder(sf.id)}
              onAuxClick={() => {
                void (async () => {
                  const next = await askInput({
                    title: "スマートフォルダ名を変更",
                    initial: sf.name,
                    confirmLabel: "保存",
                  });
                  if (next?.trim() && next.trim() !== sf.name) {
                    renameSmartFolder(sf.id, next.trim());
                  }
                })();
              }}
              auxTitle="名前変更"
              onDelete={() => deleteSmartFolder(sf.id)}
            />
          ))}
        </div>
      )}

      {/* ── Facets: tabs across one shared section. Tags / Sources /
       *    Authors used to be three vertical sections that each truncated
       *    at 30 — replaced with a single tab strip so the sidebar stays
       *    the same height regardless of how many facets exist. */}
      <FacetTabs
        tags={tags}
        sources={sourceSites}
        authors={authors}
        setView={setView}
        isActive={isActive}
        tagQuery={tagQuery}
        setTagQuery={setTagQuery}
        authorQuery={authorQuery}
        setAuthorQuery={setAuthorQuery}
        tagShowAll={tagShowAll}
        setTagShowAll={setTagShowAll}
        authorShowAll={authorShowAll}
        setAuthorShowAll={setAuthorShowAll}
      />
      <div className="pb-3" />
    </aside>
  );
}

/** Pinned rail — Home / All / Favorites / Duplicates / Trash.
 *
 * Pure typography. No icons, no rails, no chips, no gradient bars.
 * Active state distinguishes itself with type weight, foreground
 * color, and the subtlest possible bg (white at 3.5%). Following
 * Linear / Things / Notion at their most refined: the eye picks
 * out the active row from the column without any single visual
 * element shouting. Hover lifts the text a notch.
 *
 * Counts and shortcut hints are intentionally left off — adding
 * them brought the row back to "two-column busy". The user can
 * read a 5-row text list without help. */
function PinnedRail({
  setView,
  isActive,
}: {
  view: View;
  setView: (v: View) => void;
  isActive: (v: View) => boolean;
}) {
  const { t } = useTranslation();
  // Counts: only what we can read off existing store state. Linear's
  // sidebar shows counts where they're actionable (Backlog, Active)
  // and omits them where they aren't (Archive, Done) — same pattern.
  // Favorites / Trash totals aren't in the store today; we leave
  // those undefined rather than fake them.
  const libraries = useStore((s) => s.libraries);
  const activeLibraryId = useStore((s) => s.activeLibraryId);
  const duplicateGroups = useStore((s) => s.duplicateGroups);
  const activeLib = libraries.find((l) => l.id === activeLibraryId);

  const entries: {
    key: string;
    target: View;
    label: string;
    count?: number;
  }[] = [
    {
      key: "home",
      target: { kind: "home" },
      label: t("sidebar.home", { defaultValue: "ホーム" }),
    },
    {
      key: "all",
      target: { kind: "all" },
      label: t("sidebar.all"),
      count: activeLib?.itemCount,
    },
    {
      key: "favorites",
      target: { kind: "favorites" },
      label: t("sidebar.favorites"),
    },
    {
      key: "duplicates",
      target: { kind: "duplicates" },
      label: t("sidebar.duplicates"),
      count: duplicateGroups.length || undefined,
    },
    {
      key: "trash",
      target: { kind: "trash" },
      label: t("sidebar.trash", { defaultValue: "ゴミ箱" }),
    },
  ];

  return (
    <nav className="px-2 pt-2">
      {entries.map((e) => {
        const on = isActive(e.target);
        return (
          <button
            key={e.key}
            onClick={() => setView(e.target)}
            className={cn("row-base", on ? "row-active" : "row-idle")}
          >
            <span className="t-body flex-1 truncate">{e.label}</span>
            {e.count != null && e.count > 0 && (
              <span
                className={cn(
                  "num t-micro shrink-0 tabular-nums",
                  on ? "text-[var(--text-dim)]" : "text-[var(--text-muted)]",
                )}
              >
                {e.count.toLocaleString()}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}

type FacetTab = "tags" | "sources" | "authors";

function FacetTabs({
  tags,
  sources,
  authors,
  setView,
  isActive,
  tagQuery,
  setTagQuery,
  authorQuery,
  setAuthorQuery,
  tagShowAll,
  setTagShowAll,
  authorShowAll,
  setAuthorShowAll,
}: {
  tags: Tag[];
  sources: SourceFacet[];
  authors: SourceFacet[];
  setView: (v: View) => void;
  isActive: (v: View) => boolean;
  tagQuery: string;
  setTagQuery: (s: string) => void;
  authorQuery: string;
  setAuthorQuery: (s: string) => void;
  tagShowAll: boolean;
  setTagShowAll: (v: boolean) => void;
  authorShowAll: boolean;
  setAuthorShowAll: (v: boolean) => void;
}) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<FacetTab>(() => {
    const saved = localStorage.getItem("imagebox.sidebar.facetTab");
    return saved === "sources" || saved === "authors" ? saved : "tags";
  });
  const switchTab = (next: FacetTab) => {
    setTab(next);
    localStorage.setItem("imagebox.sidebar.facetTab", next);
  };

  const TabBtn = ({
    id,
    icon,
    label,
    count,
  }: {
    id: FacetTab;
    icon: React.ReactNode;
    label: string;
    count: number;
  }) => {
    const on = id === tab;
    return (
      <button
        onClick={() => switchTab(id)}
        className={cn(
          "t-micro inline-flex flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-1 transition-colors",
          on
            ? "bg-white/[0.07] text-[var(--text)]"
            : "text-[var(--text-muted)] hover:text-[var(--text-dim)]",
        )}
        title={`${label} (${count})`}
      >
        <span className="opacity-80">{icon}</span>
        <span className="truncate">{label}</span>
        {count > 0 && (
          <span className="num text-[10px] text-[var(--text-muted)]">
            {count}
          </span>
        )}
      </button>
    );
  };

  return (
    <div className="px-3">
      <div className="mb-1.5 flex items-center gap-0.5 rounded-lg border border-[var(--border)] bg-[var(--panel-2)] p-0.5">
        <TabBtn
          id="tags"
          icon={<TagIcon size={11} />}
          label={t("sidebar.tags")}
          count={tags.length}
        />
        <TabBtn
          id="sources"
          icon={<Globe size={11} />}
          label={t("sidebar.sources", { defaultValue: "リンク" })}
          count={sources.length}
        />
        <TabBtn
          id="authors"
          icon={<User size={11} />}
          label={t("sidebar.authors", { defaultValue: "作者" })}
          count={authors.length}
        />
      </div>
      {tab === "tags" && (
        <FacetChips
          items={tags.map((tg) => ({
            key: String(tg.id),
            label: tg.name,
            count: tg.itemCount,
            active: isActive({ kind: "tag", id: tg.id }),
            onClick: () => setView({ kind: "tag", id: tg.id }),
          }))}
          query={tagQuery}
          setQuery={setTagQuery}
          showAll={tagShowAll}
          setShowAll={setTagShowAll}
          placeholder={t("sidebar.searchTags", { defaultValue: "タグを検索…" })}
          emptyText={t("sidebar.empty")}
        />
      )}
      {tab === "sources" && (
        <div className="-mx-2 px-1 pt-1">
          {sources.length === 0 && <Empty>{t("sidebar.empty")}</Empty>}
          {sources.slice(0, 100).map((s) => (
            <NavItem
              key={s.name}
              icon={<Globe size={12} className="opacity-60" />}
              label={s.name}
              count={s.itemCount}
              active={isActive({ kind: "source", site: s.name })}
              onClick={() => setView({ kind: "source", site: s.name })}
            />
          ))}
        </div>
      )}
      {tab === "authors" && (
        <FacetChips
          items={authors.map((a) => ({
            key: a.name,
            label: a.name,
            count: a.itemCount,
            active: isActive({ kind: "author", name: a.name }),
            onClick: () => setView({ kind: "author", name: a.name }),
          }))}
          query={authorQuery}
          setQuery={setAuthorQuery}
          showAll={authorShowAll}
          setShowAll={setAuthorShowAll}
          placeholder={t("sidebar.searchAuthors", {
            defaultValue: "作者を検索…",
          })}
          emptyText={t("sidebar.empty")}
        />
      )}
    </div>
  );
}

interface ChipItem {
  key: string;
  label: string;
  count: number;
  active: boolean;
  onClick: () => void;
}

function FacetChips({
  items,
  query,
  setQuery,
  showAll,
  setShowAll,
  placeholder,
  emptyText,
}: {
  items: ChipItem[];
  query: string;
  setQuery: (v: string) => void;
  showAll: boolean;
  setShowAll: (v: boolean) => void;
  placeholder: string;
  emptyText: string;
}) {
  const { t } = useTranslation();
  const q = query.trim().toLowerCase();
  const filtered = q
    ? items.filter((it) => it.label.toLowerCase().includes(q))
    : items;
  const COLLAPSED_LIMIT = 30;
  const truncated = !showAll && !q && filtered.length > COLLAPSED_LIMIT;
  const visible = truncated ? filtered.slice(0, COLLAPSED_LIMIT) : filtered;

  return (
    <div className="px-2 pt-1">
      {items.length > 8 && (
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={placeholder}
          className="mb-1.5 w-full rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-2 py-1 text-[11px] text-[var(--text)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
        />
      )}
      {filtered.length === 0 ? (
        <div className="px-1 py-1 text-[11px] text-[var(--text-dim)]/70">
          {emptyText}
        </div>
      ) : (
        <div className="flex flex-wrap gap-1">
          {visible.map((it) => (
            <button
              key={it.key}
              onClick={it.onClick}
              title={`${it.label} · ${it.count}`}
              className={cn(
                "group inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-[2px] text-[11px] leading-tight transition",
                it.active
                  ? "border-[var(--accent)]/70 bg-[var(--accent)]/20 text-white"
                  : "border-[var(--border)] bg-[var(--panel-2)] text-[var(--text-dim)] hover:border-[var(--accent)]/40 hover:bg-[var(--accent)]/10 hover:text-white",
              )}
            >
              <span className="truncate">{it.label}</span>
              <span
                className={cn(
                  "tabular-nums text-[9.5px]",
                  it.active ? "text-white/80" : "text-[var(--text-muted)]",
                )}
              >
                {it.count}
              </span>
            </button>
          ))}
        </div>
      )}
      {truncated && (
        <button
          onClick={() => setShowAll(true)}
          className="mt-1.5 px-1 text-[10.5px] text-[var(--accent)] hover:underline"
        >
          {t("sidebar.showAll", {
            defaultValue: "すべて表示 ({{count}})",
            count: filtered.length,
          })}
        </button>
      )}
      {!truncated && showAll && filtered.length > COLLAPSED_LIMIT && (
        <button
          onClick={() => setShowAll(false)}
          className="mt-1.5 px-1 text-[10.5px] text-[var(--text-dim)] hover:underline"
        >
          {t("sidebar.showLess", { defaultValue: "閉じる" })}
        </button>
      )}
    </div>
  );
}

interface FolderNode {
  folder: Folder;
  children: FolderNode[];
}
interface CollectionNode {
  collection: Collection;
  children: CollectionNode[];
}

function buildFolderTree(folders: Folder[]): FolderNode[] {
  const byId = new Map<number, FolderNode>();
  for (const f of folders) byId.set(f.id, { folder: f, children: [] });
  const roots: FolderNode[] = [];
  for (const node of byId.values()) {
    const pid = node.folder.parentId;
    if (pid != null && byId.has(pid)) byId.get(pid)!.children.push(node);
    else roots.push(node);
  }
  const sortRec = (ns: FolderNode[]) => {
    ns.sort((a, b) => a.folder.name.localeCompare(b.folder.name));
    for (const n of ns) sortRec(n.children);
  };
  sortRec(roots);
  return roots;
}

function buildCollectionTree(cols: Collection[]): CollectionNode[] {
  const byId = new Map<number, CollectionNode>();
  for (const c of cols) byId.set(c.id, { collection: c, children: [] });
  const roots: CollectionNode[] = [];
  for (const node of byId.values()) {
    const pid = node.collection.parentId;
    if (pid != null && byId.has(pid)) byId.get(pid)!.children.push(node);
    else roots.push(node);
  }
  const sortRec = (ns: CollectionNode[]) => {
    ns.sort((a, b) => a.collection.name.localeCompare(b.collection.name));
    for (const n of ns) sortRec(n.children);
  };
  sortRec(roots);
  return roots;
}

function FolderTreeView({
  nodes,
  isActive,
  onSelect,
  onAddChild,
  onDelete,
  onDrop,
  onContextMenu,
}: {
  nodes: FolderNode[];
  /** Unused: kept for backward compatibility; nesting comes from JSX structure. */
  depth?: number;
  isActive: (v: View) => boolean;
  onSelect: (id: number) => void;
  onAddChild: (parentId: number) => void;
  onDelete: (id: number) => void;
  onDrop: (id: number, e: React.DragEvent) => void;
  onContextMenu?: (id: number, e: React.MouseEvent) => void;
}) {
  return (
    <>
      {nodes.map((n) => (
        <FolderBranch
          key={n.folder.id}
          node={n}
          isActive={isActive}
          onSelect={onSelect}
          onAddChild={onAddChild}
          onDelete={onDelete}
          onDrop={onDrop}
          onContextMenu={onContextMenu}
        />
      ))}
    </>
  );
}

function FolderBranch({
  node,
  isActive,
  onSelect,
  onAddChild,
  onDelete,
  onDrop,
  onContextMenu,
}: {
  node: FolderNode;
  isActive: (v: View) => boolean;
  onSelect: (id: number) => void;
  onAddChild: (parentId: number) => void;
  onDelete: (id: number) => void;
  onDrop: (id: number, e: React.DragEvent) => void;
  onContextMenu?: (id: number, e: React.MouseEvent) => void;
}) {
  const hasChildren = node.children.length > 0;
  const containsActive = useMemo(
    () => subtreeContainsActiveFolder(node, isActive),
    [node, isActive],
  );
  const [expanded, setExpanded] = usePersistedExpansion(
    `folder:${node.folder.id}`,
    true,
  );
  // Auto-expand on transition: when a descendant becomes active, force-open
  // ONCE so the user can see it. After that, respect the user's manual
  // collapse — they wanted that branch closed and we don't fight them.
  const wasContaining = useRef(containsActive);
  useEffect(() => {
    if (containsActive && !wasContaining.current) setExpanded(true);
    wasContaining.current = containsActive;
  }, [containsActive, setExpanded]);
  return (
    <Branch
      label={node.folder.name}
      count={node.folder.itemCount}
      hasChildren={hasChildren}
      expanded={expanded}
      onToggle={() => setExpanded((v) => !v)}
      icon={
        hasChildren && expanded ? (
          <FolderOpenIcon size={13} />
        ) : (
          <FolderIcon size={13} />
        )
      }
      active={isActive({ kind: "folder", id: node.folder.id })}
      onSelect={() => onSelect(node.folder.id)}
      onAddChild={() => onAddChild(node.folder.id)}
      onDelete={() => onDelete(node.folder.id)}
      onDrop={(e) => onDrop(node.folder.id, e)}
      onContextMenu={
        onContextMenu ? (e) => onContextMenu(node.folder.id, e) : undefined
      }
    >
      {hasChildren && expanded && (
        <FolderTreeView
          nodes={node.children}
          isActive={isActive}
          onSelect={onSelect}
          onAddChild={onAddChild}
          onDelete={onDelete}
          onDrop={onDrop}
          onContextMenu={onContextMenu}
        />
      )}
    </Branch>
  );
}

function CollectionTreeView({
  nodes,
  isActive,
  onSelect,
  onAddChild,
  onDelete,
  onDrop,
}: {
  nodes: CollectionNode[];
  depth?: number;
  isActive: (v: View) => boolean;
  onSelect: (id: number) => void;
  onAddChild: (parentId: number) => void;
  onDelete: (id: number) => void;
  onDrop: (id: number, e: React.DragEvent) => void;
}) {
  return (
    <>
      {nodes.map((n) => (
        <CollectionBranch
          key={n.collection.id}
          node={n}
          isActive={isActive}
          onSelect={onSelect}
          onAddChild={onAddChild}
          onDelete={onDelete}
          onDrop={onDrop}
        />
      ))}
    </>
  );
}

function CollectionBranch({
  node,
  isActive,
  onSelect,
  onAddChild,
  onDelete,
  onDrop,
}: {
  node: CollectionNode;
  isActive: (v: View) => boolean;
  onSelect: (id: number) => void;
  onAddChild: (parentId: number) => void;
  onDelete: (id: number) => void;
  onDrop: (id: number, e: React.DragEvent) => void;
}) {
  const hasChildren = node.children.length > 0;
  const containsActive = useMemo(
    () => subtreeContainsActiveCollection(node, isActive),
    [node, isActive],
  );
  const [expanded, setExpanded] = usePersistedExpansion(
    `collection:${node.collection.id}`,
    true,
  );
  const wasContaining = useRef(containsActive);
  useEffect(() => {
    if (containsActive && !wasContaining.current) setExpanded(true);
    wasContaining.current = containsActive;
  }, [containsActive, setExpanded]);
  const active = isActive({ kind: "collection", id: node.collection.id });
  return (
    <Branch
      label={node.collection.name}
      count={node.collection.itemCount}
      hasChildren={hasChildren}
      expanded={expanded}
      onToggle={() => setExpanded((v) => !v)}
      icon={active ? <BookmarkCheck size={13} /> : <Bookmark size={13} />}
      active={active}
      onSelect={() => onSelect(node.collection.id)}
      onAddChild={() => onAddChild(node.collection.id)}
      onDelete={() => onDelete(node.collection.id)}
      onDrop={(e) => onDrop(node.collection.id, e)}
    >
      {hasChildren && expanded && (
        <CollectionTreeView
          nodes={node.children}
          isActive={isActive}
          onSelect={onSelect}
          onAddChild={onAddChild}
          onDelete={onDelete}
          onDrop={onDrop}
        />
      )}
    </Branch>
  );
}

function subtreeContainsActiveFolder(
  node: FolderNode,
  isActive: (v: View) => boolean,
): boolean {
  if (isActive({ kind: "folder", id: node.folder.id })) return true;
  return node.children.some((c) => subtreeContainsActiveFolder(c, isActive));
}

function subtreeContainsActiveCollection(
  node: CollectionNode,
  isActive: (v: View) => boolean,
): boolean {
  if (isActive({ kind: "collection", id: node.collection.id })) return true;
  return node.children.some((c) =>
    subtreeContainsActiveCollection(c, isActive),
  );
}

/* Generic tree branch row. Ownership of icon/labels/state lives in the
 * specific FolderBranch/CollectionBranch wrappers; this component only
 * renders the row + (optional) nested children container with a vertical
 * guide line down its left edge — Finder/VS Code/Linear style. */
function Branch({
  label,
  count,
  hasChildren,
  expanded,
  onToggle,
  icon,
  active,
  onSelect,
  onAddChild,
  onDelete,
  onDrop,
  onContextMenu,
  children,
}: {
  label: string;
  count: number;
  hasChildren: boolean;
  expanded: boolean;
  onToggle: () => void;
  icon: React.ReactNode;
  active: boolean;
  onSelect: () => void;
  onAddChild: () => void;
  onDelete: () => void;
  onDrop: (e: React.DragEvent) => void;
  onContextMenu?: (e: React.MouseEvent) => void;
  children?: React.ReactNode;
}) {
  const { t } = useTranslation();
  const [dragOver, setDragOver] = useState(false);
  // Browse-friendly click model:
  //   - Click row body or chevron → toggle expansion (when there are children).
  //     Plain leaves with no children fall through to select.
  //   - Double-click row → navigate (switch the active view).
  //   - Click the icon → also navigates, so users always have a one-click path
  //     to selection without losing the browse-without-switching default.
  // This matches macOS Finder's "List" view and resolves the long-standing
  // complaint that browsing the tree forced you to leave your current view.
  const onRowClick = (_e: React.MouseEvent) => {
    if (hasChildren) onToggle();
    else onSelect();
  };
  return (
    <div className="select-none">
      <div
        onClick={onRowClick}
        onDoubleClick={(e) => {
          e.stopPropagation();
          onSelect();
        }}
        onContextMenu={onContextMenu}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          e.dataTransfer.dropEffect = "copy";
          if (!dragOver) setDragOver(true);
        }}
        onDragEnter={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setDragOver(false);
          onDrop(e);
        }}
        title={
          hasChildren
            ? `${label} — クリックで展開、ダブルクリックで開く`
            : label
        }
        className={cn(
          "group row-base mx-1 gap-1",
          active ? "row-active" : "row-idle",
          dragOver &&
            "bg-[var(--accent)]/25 ring-1 ring-inset ring-[var(--accent)]/60",
        )}
      >
        {/* Chevron column: always reserved (16px) so labels align across leaves and parents */}
        {hasChildren ? (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onToggle();
            }}
            className="grid size-4 shrink-0 place-items-center rounded text-[var(--text-muted)] transition-colors hover:bg-white/10 hover:text-[var(--text)]"
            title={expanded ? t("sidebar.collapse") : t("sidebar.expand")}
            aria-label={expanded ? t("sidebar.collapse") : t("sidebar.expand")}
          >
            {expanded ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
          </button>
        ) : (
          <span className="size-4 shrink-0" aria-hidden />
        )}
        <span
          className={cn(
            "flex size-3.5 shrink-0 items-center justify-center transition-colors",
            active
              ? "text-[var(--text-dim)]"
              : "text-[var(--text-muted)] group-hover:text-[var(--text-dim)]",
          )}
        >
          {icon}
        </span>
        <span className="flex-1 truncate">{label}</span>
        {/* Count chip */}
        {count > 0 && (
          <span
            className={cn(
              "shrink-0 rounded-full px-1.5 py-px text-[10.5px] tabular-nums tracking-normal transition-colors",
              active
                ? "bg-[var(--accent)]/20 text-[var(--accent)]"
                : "text-[var(--text-muted)] group-hover:text-[var(--text-dim)]",
            )}
          >
            {count}
          </span>
        )}
        {/* Hover actions: appear on row hover, never push the label */}
        <div className="ml-1 flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
          <button
            onClick={(e) => {
              e.stopPropagation();
              onAddChild();
            }}
            className="grid size-5 place-items-center rounded text-[var(--text-muted)] hover:bg-white/10 hover:text-[var(--accent)]"
            title={t("sidebar.addChild")}
          >
            <Plus size={11} />
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              onDelete();
            }}
            className="grid size-5 place-items-center rounded text-[var(--text-muted)] hover:bg-white/10 hover:text-[var(--danger)]"
            title={t("common.delete", { defaultValue: "削除" })}
          >
            <Trash2 size={10} />
          </button>
        </div>
      </div>
      {hasChildren && expanded && children && (
        <div
          className="relative ml-[14px] border-l border-[var(--border)] pl-0"
          aria-hidden={!expanded}
        >
          {children}
        </div>
      )}
    </div>
  );
}

function NavItem({
  icon,
  label,
  count,
  active,
  onClick,
  onDelete,
  onAuxClick,
  auxTitle,
  onAddChild,
  onDrop,
  onContextMenu,
  badge,
  badgeTitle,
}: {
  icon: React.ReactNode;
  label: string;
  count?: number;
  active?: boolean;
  onClick: () => void;
  onDelete?: () => void;
  onAuxClick?: () => void;
  auxTitle?: string;
  onAddChild?: () => void;
  onDrop?: (e: React.DragEvent) => void;
  onContextMenu?: (e: React.MouseEvent) => void;
  badge?: React.ReactNode;
  badgeTitle?: string;
}) {
  const { t } = useTranslation();
  const [dragOver, setDragOver] = useState(false);
  return (
    <div
      onClick={onClick}
      onContextMenu={onContextMenu}
      onDragOver={
        onDrop
          ? (e) => {
              e.preventDefault();
              e.stopPropagation();
              e.dataTransfer.dropEffect = "copy";
              if (!dragOver) setDragOver(true);
            }
          : undefined
      }
      onDragEnter={
        onDrop
          ? (e) => {
              e.preventDefault();
              setDragOver(true);
            }
          : undefined
      }
      onDragLeave={onDrop ? () => setDragOver(false) : undefined}
      onDrop={
        onDrop
          ? (e) => {
              e.preventDefault();
              e.stopPropagation();
              setDragOver(false);
              onDrop(e);
            }
          : undefined
      }
      className={cn(
        "group row-base mx-2",
        active ? "row-active" : "row-idle",
        dragOver &&
          "bg-[var(--accent)]/15 outline outline-1 -outline-offset-1 outline-[var(--accent)]/55",
      )}
    >
      <span
        className={cn(
          "flex h-3.5 w-3.5 shrink-0 items-center justify-center transition-colors",
          active
            ? "text-[var(--text-dim)]"
            : "text-[var(--text-muted)] group-hover:text-[var(--text-dim)]",
        )}
      >
        {icon}
      </span>
      <span className="flex-1 truncate">{label}</span>
      {badge && (
        <span title={badgeTitle} className="inline-flex shrink-0 items-center">
          {badge}
        </span>
      )}
      {count != null && (
        <span
          className={cn(
            "num shrink-0 text-[10.5px]",
            active
              ? "text-[var(--text-dim)]"
              : "text-[var(--text-muted)]",
          )}
        >
          {count}
        </span>
      )}
      {onAddChild && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            onAddChild();
          }}
          className="hidden rounded p-0.5 text-[var(--text-dim)] hover:bg-white/10 hover:text-white group-hover:block"
          title={t("sidebar.addChild")}
        >
          <Plus size={11} />
        </button>
      )}
      {onAuxClick && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            onAuxClick();
          }}
          className="hidden rounded p-0.5 text-[var(--text-dim)] hover:bg-white/10 hover:text-[var(--accent)] group-hover:block"
          title={auxTitle ?? ""}
        >
          <Check size={12} />
        </button>
      )}
      {onDelete && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
          className="hidden rounded p-0.5 text-[var(--text-dim)] hover:bg-white/10 hover:text-[var(--danger)] group-hover:block"
          title={t("sidebar.delete")}
        >
          <Trash2 size={12} />
        </button>
      )}
    </div>
  );
}

function SectionHeader({
  icon: _icon,
  label,
  count,
  open,
  onToggle,
  onAdd,
  accent,
}: {
  icon: React.ReactNode;
  label: string;
  count?: number;
  open: boolean;
  onToggle: () => void;
  onAdd?: () => void;
  /** When true, the header label is colored with the brand accent so
   *  this section reads as a feature-call-out (used for Boards). */
  accent?: boolean;
}) {
  const { t } = useTranslation();
  // Section labels are Zone 3 metadata, not headlines. Following
  // Linear: tiny, dim, no decoration. Spacing above (mt-5) is what
  // signals "new section", not a typographic flourish. Chevron stays
  // hidden until hover so it doesn't add visual noise on the
  // resting row.
  return (
    <div className="group/section mt-4 px-3">
      <div className="flex items-center pl-2 pr-1">
        <button
          onClick={onToggle}
          className={cn(
            "t-micro flex flex-1 items-center gap-1 transition-colors",
            accent
              ? "text-[var(--accent)] hover:text-[var(--accent-hover)]"
              : "text-[var(--text-muted)] hover:text-[var(--text-dim)]",
          )}
        >
          <span>{label}</span>
          {count != null && count > 0 && (
            <span className="num ml-1 tabular-nums text-[var(--text-muted)]/70">
              {count}
            </span>
          )}
          <span
            aria-hidden
            className="ml-auto pl-2 text-[var(--text-muted)]/0 transition-colors group-hover/section:text-[var(--text-muted)]"
          >
            {open ? <ChevronDown size={9} /> : <ChevronRight size={9} />}
          </span>
        </button>
        {onAdd && (
          <button
            onClick={onAdd}
            className={cn(
              "ml-1 grid size-5 place-items-center rounded transition",
              accent
                ? "text-[var(--accent)]/85 hover:bg-[var(--accent)]/15 hover:text-[var(--accent)]"
                : "text-[var(--text-muted)] opacity-0 group-hover/section:opacity-100 hover:bg-white/10 hover:text-[var(--accent)]",
            )}
            title={t("sidebar.newSection", { label })}
          >
            <Plus size={12} />
          </button>
        )}
      </div>
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <div className="px-4 py-1.5 text-xs text-[var(--text-dim)]/70">{children}</div>;
}

/**
 * Compact workspace header at the very top of the sidebar. Shows the
 * active library with a status dot (synced / local), item count, and
 * a switcher chevron that opens a dropdown of all libraries. Replaces
 * the previous bare "LIBRARY" eyebrow which carried no information.
 */
function WorkspaceHeader() {
  const { t } = useTranslation();
  const libraries = useStore((s) => s.libraries);
  const activeLibraryId = useStore((s) => s.activeLibraryId);
  const setActiveLibrary = useStore((s) => s.setActiveLibrary);
  const libraryCloud = useStore((s) => s.libraryCloud);
  const setView = useStore((s) => s.setView);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open]);

  const active = libraries.find((l) => l.id === activeLibraryId) ?? libraries[0];
  if (!active) {
    return (
      <div className="border-b border-[var(--border)] px-3 py-2.5 text-[10.5px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">
        {t("sidebar.library")}
      </div>
    );
  }
  const cloud = libraryCloud[active.id];
  const synced = cloud?.synced ?? false;

  // Zone 1 — Identity. The workspace switcher reads as the panel's
  // address: workspace name in t-key (the largest type used in the
  // sidebar), a chevron to indicate "this opens", and a hairline
  // below to seal the zone boundary. No avatar, no gradient, no
  // dropdown corner glow — those are all "billboard" moves the
  // previous attempts kept reaching for.
  return (
    <div ref={ref} className="relative shrink-0 border-b border-[var(--border)] px-4 pb-3 pt-4">
      <button
        onClick={() => setOpen((v) => !v)}
        className="group flex w-full items-center gap-2 text-left transition-colors"
      >
        <span className="t-key min-w-0 flex-1 truncate font-medium tracking-tight text-[var(--text)]">
          {active.name}
        </span>
        {synced && (
          <span
            aria-hidden
            title={cloud?.provider ?? "cloud"}
            className="size-1.5 shrink-0 rounded-full bg-[var(--accent-2)]/70"
          />
        )}
        <ChevronDown
          size={12}
          className={cn(
            "shrink-0 text-[var(--text-muted)] transition group-hover:text-[var(--text-dim)]",
            open && "rotate-180",
          )}
        />
      </button>
      {open && (
        <div className="absolute left-3 right-3 top-full z-30 mt-1 overflow-hidden rounded-md border border-[var(--border-strong)] bg-[var(--panel-solid)] shadow-xl">
          {libraries.map((lib) => {
            const isActive = lib.id === active.id;
            return (
              <button
                key={lib.id}
                onClick={() => {
                  setActiveLibrary(lib.id);
                  setView({ kind: "library", id: lib.id });
                  setOpen(false);
                }}
                className={cn(
                  "t-body flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left transition",
                  isActive
                    ? "text-[var(--accent)]"
                    : "text-[var(--text)] hover:bg-white/[0.04]",
                )}
              >
                <span className="min-w-0 flex-1 truncate">{lib.name}</span>
                <span className="num t-micro shrink-0 text-[var(--text-muted)]">
                  {lib.itemCount.toLocaleString()}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
