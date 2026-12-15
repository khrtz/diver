/* CSS for the Diver Saver overlay. Lives inside a closed Shadow DOM so it
 * doesn't leak into the host page. */

export const OVERLAY_CSS = `
:host {
  all: initial;
  color-scheme: light;
  font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont,
    "Segoe UI", "Hiragino Sans", "Yu Gothic UI", sans-serif;
}

* { box-sizing: border-box; }

/* No backdrop dim — keeps the dragged image fully visible behind the
 * picker. The picker is a small floating panel pinned to the right edge so
 * the page (and the drag preview) stay on screen. */
.backdrop {
  position: fixed;
  top: 24px;
  right: 24px;
  z-index: 2147483647;
}

.panel {
  width: 300px;
  height: 440px;
  display: grid;
  grid-template-rows: auto auto auto 1fr auto;
  border-radius: 14px;
  background: #ffffff;
  box-shadow:
    0 1px 0 rgba(255, 255, 255, 0.6) inset,
    0 18px 48px rgba(13, 17, 64, 0.32),
    0 0 0 1px rgba(13, 17, 64, 0.12);
  overflow: hidden;
  animation: slideIn 180ms cubic-bezier(0.2, 0.85, 0.2, 1.05);
}

@keyframes slideIn {
  from { transform: translateX(40px); opacity: 0; }
  to { transform: translateX(0); opacity: 1; }
}

/* ── Compact preview header ── */

.preview {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border-bottom: 1px solid rgba(13, 17, 64, 0.08);
  background: linear-gradient(180deg, #f9fafb 0%, #f3f4f6 100%);
  min-width: 0;
}

.preview__image {
  flex-shrink: 0;
  width: 40px;
  height: 40px;
  border-radius: 6px;
  overflow: hidden;
  background: #e5e7eb;
  position: relative;
}

.preview__image img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  pointer-events: none;
}

.preview__image::after {
  content: "";
  position: absolute;
  inset: 0;
  border: 1px solid rgba(13, 17, 64, 0.06);
  border-radius: 6px;
}

.preview__meta {
  flex: 1;
  min-width: 0;
  font-size: 11.5px;
  color: #4b5563;
}

.preview__filename {
  font-weight: 500;
  color: #111827;
  font-size: 12px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.preview__source {
  margin-top: 1px;
  color: #6b7280;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 10.5px;
}

/* ── header (title + close) ── */

.header {
  display: flex;
  align-items: center;
  padding: 6px 10px 4px 12px;
  gap: 8px;
}

.header__title {
  font-size: 12px;
  font-weight: 600;
  color: #111827;
  letter-spacing: 0.02em;
  text-transform: uppercase;
}

.icon-button {
  margin-left: auto;
  width: 24px;
  height: 24px;
  display: grid;
  place-items: center;
  background: transparent;
  border: 0;
  border-radius: 6px;
  color: #6b7280;
  cursor: pointer;
  padding: 0;
}

.icon-button:hover {
  background: rgba(13, 17, 64, 0.06);
  color: #111827;
}

.search {
  position: relative;
  padding: 8px 10px;
  border-bottom: 1px solid rgba(13, 17, 64, 0.06);
}

.search__icon {
  position: absolute;
  left: 18px;
  top: 50%;
  transform: translateY(-50%);
  color: #9ca3af;
  pointer-events: none;
}

.search input {
  width: 100%;
  height: 30px;
  padding: 0 8px 0 30px;
  border: 1px solid rgba(13, 17, 64, 0.12);
  border-radius: 8px;
  background: #f9fafb;
  color: #111827;
  font: inherit;
  font-size: 12.5px;
  outline: none;
  transition: border-color 0.15s, background 0.15s, box-shadow 0.15s;
}

.search input:focus {
  border-color: #10b981;
  background: #fff;
  box-shadow: 0 0 0 3px rgba(16, 185, 129, 0.18);
}

.search input::placeholder {
  color: #9ca3af;
}

/* ── Destination list ── */

.list {
  overflow-y: auto;
  overflow-x: hidden;
  min-height: 0;
  padding: 6px 0;
}

.list::-webkit-scrollbar { width: 8px; }
.list::-webkit-scrollbar-thumb {
  background: rgba(13, 17, 64, 0.16);
  border-radius: 999px;
  border: 2px solid #fff;
  background-clip: padding-box;
}

.list-empty {
  padding: 20px 14px;
  font-size: 12px;
  color: #6b7280;
  text-align: center;
}

.section {
  padding: 4px 0;
}

.section__label {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 14px 4px;
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #9ca3af;
}

.section__label svg { color: #c1c5cd; }

.row {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 6px 14px;
  border: 0;
  background: transparent;
  color: #374151;
  cursor: pointer;
  font: inherit;
  font-size: 12.5px;
  text-align: left;
  user-select: none;
  -webkit-user-select: none;
  border-radius: 0;
  transition: background 0.1s ease, transform 0.12s ease;
  position: relative;
}

.row[data-depth="1"] { padding-left: 30px; }

.row__icon {
  flex-shrink: 0;
  width: 16px;
  display: grid;
  place-items: center;
  color: #9ca3af;
  transition: color 0.1s ease, transform 0.12s ease;
}

.row__name {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #1f2937;
}

.row:hover,
.row.is-focused {
  background: rgba(16, 185, 129, 0.1);
}

.row:hover .row__icon,
.row.is-focused .row__icon {
  color: #10b981;
}

/* During drag, hovered row "lifts" — stronger accent + tiny scale to
 * signal "drop here". .panel[data-dragging] is set by Overlay while a drag
 * gesture is active. */
.panel[data-dragging="true"] .row:hover {
  background: rgba(16, 185, 129, 0.22);
  transform: translateX(2px);
}
.panel[data-dragging="true"] .row:hover .row__icon {
  color: #047857;
  transform: scale(1.15);
}
.panel[data-dragging="true"] .row:hover::before {
  content: "";
  position: absolute;
  left: 0;
  top: 6px;
  bottom: 6px;
  width: 3px;
  border-radius: 0 2px 2px 0;
  background: #10b981;
}

.row.is-saved {
  background: rgba(16, 185, 129, 0.22);
  color: #047857;
  animation: rowFlash 480ms cubic-bezier(0.2, 0.8, 0.2, 1.0);
}

.row.is-saved .row__icon { color: #10b981; }

@keyframes rowFlash {
  0%   { background: rgba(16, 185, 129, 0.5); transform: scale(1); }
  40%  { background: rgba(16, 185, 129, 0.35); }
  100% { background: rgba(16, 185, 129, 0.22); }
}

.row__check {
  margin-left: auto;
  color: #10b981;
  animation: checkPop 320ms cubic-bezier(0.2, 0.85, 0.2, 1.05) backwards;
}

@keyframes checkPop {
  from { transform: scale(0.4); opacity: 0; }
  to   { transform: scale(1); opacity: 1; }
}

/* ── Footer status bar ── */

.footer {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  border-top: 1px solid rgba(13, 17, 64, 0.08);
  background: #f9fafb;
  font-size: 11.5px;
  color: #6b7280;
  min-height: 44px;
}

.footer__pill {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 8px;
  border-radius: 999px;
  background: rgba(16, 185, 129, 0.14);
  color: #047857;
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.footer__label {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #111827;
  font-weight: 500;
  font-size: 12px;
}

.footer__status {
  flex-shrink: 0;
  font-size: 11px;
  font-weight: 500;
  color: #6b7280;
}

.footer__status[data-tone="success"] { color: #047857; }
.footer__status[data-tone="error"] { color: #dc2626; }

/* ── Loading shimmer ── */

.shimmer {
  height: 14px;
  margin: 8px 14px;
  border-radius: 4px;
  background: linear-gradient(
    90deg,
    rgba(13, 17, 64, 0.05) 0%,
    rgba(13, 17, 64, 0.1) 50%,
    rgba(13, 17, 64, 0.05) 100%
  );
  background-size: 200% 100%;
  animation: shimmer 1.4s linear infinite;
}

@keyframes shimmer {
  from { background-position: 200% 0; }
  to { background-position: -200% 0; }
}
`;
