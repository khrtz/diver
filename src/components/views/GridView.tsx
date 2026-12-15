import { useTranslation } from "react-i18next";
import { Search, Sparkles, Inbox, ImageOff } from "lucide-react";
import { useStore } from "../../store";
import { api } from "../../api";
import MasonryView from "./MasonryView";
import GridSquareView from "./GridSquareView";
import ListView from "./ListView";
import DuplicatesView from "./DuplicatesView";
import BoardView from "./board/BoardView";
import PreviewView from "./PreviewView";
import ExplorerView from "./explorer";
import TimelineView from "./TimelineView";
import HomeView from "./HomeView";
import { setDragIds } from "../../lib/dnd";

export default function GridView() {
  const items = useStore((s) => s.items);
  const loading = useStore((s) => s.loading);
  const selectedId = useStore((s) => s.selectedId);
  const selectedIds = useStore((s) => s.selectedIds);
  const select = useStore((s) => s.select);
  const toggleSelect = useStore((s) => s.toggleSelect);
  const extendSelectTo = useStore((s) => s.extendSelectTo);
  const refreshItems = useStore((s) => s.refreshItems);
  const openLightbox = useStore((s) => s.openLightbox);
  const viewMode = useStore((s) => s.viewMode);
  const groupBySource = useStore((s) => s.groupBySource);
  const view = useStore((s) => s.view);

  if (loading && items.length === 0) {
    return (
      <div className="h-full overflow-hidden p-6">
        <div className="grid grid-cols-4 gap-3">
          {Array.from({ length: 12 }).map((_, i) => (
            <div
              key={i}
              className="skeleton aspect-[4/5] rounded-xl"
            />
          ))}
        </div>
      </div>
    );
  }

  if (items.length === 0 && view.kind !== "board") {
    return <EmptyState view={view} search={useStore.getState().search} />;
  }

  const onSelect = (id: number, e?: React.MouseEvent) => {
    if (e?.shiftKey) extendSelectTo(id);
    else if (e?.metaKey || e?.ctrlKey) toggleSelect(id);
    else void select(id);
  };
  const onActivate = async (id: number) => {
    await select(id);
    openLightbox();
  };
  const onThumbReady = () => refreshItems();

  const onDragStartItem = (id: number, e: React.DragEvent) => {
    // Read fresh state at drag time — closures from useStore selectors may be
    // stale immediately after a multi-select click.
    const current = useStore.getState().selectedIds;
    const ids = current.has(id) ? Array.from(current) : [id];
    if (!current.has(id)) {
      void select(id);
    }
    setDragIds(e, ids);
    e.dataTransfer.effectAllowed = "copy";
  };

  const props = {
    items,
    selectedId,
    selectedIds,
    onSelect,
    onActivate,
    onThumbReady,
    onDragStartItem,
    groupBySource,
  };

  if (view.kind === "duplicates")
    return (
      <DuplicatesView
        items={items}
        selectedId={selectedId}
        selectedIds={selectedIds}
        onSelect={onSelect}
        onActivate={onActivate}
        onThumbReady={onThumbReady}
        onDragStartItem={onDragStartItem}
      />
    );
  if (view.kind === "board") return <BoardView boardId={view.id} />;
  const main =
    viewMode === "explorer" ? (
      <ExplorerView {...props} />
    ) : viewMode === "preview" ? (
      <PreviewView {...props} />
    ) : viewMode === "grid" ? (
      <GridSquareView {...props} />
    ) : viewMode === "list" ? (
      <ListView {...props} />
    ) : viewMode === "timeline" ? (
      <TimelineView {...props} />
    ) : (
      <MasonryView {...props} />
    );
  if (view.kind === "trash") {
    return (
      <div className="flex h-full flex-col">
        <TrashToolbar />
        <div className="flex-1 overflow-hidden">{main}</div>
      </div>
    );
  }
  // Home (Atelier) view is opt-in — accessed from the sidebar "ホーム"
  // entry rather than being the default "all" landing.
  if (view.kind === "home") {
    return (
      <div className="size-full overflow-y-auto" data-grid-scroller>
        <HomeView />
      </div>
    );
  }
  return main;
}

/* Contextual empty state. The visual & message change based on the view kind
 * and whether the user has an active search — no generic "nothing here" page. */
function EmptyState({
  view,
  search,
}: {
  view: ReturnType<typeof useStore.getState>["view"];
  search: string;
}) {
  const { t } = useTranslation();
  const openUrlImport = useStore((s) => s.openUrlImport);

  const hasSearch = !!search.trim();

  // Resolve icon, headline, and copy from the current context.
  let icon: React.ReactNode = <Sparkles size={28} className="text-[var(--accent)]" />;
  let title = t("grid.emptyTitle");
  let desc = t("grid.emptyDesc");
  let cta: React.ReactNode = null;

  if (hasSearch) {
    icon = <Search size={26} className="text-[var(--accent-2)]" />;
    title = t("grid.emptySearchTitle", {
      defaultValue: "「{{q}}」に一致するものが見つかりません",
      q: search,
    });
    desc = t("grid.emptySearchDesc", {
      defaultValue: "別のキーワード、またはセマンティック検索を試してください。",
    });
  } else if (view.kind === "trash") {
    icon = <ImageOff size={26} className="text-[var(--text-dim)]" />;
    title = t("grid.emptyTrashTitle", { defaultValue: "ゴミ箱は空です" });
    desc = t("grid.emptyTrashDesc", {
      defaultValue: "削除したアイテムはここに 30 日間保管されます。",
    });
  } else if (view.kind === "favorites") {
    icon = <Sparkles size={26} className="text-yellow-400" />;
    title = t("grid.emptyFavTitle", { defaultValue: "まだお気に入りはありません" });
    desc = t("grid.emptyFavDesc", {
      defaultValue: "気に入ったアイテムに F でスターを付けると、ここに集まります。",
    });
  } else if (view.kind === "folder" || view.kind === "collection") {
    icon = <Inbox size={26} className="text-[var(--text-dim)]" />;
    title = t("grid.emptyFolderTitle", {
      defaultValue: "このフォルダは空です",
    });
    desc = t("grid.emptyFolderDesc", {
      defaultValue: "ドラッグ&ドロップで画像を入れるか、URL から取り込みできます。",
    });
    cta = (
      <button
        onClick={openUrlImport}
        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--accent)]/40 bg-[var(--accent)]/12 px-3 text-[12px] font-medium text-[var(--accent)] hover:bg-[var(--accent)]/20"
      >
        URL から取り込み
      </button>
    );
  } else {
    cta = (
      <div className="text-[11.5px] text-[var(--text-muted)]">
        {t("grid.emptyHint", {
          defaultValue: "画像をどこからでもドラッグ&ドロップ — クリップボードからの貼り付けも検出します。",
        })}
      </div>
    );
  }

  return (
    <div className="grid h-full place-items-center px-8">
      <div className="-mt-8 flex max-w-sm flex-col items-center text-center">
        <span className="mb-5 text-[var(--text-muted)]/60" aria-hidden>
          {icon}
        </span>
        <div className="t-key font-medium text-[var(--text)]">{title}</div>
        <div className="t-body mt-1.5 leading-relaxed text-[var(--text-dim)]">
          {desc}
        </div>
        {cta && <div className="mt-5">{cta}</div>}
      </div>
    </div>
  );
}

function TrashToolbar() {
  const { t } = useTranslation();
  const items = useStore((s) => s.items);
  const refreshItems = useStore((s) => s.refreshItems);
  const refreshSidebar = useStore((s) => s.refreshSidebar);
  const activeLibraryId = useStore((s) => s.activeLibraryId);

  const onEmpty = async () => {
    const { askConfirm } = await import("../common/Dialog");
    if (
      !(await askConfirm({
        title: t("trash.confirmEmpty", {
          defaultValue: "ゴミ箱を空にしますか？",
        }),
        message: "ファイルがディスクから完全に削除され、復元できません。",
        danger: true,
        confirmLabel: "空にする",
      }))
    )
      return;
    await api.emptyTrash(activeLibraryId);
    await Promise.all([refreshItems(), refreshSidebar()]);
  };

  return (
    <div className="flex shrink-0 items-center gap-2 border-b border-[var(--border)] bg-[var(--panel)] px-3 py-2">
      <span className="text-[12px] text-[var(--text-dim)]">
        {t("trash.summary", {
          count: items.length,
          defaultValue: `ゴミ箱: ${items.length} 件`,
        })}
      </span>
      <button
        onClick={onEmpty}
        disabled={items.length === 0}
        className="ml-auto inline-flex items-center gap-1 rounded-md border border-[var(--danger)]/40 bg-[var(--danger)]/10 px-2.5 py-1 text-[12px] font-medium text-[var(--danger)] hover:bg-[var(--danger)]/20 disabled:opacity-40"
      >
        {t("trash.emptyAction", { defaultValue: "ゴミ箱を空にする" })}
      </button>
    </div>
  );
}
