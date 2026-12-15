import { useEffect, useState, useRef } from "react";
import { createPortal } from "react-dom";
import { cn } from "../../lib/utils";

export interface MenuItem {
  /** "—" for a separator. */
  kind?: "item" | "separator";
  label?: string;
  icon?: React.ReactNode;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  /** Submenu items. Hover opens, click on parent does nothing. */
  children?: MenuItem[];
}

interface OpenPayload {
  x: number;
  y: number;
  items: MenuItem[];
}

/** Singleton context-menu service: any component can call `openContextMenu`
 *  with an event + items, and a single rendered portal handles position +
 *  outside-click dismissal. */
let openHandler: ((p: OpenPayload) => void) | null = null;

export function openContextMenu(
  event: React.MouseEvent | MouseEvent,
  items: MenuItem[],
) {
  event.preventDefault();
  if (!openHandler) return;
  const x = "clientX" in event ? event.clientX : 0;
  const y = "clientY" in event ? event.clientY : 0;
  openHandler({ x, y, items });
}

export default function ContextMenuRoot() {
  const [state, setState] = useState<OpenPayload | null>(null);

  useEffect(() => {
    openHandler = setState;
    return () => {
      openHandler = null;
    };
  }, []);

  useEffect(() => {
    if (!state) return;
    const close = () => setState(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    // Defer to next tick so the right-click that opened it doesn't immediately
    // close it.
    const timer = window.setTimeout(() => {
      window.addEventListener("mousedown", close);
      window.addEventListener("scroll", close, true);
      window.addEventListener("contextmenu", close);
      window.addEventListener("keydown", onKey);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("mousedown", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("contextmenu", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [state]);

  if (!state) return null;
  return createPortal(
    <Menu
      x={state.x}
      y={state.y}
      items={state.items}
      onClose={() => setState(null)}
    />,
    document.body,
  );
}

function Menu({
  x,
  y,
  items,
  onClose,
}: {
  x: number;
  y: number;
  items: MenuItem[];
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState({ left: x, top: y });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const w = window.innerWidth;
    const h = window.innerHeight;
    let nx = x;
    let ny = y;
    if (x + r.width > w - 4) nx = Math.max(4, w - r.width - 4);
    if (y + r.height > h - 4) ny = Math.max(4, h - r.height - 4);
    setPos({ left: nx, top: ny });
  }, [x, y]);

  return (
    <div
      ref={ref}
      role="menu"
      onMouseDown={(e) => e.stopPropagation()}
      style={{ left: pos.left, top: pos.top, position: "fixed", zIndex: 60 }}
      className="min-w-[200px] overflow-hidden rounded-lg border border-[var(--border-strong)] bg-[var(--panel-solid)] py-1 shadow-2xl"
    >
      {items.map((it, i) => {
        if (it.kind === "separator") {
          return <div key={i} className="my-1 h-px bg-[var(--border)]" />;
        }
        return (
          <Item
            key={i}
            item={it}
            onClose={onClose}
          />
        );
      })}
    </div>
  );
}

function Item({ item, onClose }: { item: MenuItem; onClose: () => void }) {
  const hasChildren = item.children && item.children.length > 0;
  return (
    <button
      role="menuitem"
      disabled={item.disabled}
      onClick={() => {
        if (item.disabled) return;
        item.onClick?.();
        onClose();
      }}
      className={cn(
        "flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] transition",
        item.disabled
          ? "cursor-not-allowed text-[var(--text-muted)]"
          : item.danger
            ? "text-[var(--danger)] hover:bg-[var(--danger)]/10"
            : "text-[var(--text)] hover:bg-[var(--accent)]/15",
      )}
    >
      <span
        className={cn(
          "flex h-4 w-4 shrink-0 items-center justify-center",
          item.disabled ? "text-[var(--text-muted)]" : "text-[var(--text-dim)]",
        )}
      >
        {item.icon}
      </span>
      <span className="flex-1 truncate">{item.label}</span>
      {item.shortcut && (
        <span className="font-mono text-[10px] text-[var(--text-muted)]">
          {item.shortcut}
        </span>
      )}
      {hasChildren && <span className="text-[var(--text-muted)]">▸</span>}
    </button>
  );
}
