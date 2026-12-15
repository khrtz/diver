import { WebviewWindow } from "@tauri-apps/api/webviewWindow";

/**
 * Reads the current URL hash to figure out whether this window should
 * render in PureRef-style "Always-On-Top reference board" mode. The hash
 * format is `#aot=<boardId>`. When in AOT mode, the app strips the
 * sidebar / detail / topbar and shows only the BoardCanvas, sized to the
 * window. This is the mode the secondary window opens into.
 */
export function readAotBoardId(): number | null {
  if (typeof window === "undefined") return null;
  const m = window.location.hash.match(/aot=(\d+)/);
  return m ? parseInt(m[1], 10) : null;
}

/**
 * Opens a new always-on-top window pointing at the given board. The new
 * window inherits the current dev/prod URL but appends `#aot=<id>`, which
 * the bootstrap then reads via `readAotBoardId` to skip the regular shell.
 *
 * Window labels are namespaced as `board-aot-<id>` so reopening the same
 * board just focuses the existing window instead of creating a duplicate.
 */
export async function openAlwaysOnTopBoard(boardId: number): Promise<void> {
  const label = `board-aot-${boardId}`;
  // If a window with this label already exists, just bring it to front.
  const existing = await WebviewWindow.getByLabel(label);
  if (existing) {
    try {
      await existing.setFocus();
    } catch {}
    return;
  }
  const baseUrl = window.location.origin + window.location.pathname;
  const url = `${baseUrl}#aot=${boardId}`;
  const w = new WebviewWindow(label, {
    url,
    title: "Reference",
    alwaysOnTop: true,
    decorations: true,
    width: 520,
    height: 720,
    minWidth: 240,
    minHeight: 240,
    resizable: true,
    skipTaskbar: false,
    transparent: false,
    // Keep the AOT window light — drag/drop import isn't relevant for a
    // pure reference view.
    dragDropEnabled: false,
  });
  // Surface creation errors loudly so they don't silently no-op.
  w.once("tauri://error", (e) => {
    console.error("AOT window failed:", e);
  });
}
