/* A small floating thumbnail that tracks the cursor while dragging.
 * Lives in its own Shadow DOM with pointer-events: none so it doesn't
 * interfere with hit testing. */

interface Ghost {
  root: HTMLDivElement;
  inner: HTMLDivElement;
  img: HTMLImageElement;
  size: { w: number; h: number };
}

let ghost: Ghost | null = null;

const GHOST_CSS = `
:host { all: initial; }
.ghost {
  position: relative;
  width: 96px;
  height: 96px;
  border-radius: 10px;
  overflow: hidden;
  background: #ffffff;
  box-shadow:
    0 1px 0 rgba(255, 255, 255, 0.4) inset,
    0 18px 38px rgba(13, 17, 64, 0.34),
    0 0 0 1px rgba(13, 17, 64, 0.12);
  transform: rotate(-3deg);
  animation: pop 160ms cubic-bezier(0.2, 0.85, 0.2, 1.05) both;
}
.ghost.snapping {
  animation: snap 200ms ease-in forwards;
}
.ghost img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  pointer-events: none;
}
.ghost::after {
  content: "";
  position: absolute;
  right: -6px;
  bottom: -6px;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: #10b981;
  display: grid;
  place-items: center;
  box-shadow: 0 4px 10px rgba(16, 185, 129, 0.5);
  background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 16 16' fill='none' stroke='white' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'><polyline points='3,9 7,13 13,4'/></svg>");
  background-size: 14px 14px;
  background-repeat: no-repeat;
  background-position: center;
}
@keyframes pop {
  from { transform: rotate(-3deg) scale(0.5); opacity: 0; }
  to   { transform: rotate(-3deg) scale(1); opacity: 1; }
}
@keyframes snap {
  to { transform: rotate(0deg) scale(0.2); opacity: 0; }
}
`;

export function showGhost(imageUrl: string) {
  if (ghost) return;
  const root = document.createElement("div");
  root.id = "diver-drag-ghost";
  root.style.cssText = `
    position: fixed;
    left: 0;
    top: 0;
    z-index: 2147483647;
    pointer-events: none;
    will-change: transform;
  `;
  document.documentElement.append(root);
  const shadow = root.attachShadow({ mode: "open" });
  const styleEl = document.createElement("style");
  styleEl.textContent = GHOST_CSS;
  shadow.append(styleEl);
  const inner = document.createElement("div");
  inner.className = "ghost";
  const img = document.createElement("img");
  img.src = imageUrl;
  img.alt = "";
  inner.append(img);
  shadow.append(inner);
  ghost = { root, inner, img, size: { w: 96, h: 96 } };
}

export function moveGhost(clientX: number, clientY: number) {
  if (!ghost) return;
  // Offset from cursor so it doesn't sit directly under the pointer.
  const x = clientX + 14;
  const y = clientY + 14;
  ghost.root.style.transform = `translate3d(${x}px, ${y}px, 0)`;
}

/** Snap-shrink animation, then remove. Use after a successful drop. */
export function snapAndHide() {
  if (!ghost) return;
  const g = ghost;
  ghost = null;
  g.inner.classList.add("snapping");
  window.setTimeout(() => g.root.remove(), 220);
}

export function hideGhost() {
  if (!ghost) return;
  ghost.root.remove();
  ghost = null;
}
