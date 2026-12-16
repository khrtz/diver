import { useEffect, useRef, useState } from "react";
import Sidebar from "./components/layout/Sidebar";
import TopBar from "./components/layout/TopBar";
import GridView from "./components/views/GridView";
import DetailPanel from "./components/layout/DetailPanel";
import Onboarding from "./components/dialogs/Onboarding";
import BoardView from "./components/views/board/BoardView";
import { readAotBoardId } from "./components/views/board/services/boardAOT";
import ShortcutsOverlay from "./components/overlays/ShortcutsOverlay";
import ClipboardToast from "./components/overlays/ClipboardToast";
import ActivityPanel from "./components/overlays/ActivityPanel";
import Lightbox from "./components/dialogs/Lightbox";
import StatusBar from "./components/layout/StatusBar";
import QuickFilterBar from "./components/layout/QuickFilterBar";
import ContextMenuRoot from "./components/common/ContextMenu";
import ToastRoot from "./components/common/Toast";
import UpdateBar from "./components/overlays/UpdateBar";
import DialogRoot from "./components/common/Dialog";
import SettingsDialog from "./components/dialogs/SettingsDialog";
import UrlImportDialog from "./components/dialogs/UrlImportDialog";
import MovePicker from "./components/dialogs/MovePicker";
import CommandPalette from "./components/dialogs/CommandPalette";
import DragGhost from "./components/overlays/DragGhost";
import SelectionActionBar from "./components/overlays/SelectionActionBar";
import { useTranslation } from "react-i18next";
import { useStore } from "./store";
import { api } from "./api";
import { startWatcher } from "./clipboardWatcher";
import { runImport, useActivity } from "./activity";

export default function App() {
  const { t } = useTranslation();
  const init = useStore((s) => s.init);
  const ready = useStore((s) => s.ready);
  const refreshSidebar = useStore((s) => s.refreshSidebar);
  const refreshItems = useStore((s) => s.refreshItems);
  const cbDetected = useStore((s) => s.cbDetected);
  const cbEnabled = useStore((s) => s.cbEnabled);
  const settingsOpen = useStore((s) => s.settingsOpen);
  const closeSettings = useStore((s) => s.closeSettings);
  const urlImportOpen = useStore((s) => s.urlImportOpen);
  const closeUrlImport = useStore((s) => s.closeUrlImport);

  const [dragHover, setDragHover] = useState(false);
  const shortcutsOpen = useStore((s) => s.shortcutsOpen);
  const closeShortcuts = useStore((s) => s.closeShortcuts);

  useEffect(() => {
    init();
    void useActivity.getState().bind();
  }, [init]);

  useEffect(() => {
    if (!ready || !cbEnabled) return;
    const w = startWatcher((d) => cbDetected(d));
    return () => w.stop();
  }, [ready, cbEnabled, cbDetected]);

  // OS drag/drop into the webview via native HTML5 events. Tauri 2's
  // dragDropEnabled is OFF so internal HTML5 DnD works; in that mode dropped
  // File objects expose a non-standard `path` property pointing at the OS path.
  useEffect(() => {
    if (!ready) return;
    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes("Files")) {
        e.preventDefault();
        setDragHover(true);
      }
    };
    const onDragLeave = (e: DragEvent) => {
      if ((e as any).relatedTarget == null) setDragHover(false);
    };
    const onDrop = async (e: DragEvent) => {
      if (!e.dataTransfer?.files?.length) return;
      e.preventDefault();
      setDragHover(false);
      const paths: string[] = [];
      for (const f of Array.from(e.dataTransfer.files)) {
        const p = (f as unknown as { path?: string }).path;
        if (typeof p === "string" && p.length > 0) paths.push(p);
      }
      if (paths.length === 0) return;
      const label =
        paths.length === 1
          ? paths[0].split(/[\\/]/).pop() || t("import.fileFallback")
          : t("import.filesCount", { count: paths.length });
      void runImport(label, (sessionId) => api.importPaths(sessionId, paths))
        .then(() => Promise.all([refreshSidebar(), refreshItems()]))
        .catch((err) => console.error("import failed", err));
    };
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, [ready, refreshSidebar, refreshItems, t]);

  // Ensure the webview always reclaims keyboard focus. Clicking Tauri-native
  // chrome (title bar, etc.) can move OS focus away so keydown never fires.
  const appRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    appRef.current?.focus();
    const refocus = () => {
      const ae = document.activeElement;
      if (!ae || ae === document.body) appRef.current?.focus();
    };
    window.addEventListener("pointerdown", refocus, { capture: true });
    return () => window.removeEventListener("pointerdown", refocus, { capture: true });
  }, []);

  // Global keyboard — vim-ish shortcuts for navigation + selection
  useEffect(() => {
    const onKey = async (e: KeyboardEvent) => {
      const t = document.activeElement?.tagName;
      const inField = t === "INPUT" || t === "TEXTAREA";
      const s = useStore.getState();

      // VideoPlayer claims its own keys (Space, F, M, J/K/L, arrows, ., ,).
      // When focus / mouse target is inside a video player, let it own them.
      const target = e.target as HTMLElement | null;
      const inVideoPlayer =
        !!target?.closest?.("[data-video-player]") ||
        !!(document.activeElement as HTMLElement | null)?.closest?.(
          "[data-video-player]",
        );
      const videoKey =
        e.key === " " ||
        e.key === "f" || e.key === "F" ||
        e.key === "m" || e.key === "M" ||
        e.key === "," || e.key === "." ||
        e.key === "j" || e.key === "J" ||
        e.key === "l" || e.key === "L" ||
        e.key === "ArrowLeft" || e.key === "ArrowRight" ||
        e.key === "ArrowUp" || e.key === "ArrowDown";
      if (inVideoPlayer && videoKey) return;

      // Cmd+K / Ctrl+K — global command palette.
      if ((e.key === "k" || e.key === "K") && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        s.openCommandPalette();
        return;
      }

      // Cmd+\ — toggle sidebar.  Cmd+Shift+\ — toggle detail panel.
      // Distraction-free workspace: lets the user collapse chrome to
      // give the canvas/grid the full window. Hidden state persists.
      if (e.key === "\\" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        if (e.shiftKey) s.toggleDetail();
        else s.toggleSidebar();
        return;
      }

      // Esc is always available — even if a modal got stuck open it can be
      // closed from here.
      if (e.key === "Escape") {
        let handled = false;
        if (s.lightboxOpen) {
          s.closeLightbox();
          handled = true;
        }
        if (s.movePickerOpen) {
          s.closeMovePicker();
          handled = true;
        }
        if (s.settingsOpen) {
          s.closeSettings();
          handled = true;
        }
        if (s.urlImportOpen) {
          s.closeUrlImport();
          handled = true;
        }
        if (s.commandPaletteOpen) {
          s.closeCommandPalette();
          handled = true;
        }
        if (shortcutsOpen) {
          closeShortcuts();
          handled = true;
        }
        if (!handled) {
          if (inField) {
            (document.activeElement as HTMLElement | null)?.blur();
          } else if (s.selectedIds.size > 0) {
            s.clearSelection();
          }
        }
        return;
      }

      // Modals own their own keys past this point.
      if (s.lightboxOpen) return;
      if (s.movePickerOpen) return;
      // Settings / URL Import don't navigate by keyboard, but we still want
      // to keep typing in their inputs working without our shortcuts firing.
      if (s.settingsOpen || s.urlImportOpen) return;

      // `/` focuses search even from non-input contexts
      if (e.key === "/" && !inField) {
        e.preventDefault();
        const el = document.querySelector<HTMLInputElement>(
          "input[data-search-input]",
        );
        el?.focus();
        return;
      }

      if (inField) return;

      // Open lightbox
      if ((e.key === "Enter" || e.key === " ") && s.selectedId) {
        e.preventDefault();
        s.openLightbox();
        return;
      }

      // Move picker (M)
      if ((e.key === "m" || e.key === "M") && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        s.openMovePicker();
        return;
      }

      // Toggle favorite (F)
      if ((e.key === "f" || e.key === "F") && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        const item = s.selected;
        if (item) {
          await api.setItemFavorite(item.id, !item.isFavorite);
          await Promise.all([s.refreshSidebar(), s.refreshItems()]);
          await s.select(item.id);
        }
        return;
      }


      // Select all (Ctrl/Cmd+A)
      if (
        (e.key === "?" || (e.key === "/" && e.shiftKey)) &&
        !inField &&
        !e.metaKey &&
        !e.ctrlKey
      ) {
        e.preventDefault();
        const cur = useStore.getState();
        if (cur.shortcutsOpen) cur.closeShortcuts();
        else cur.openShortcuts();
        return;
      }
      if ((e.key === "a" || e.key === "A") && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        s.selectAll();
        return;
      }

      // Vim-style navigation. Shift extends the selection.
      const forward =
        e.key === "ArrowRight" ||
        e.key === "j" ||
        e.key === "J" ||
        e.key === "ArrowDown" ||
        e.key === "l" ||
        e.key === "L";
      const backward =
        e.key === "ArrowLeft" ||
        e.key === "k" ||
        e.key === "K" ||
        e.key === "ArrowUp" ||
        e.key === "h" ||
        e.key === "H";
      if (forward) {
        e.preventDefault();
        if (e.shiftKey) s.extendAdjacent(1);
        else void s.selectAdjacent(1);
        return;
      }
      if (backward) {
        e.preventDefault();
        if (e.shiftKey) s.extendAdjacent(-1);
        else void s.selectAdjacent(-1);
        return;
      }
    };
    // Capture phase so descendants that call stopPropagation can't hide it.
    window.addEventListener("keydown", onKey, { capture: true });
    return () =>
      window.removeEventListener("keydown", onKey, { capture: true });
  }, []);

  if (!ready) return <Onboarding />;

  // PureRef-style Always-On-Top reference window. The secondary window
  // opens this app at `#aot=<boardId>` and we render only the canvas —
  // no sidebar, no top bar, no detail panel. The window stays floating
  // above other apps so the user can sketch / write while keeping
  // references visible.
  const aotBoardId = readAotBoardId();
  if (aotBoardId != null) {
    return <AotShell boardId={aotBoardId} />;
  }

  return (
    <div ref={appRef} tabIndex={-1} className="relative flex h-screen w-screen flex-col overflow-hidden bg-[var(--bg)] text-[var(--text)] outline-none">
      <UpdateBar />
      <TopBar />
      <div className="relative flex min-h-0 flex-1">
        <ChromeShell />
      </div>
      <StatusBar />
      {dragHover && (
        <div className="drop-overlay">
          <div className="text-center">
            <div className="text-base font-medium">{t("drop.title")}</div>
            <div className="mt-1 text-xs text-[var(--text-dim)]">
              {t("drop.subtitle")}
            </div>
          </div>
        </div>
      )}
      <ActivityPanel />
      <ClipboardToast />
      <SelectionActionBar />
      <Lightbox />
      <SettingsDialog open={settingsOpen} onClose={closeSettings} />
      <UrlImportDialog open={urlImportOpen} onClose={closeUrlImport} />
      <MovePicker />
      <DragGhost />
      <ContextMenuRoot />
      <ToastRoot />
      <DialogRoot />
      <CommandPalette />
      <ShortcutsOverlay open={shortcutsOpen} onClose={closeShortcuts} />
    </div>
  );
}

/**
 * Layout shell — composes Sidebar + main + DetailPanel and handles
 * the auto-hide / hover-to-reveal interactions for both panels. Pulled
 * out of App so the hot-zone hover state lives next to the panels it
 * reveals, not the global keyboard handlers.
 */
function ChromeShell() {
  const sidebarHidden = useStore((s) => s.sidebarHidden);
  const detailHidden = useStore((s) => s.detailHidden);
  const [peekSidebar, setPeekSidebar] = useState(false);
  const [peekDetail, setPeekDetail] = useState(false);

  // Hover-to-reveal: 8px hot strip at each edge. Mouse enters →
  // panel slides in as a translucent overlay over the canvas, keeping
  // the canvas fully utilizing the viewport. Leaving the panel ends
  // the peek so it doesn't sit on top of the user's work.
  return (
    <>
      {!sidebarHidden && <Sidebar />}
      <main className="relative flex min-w-0 flex-1 flex-col">
        <QuickFilterBar />
        <div className="flex min-h-0 flex-1">
          <div className="min-w-0 flex-1">
            <GridView />
          </div>
          {!detailHidden && <DetailPanel />}
        </div>
      </main>

      {/* Peek hot zones — invisible 8px strips that arm the slide-in
       *  overlay when their respective panel is hidden. */}
      {sidebarHidden && (
        <div
          aria-hidden
          className="absolute left-0 top-0 z-30 h-full w-2"
          onMouseEnter={() => setPeekSidebar(true)}
        />
      )}
      {detailHidden && (
        <div
          aria-hidden
          className="absolute right-0 top-0 z-30 h-full w-2"
          onMouseEnter={() => setPeekDetail(true)}
        />
      )}

      {sidebarHidden && peekSidebar && (
        <div
          className="absolute left-0 top-0 z-40 h-full shadow-2xl animate-in slide-in-from-left-4 duration-150"
          onMouseLeave={() => setPeekSidebar(false)}
        >
          <Sidebar />
        </div>
      )}
      {detailHidden && peekDetail && (
        <div
          className="absolute right-0 top-0 z-40 h-full shadow-2xl animate-in slide-in-from-right-4 duration-150"
          onMouseLeave={() => setPeekDetail(false)}
        >
          <DetailPanel />
        </div>
      )}
    </>
  );
}

/**
 * Always-On-Top reference shell. The secondary window opens at
 * `#aot=<boardId>`; init() in App has already populated libraries / items
 * with the default `{kind:"all"}` view, but BoardView reads from
 * `store.boardItems` which is only filled when the view is set to that
 * board. We promote the view here on mount so the canvas actually has
 * placements to render — without this fix, the AOT window opened with
 * an empty board because nothing ever called `getBoardView`.
 */
function AotShell({ boardId }: { boardId: number }) {
  const view = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);
  const refreshItems = useStore((s) => s.refreshItems);
  useEffect(() => {
    if (view.kind !== "board" || view.id !== boardId) {
      setView({ kind: "board", id: boardId });
    }
    void refreshItems();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boardId]);
  return (
    <div className="relative flex h-screen w-screen flex-col overflow-hidden bg-[var(--bg)] text-[var(--text)]">
      <div className="flex-1">
        <BoardView boardId={boardId} />
      </div>
      <ContextMenuRoot />
    </div>
  );
}
