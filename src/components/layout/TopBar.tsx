import {
  Search,
  Link as LinkIcon,
  Upload,
  Settings,
  LayoutGrid,
  Grid3x3,
  List,
  Layers,
  Sparkles,
  Scissors,
  Image as ImageIcon,
  FolderTree,
  Calendar,
  HelpCircle,
} from "lucide-react";
import { motion, LayoutGroup } from "framer-motion";
import { useTranslation } from "react-i18next";
import type { ViewMode } from "../../store";
import { useStore } from "../../store";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { api } from "../../api";
import { runImport } from "../../activity";
import { cn } from "../../lib/utils";
import { spring } from "../../lib/motion";
import { useReducedMotion } from "../../hooks/useReducedMotion";

export default function TopBar() {
  const { t } = useTranslation();
  const search = useStore((s) => s.search);
  const setSearch = useStore((s) => s.setSearch);
  const viewMode = useStore((s) => s.viewMode);
  const setViewMode = useStore((s) => s.setViewMode);
  const groupBySource = useStore((s) => s.groupBySource);
  const setGroupBySource = useStore((s) => s.setGroupBySource);
  const searchMode = useStore((s) => s.searchMode);
  const setSearchMode = useStore((s) => s.setSearchMode);
  const refreshSidebar = useStore((s) => s.refreshSidebar);
  const refreshItems = useStore((s) => s.refreshItems);
  const openUrlImport = useStore((s) => s.openUrlImport);
  const openSettings = useStore((s) => s.openSettings);
  const openShortcuts = useStore((s) => s.openShortcuts);

  const onScreenshot = () => {
    void runImport(t("topbar.screenshotRunning"), (sid) =>
      api.captureScreenshot(sid),
    )
      .then(() => Promise.all([refreshSidebar(), refreshItems()]))
      .catch((e) => console.error("screenshot failed", e));
  };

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

  const reducedMotion = useReducedMotion();

  return (
    <div
      data-tauri-drag-region
      className="glass lit relative z-10 flex h-11 shrink-0 items-center gap-2 border-b border-[var(--border)] px-3"
    >
      <BrandMark />
      <div className="relative flex flex-1 max-w-xl items-center">
        <div className="flex h-7 shrink-0 overflow-hidden rounded-l-md border border-r-0 border-[var(--border)]">
          <button
            onClick={() => setSearchMode("text")}
            title={t("topbar.searchText")}
            className={cn(
              "inline-flex items-center gap-1 px-2 text-[11px] font-medium transition",
              searchMode === "text"
                ? "bg-white/10 text-white"
                : "bg-[var(--panel-2)] text-[var(--text-dim)] hover:text-white",
            )}
          >
            <Search size={12} /> {t("topbar.searchTextLabel")}
          </button>
          <button
            onClick={() => setSearchMode("semantic")}
            title={t("topbar.searchSemantic")}
            className={cn(
              "inline-flex items-center gap-1 px-2 text-[11px] font-medium transition",
              searchMode === "semantic"
                ? "bg-[var(--accent)]/25 text-[var(--accent)]"
                : "bg-[var(--panel-2)] text-[var(--text-dim)] hover:text-white",
            )}
          >
            <Sparkles size={12} /> {t("topbar.searchSemanticLabel")}
          </button>
        </div>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          data-search-input={searchMode}
          placeholder={
            searchMode === "semantic"
              ? t("topbar.searchPlaceholderSemantic")
              : t("topbar.searchPlaceholderText")
          }
          className={cn(
            "t-body h-7 flex-1 rounded-r-md border bg-[var(--panel-2)] pl-3 pr-3 outline-none placeholder:text-[var(--text-dim)] transition",
            searchMode === "semantic"
              ? "border-[var(--accent)]/40 focus:border-[var(--accent)]/70 focus:shadow-[0_0_0_3px_var(--accent-glow)]"
              : "border-[var(--border)] focus:border-[var(--select-ring)] focus:shadow-[0_0_0_3px_var(--select-glow)]",
          )}
        />
      </div>

      <button
        onClick={() => setGroupBySource(!groupBySource)}
        title={groupBySource ? t("topbar.groupOn") : t("topbar.groupOff")}
        className={cn(
          "ml-1 inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] transition",
          groupBySource
            ? "border-[var(--accent)]/40 bg-[var(--accent)]/15 text-white"
            : "border-[var(--border)] bg-[var(--panel-2)] text-[var(--text-dim)] hover:text-white",
        )}
      >
        <Layers size={13} />
        <span className="hidden lg:inline">{t("topbar.groupLabel")}</span>
      </button>

      <LayoutGroup id="topbar-viewmode">
        <div className="ml-1 flex items-center gap-0.5 rounded-md border border-[var(--border)] bg-[var(--panel-2)] p-0.5">
          <ViewBtn
            mode="masonry"
            current={viewMode}
            onClick={setViewMode}
            icon={<LayoutGrid size={13} />}
            tip={t("topbar.viewMasonry")}
            reduced={reducedMotion}
          />
          <ViewBtn
            mode="grid"
            current={viewMode}
            onClick={setViewMode}
            icon={<Grid3x3 size={13} />}
            tip={t("topbar.viewGrid")}
            reduced={reducedMotion}
          />
          <ViewBtn
            mode="list"
            current={viewMode}
            onClick={setViewMode}
            icon={<List size={13} />}
            tip={t("topbar.viewList")}
            reduced={reducedMotion}
          />
          <ViewBtn
            mode="preview"
            current={viewMode}
            onClick={setViewMode}
            icon={<ImageIcon size={13} />}
            tip={t("topbar.viewPreview", { defaultValue: "プレビュー" })}
            reduced={reducedMotion}
          />
          <ViewBtn
            mode="explorer"
            current={viewMode}
            onClick={setViewMode}
            icon={<FolderTree size={13} />}
            tip={t("topbar.viewExplorer", { defaultValue: "エクスプローラ" })}
            reduced={reducedMotion}
          />
          <ViewBtn
            mode="timeline"
            current={viewMode}
            onClick={setViewMode}
            icon={<Calendar size={13} />}
            tip={t("topbar.viewTimeline", { defaultValue: "タイムライン" })}
            reduced={reducedMotion}
          />
        </div>
      </LayoutGroup>

      {(viewMode === "masonry" || viewMode === "grid") && <TileSizeSlider />}

      <div className="ml-auto flex items-center gap-1.5">
        <button
          onClick={onScreenshot}
          className="inline-flex h-7 items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-2.5 text-[12px] hover:border-[var(--accent)]/60"
          title={t("topbar.screenshotTip")}
        >
          <Scissors size={13} /> {t("topbar.screenshot")}
        </button>
        <button
          onClick={openUrlImport}
          className="inline-flex h-7 items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-2.5 text-[12px] hover:border-[var(--accent)]/60"
        >
          <LinkIcon size={13} /> {t("topbar.url")}
        </button>
        <button
          onClick={onUpload}
          className="btn-primary inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 t-body"
        >
          <Upload size={13} /> {t("topbar.upload")}
        </button>
        <button
          onClick={openShortcuts}
          className="ml-0.5 inline-flex size-7 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--panel-2)] text-[var(--text-dim)] hover:text-white"
          title="キーボードショートカット (?)"
        >
          <HelpCircle size={13} />
        </button>
        <button
          onClick={openSettings}
          className="inline-flex size-7 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--panel-2)] text-[var(--text-dim)] hover:text-white"
          title={t("topbar.settings")}
        >
          <Settings size={13} />
        </button>
      </div>

    </div>
  );
}

/** Tile-size slider — drives `tileSize` in the store. Two grid views
 *  (masonry, square) consume it. The slider is intentionally narrow
 *  so it disappears into the chrome; it's a tactile knob for power
 *  users, not a billboard. */
function TileSizeSlider() {
  const tileSize = useStore((s) => s.tileSize);
  const setTileSize = useStore((s) => s.setTileSize);
  return (
    <div
      className="ml-1 flex h-7 shrink-0 items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-2"
      title="タイルサイズ"
    >
      <span className="t-micro text-[var(--text-muted)]">サイズ</span>
      <input
        type="range"
        min={120}
        max={360}
        step={10}
        value={tileSize}
        onChange={(e) => setTileSize(Number(e.target.value))}
        className="tile-slider h-3 w-24 cursor-pointer"
        aria-label="タイルサイズ"
      />
    </div>
  );
}

/** Brand mark — the only colored decorative element in the chrome.
 *  A 22px gradient diamond + the wordmark "DIVER", spaced like a
 *  premium app's title bar. Drag region covers it so the user can
 *  still grab the window from this region. */
function BrandMark() {
  return (
    <div
      data-tauri-drag-region
      className="-ml-0.5 mr-1 flex shrink-0 select-none items-center gap-1.5 pr-1"
    >
      <span
        aria-hidden
        className="relative grid size-[22px] place-items-center"
      >
        <span
          className="absolute inset-0 rotate-45 rounded-[6px] shadow-[0_4px_12px_-2px_rgba(16,185,129,0.45)]"
          style={{ background: "var(--accent-grad)" }}
        />
        <span className="absolute inset-[3px] rotate-45 rounded-[4px] bg-[var(--bg)]/85" />
        <span
          className="relative size-[8px] rotate-45 rounded-[2px]"
          style={{ background: "var(--accent-grad)" }}
        />
      </span>
      <span className="t-body select-none font-semibold tracking-[0.18em] text-[var(--text)]">
        DIVER
      </span>
    </div>
  );
}

function ViewBtn({
  mode,
  current,
  onClick,
  icon,
  tip,
  reduced,
}: {
  mode: ViewMode;
  current: ViewMode;
  onClick: (m: ViewMode) => void;
  icon: React.ReactNode;
  tip: string;
  reduced: boolean;
}) {
  const active = current === mode;
  return (
    <button
      onClick={() => onClick(mode)}
      title={tip}
      className={cn(
        "relative grid size-6 place-items-center rounded transition-colors",
        active ? "text-white" : "text-[var(--text-dim)] hover:text-white",
      )}
    >
      {/* Sliding active indicator. layoutId glides the highlight between
       * buttons via the parent LayoutGroup. */}
      {active && (
        <motion.span
          layoutId="topbar-viewmode-active"
          className="absolute inset-0 rounded bg-white/10"
          transition={reduced ? { duration: 0.01 } : spring.snappy}
        />
      )}
      <span className="relative z-[1]">{icon}</span>
    </button>
  );
}
