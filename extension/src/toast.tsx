import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { Destination } from "./types";
import { CheckIcon, CloseIcon } from "./icons";

/* ──────────────────────────────────────────────────────────────────────────
 * Eagle-style in-page success toast.
 *
 * Lives in its own Shadow DOM at the bottom-right of the viewport. Slides in,
 * auto-dismisses after 3.2s, click to dismiss early. Multiple toasts stack
 * upward.
 * ────────────────────────────────────────────────────────────────────────── */

interface ShowOptions {
  imageUrl: string;
  filename?: string;
  destination: Destination;
  deduped: boolean;
}

interface ToastInstance {
  root: HTMLDivElement;
  container: HTMLDivElement;
}

const STACK: ToastInstance[] = [];
const STACK_GAP = 8;
const TOAST_HEIGHT = 72;

export function showToast(options: ShowOptions) {
  const root = document.createElement("div");
  root.style.cssText = `
    position: fixed;
    right: 20px;
    bottom: ${20 + STACK.length * (TOAST_HEIGHT + STACK_GAP)}px;
    z-index: 2147483647;
    pointer-events: none;
  `;
  document.documentElement.append(root);
  const shadow = root.attachShadow({ mode: "open" });
  const styleEl = document.createElement("style");
  styleEl.textContent = TOAST_CSS;
  shadow.append(styleEl);
  const container = document.createElement("div");
  shadow.append(container);

  const instance: ToastInstance = { root, container };
  STACK.push(instance);

  const close = () => {
    const idx = STACK.indexOf(instance);
    if (idx < 0) return;
    STACK.splice(idx, 1);
    render(null, container);
    root.remove();
    // Reflow remaining toasts down.
    STACK.forEach((t, i) => {
      t.root.style.bottom = `${20 + i * (TOAST_HEIGHT + STACK_GAP)}px`;
    });
  };

  render(<Toast {...options} onClose={close} />, container);
}

interface ToastProps extends ShowOptions {
  onClose: () => void;
}

function Toast({ imageUrl, filename, destination, deduped, onClose }: ToastProps) {
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(() => setExiting(true), 3000);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!exiting) return;
    const t = window.setTimeout(onClose, 200);
    return () => window.clearTimeout(t);
  }, [exiting, onClose]);

  return (
    <div
      class={`toast ${exiting ? "exiting" : ""}`}
      onClick={() => setExiting(true)}
    >
      <div class="toast__thumb">
        <img src={imageUrl} alt="" />
      </div>
      <div class="toast__body">
        <div class="toast__title">
          <span class="toast__check">
            <CheckIcon size={12} />
          </span>
          <span>{deduped ? "保存済み" : "保存しました"}</span>
        </div>
        <div class="toast__dest">{destination.label}</div>
        {filename && <div class="toast__file">{filename}</div>}
      </div>
      <button
        class="toast__close"
        onClick={(e) => {
          e.stopPropagation();
          setExiting(true);
        }}
        aria-label="閉じる"
      >
        <CloseIcon size={11} />
      </button>
    </div>
  );
}

const TOAST_CSS = `
:host {
  all: initial;
  font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont,
    "Segoe UI", "Hiragino Sans", "Yu Gothic UI", sans-serif;
}
* { box-sizing: border-box; }

.toast {
  pointer-events: auto;
  display: flex;
  align-items: center;
  gap: 12px;
  width: 320px;
  height: 72px;
  padding: 10px 12px;
  border-radius: 12px;
  background: #ffffff;
  box-shadow:
    0 1px 0 rgba(255, 255, 255, 0.6) inset,
    0 16px 40px rgba(13, 17, 64, 0.22),
    0 0 0 1px rgba(13, 17, 64, 0.08);
  cursor: pointer;
  animation: slideIn 240ms cubic-bezier(0.2, 0.85, 0.2, 1.05);
  transition: transform 200ms ease, opacity 200ms ease;
}

.toast.exiting {
  transform: translateX(360px);
  opacity: 0;
}

@keyframes slideIn {
  from {
    transform: translateX(360px);
    opacity: 0;
  }
  to {
    transform: translateX(0);
    opacity: 1;
  }
}

.toast__thumb {
  flex-shrink: 0;
  width: 52px;
  height: 52px;
  border-radius: 8px;
  overflow: hidden;
  background: #f3f4f6;
  position: relative;
}

.toast__thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.toast__thumb::after {
  content: "";
  position: absolute;
  inset: 0;
  border: 1px solid rgba(13, 17, 64, 0.06);
  border-radius: 8px;
  pointer-events: none;
}

.toast__body {
  flex: 1;
  min-width: 0;
}

.toast__title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  font-weight: 600;
  color: #047857;
  letter-spacing: 0.01em;
}

.toast__check {
  display: grid;
  place-items: center;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: #10b981;
  color: #fff;
}

.toast__dest {
  margin-top: 2px;
  font-size: 12px;
  color: #111827;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.toast__file {
  margin-top: 1px;
  font-size: 10.5px;
  color: #9ca3af;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.toast__close {
  flex-shrink: 0;
  width: 22px;
  height: 22px;
  display: grid;
  place-items: center;
  background: transparent;
  border: 0;
  border-radius: 6px;
  color: #9ca3af;
  cursor: pointer;
  padding: 0;
  align-self: start;
}

.toast__close:hover {
  background: rgba(13, 17, 64, 0.06);
  color: #111827;
}
`;
