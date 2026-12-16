import { render } from "preact";
import { Overlay, type OverlayImage } from "./overlay";
import { OVERLAY_CSS } from "./styles";
import { filenameFromUrl } from "./lib";

/* ──────────────────────────────────────────────────────────────────────────
 * Diver Saver content script.
 *
 * Uses native HTML5 drag-and-drop:
 *   - dragstart on an <img>  → open picker, set drag data
 *   - dragover  on a row     → preventDefault (allow drop), highlight
 *   - drop      on a row     → save to that destination
 *   - dragend                → close picker if no drop happened (cancelled)
 *
 * This avoids the mousemove-stops-during-native-drag problem that breaks
 * mouse-tracking approaches. Browser handles the cursor + drag image; we just
 * handle drop targets in the picker.
 *
 * Click on a row also saves (drag-free path).
 * ────────────────────────────────────────────────────────────────────────── */

interface MountState {
  root: HTMLDivElement;
  shadow: ShadowRoot;
  container: HTMLDivElement;
  image: OverlayImage;
  /** Set true at dragstart. Cleared on drop / dragend. The picker stays open
   * for click-mode after a no-target drop. */
  dragInProgress: boolean;
  dropped: boolean;
}

let mounted: MountState | null = null;

document.addEventListener("dragstart", onDragStart, true);
document.addEventListener("dragend", onDragEnd, true);

function onDragStart(event: DragEvent) {
  // Events a page script dispatches itself must not start a save.
  if (!event.isTrusted) return;
  const image = findImage(event.target);
  if (!image) return;
  const url = imageUrl(image);
  if (!url) return;
  // Don't preventDefault — we want the browser's native drag to proceed so
  // dragover/drop fire on our drop targets. Browser provides the drag ghost.
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = "copy";
    event.dataTransfer.setData("application/x-diver-image-url", url);
    event.dataTransfer.setData("text/uri-list", url);
    event.dataTransfer.setData("text/plain", url);
  }
  open({
    url,
    filename: filenameFromUrl(url) ?? image.alt.trim() ?? undefined,
    pageUrl: window.location.href,
    pageTitle: document.title,
  });
}

function onDragEnd(_event: DragEvent) {
  if (!mounted) return;
  mounted.dragInProgress = false;
  // If a drop happened, the row's drop handler kicked off save() which will
  // close the picker. If no drop happened, leave the picker open so the user
  // can click a destination instead — that matches users' expectations.
}

function open(image: OverlayImage) {
  if (mounted) {
    // Already open from a previous gesture; update which image is being saved.
    mounted.image = image;
    mounted.dragInProgress = true;
    return;
  }
  const root = document.createElement("div");
  root.id = "diver-save-overlay";
  document.documentElement.append(root);
  const shadow = root.attachShadow({ mode: "closed" });
  const styleEl = document.createElement("style");
  styleEl.textContent = OVERLAY_CSS;
  shadow.append(styleEl);
  const container = document.createElement("div");
  shadow.append(container);

  const state: MountState = {
    root,
    shadow,
    container,
    image,
    dragInProgress: true,
    dropped: false,
  };
  mounted = state;

  render(<Overlay image={image} onClose={close} />, container);
}

function close() {
  if (!mounted) return;
  render(null, mounted.container);
  mounted.root.remove();
  mounted = null;
}

/* helpers */

function findImage(target: EventTarget | null): HTMLImageElement | null {
  if (!(target instanceof Element)) return null;
  return target.closest("img");
}

function imageUrl(image: HTMLImageElement): string | undefined {
  const url = image.currentSrc || image.src;
  return /^https?:\/\//i.test(url) ? url : undefined;
}
