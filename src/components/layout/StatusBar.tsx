import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Loader2 } from "lucide-react";
import { useStore } from "../../store";
import { useActivity } from "../../activity";
import { formatBytes } from "../../lib/utils";

export default function StatusBar() {
  const { t } = useTranslation();
  const items = useStore((s) => s.items);
  const selectedIds = useStore((s) => s.selectedIds);
  const view = useStore((s) => s.view);
  const libraries = useStore((s) => s.libraries);
  const activeLibraryId = useStore((s) => s.activeLibraryId);
  const folders = useStore((s) => s.folders);
  const collections = useStore((s) => s.collections);
  const tags = useStore((s) => s.tags);
  const boards = useStore((s) => s.boards);
  const searchMode = useStore((s) => s.searchMode);
  const search = useStore((s) => s.search);

  const sessions = useActivity((a) => a.sessions);
  const order = useActivity((a) => a.order);
  const runningSession = useMemo(() => {
    for (const id of order) {
      const s = sessions[id];
      if (s && s.status === "running") return s;
    }
    return null;
  }, [sessions, order]);

  const totalBytes = useMemo(
    () => items.reduce((sum, it) => sum + (it.sizeBytes ?? 0), 0),
    [items],
  );
  const selectionBytes = useMemo(() => {
    if (selectedIds.size === 0) return 0;
    let n = 0;
    for (const it of items) if (selectedIds.has(it.id)) n += it.sizeBytes ?? 0;
    return n;
  }, [items, selectedIds]);

  const viewLabel = (() => {
    switch (view.kind) {
      case "home":
        return t("sidebar.home", { defaultValue: "ホーム" });
      case "all":
        return t("statusBar.all");
      case "favorites":
        return t("statusBar.favorites");
      case "duplicates":
        return t("statusBar.duplicates");
      case "trash":
        return t("sidebar.trash", { defaultValue: "ゴミ箱" });
      case "library":
        return libraries.find((l) => l.id === view.id)?.name ?? t("statusBar.library");
      case "folder":
        return folders.find((f) => f.id === view.id)?.name ?? t("statusBar.folder");
      case "collection":
        return collections.find((c) => c.id === view.id)?.name ?? t("statusBar.collection");
      case "board":
        return boards.find((b) => b.id === view.id)?.name ?? t("sidebar.boards", { defaultValue: "ボード" });
      case "tag":
        return `# ${tags.find((tg) => tg.id === view.id)?.name ?? t("statusBar.tag")}`;
      case "source":
        return view.site;
      case "author":
        return view.name;
      default:
        return "";
    }
  })();

  const activeLib = libraries.find((l) => l.id === activeLibraryId);

  return (
    <div className="glass lit t-micro flex h-7 shrink-0 items-center gap-3 border-t border-[var(--border)] px-3 text-[var(--text-muted)]">
      <span className="inline-flex items-center gap-1.5">
        <span
          className="size-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(74,222,128,0.5)]"
          aria-hidden
        />
        <span className="font-medium tracking-wide text-[var(--text-dim)]">
          {viewLabel}
        </span>
      </span>
      <Sep />
      <span className="tabular-nums">
        {items.length.toLocaleString()} {t("common.items")}
      </span>
      {totalBytes > 0 && (
        <>
          <Sep />
          <span className="tabular-nums">{formatBytes(totalBytes)}</span>
        </>
      )}
      {selectedIds.size > 0 && (
        <>
          <Sep />
          <span className="tabular-nums text-[var(--select)]">
            {selectedIds.size.toLocaleString()} 件選択中
            {selectionBytes > 0 && (
              <span className="ml-1 opacity-70">({formatBytes(selectionBytes)})</span>
            )}
          </span>
        </>
      )}
      {searchMode === "semantic" && search.trim() && (
        <>
          <Sep />
          <span className="text-[var(--accent)]">
            {t("statusBar.semanticSearch", { query: search })}
          </span>
        </>
      )}
      <div className="ml-auto flex items-center gap-3">
        {runningSession && (
          <span className="inline-flex items-center gap-1.5 text-[var(--accent)]">
            <Loader2 size={11} className="animate-spin" />
            <span className="max-w-[180px] truncate">{runningSession.label}</span>
            {runningSession.total != null && runningSession.total > 0 && (
              <span className="tabular-nums opacity-70">
                {runningSession.current}/{runningSession.total}
              </span>
            )}
          </span>
        )}
        {activeLib && (
          <span className="inline-flex items-center gap-1">
            <span className="text-[var(--text-muted)]/70">{t("statusBar.active")}</span>
            <span className="text-[var(--text-dim)]">{activeLib.name}</span>
          </span>
        )}
      </div>
    </div>
  );
}

function Sep() {
  return <span className="opacity-50">·</span>;
}
