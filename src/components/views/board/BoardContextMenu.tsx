import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Copy,
  Trash2,
  Lock,
  Unlock,
  Eye,
  EyeOff,
  Group,
  Ungroup,
  ArrowUpToLine,
  ArrowDownToLine,
  ArrowUp,
  ArrowDown,
  Frame,
  AlignLeft,
  AlignCenterHorizontal,
  AlignRight,
  AlignStartVertical,
  AlignCenterVertical,
  AlignEndVertical,
  LayoutGrid,
} from "lucide-react";
import { cn } from "../../../lib/utils";

export interface ContextMenuItem {
  kind: "item" | "separator";
  label?: string;
  shortcut?: string;
  icon?: typeof Copy;
  danger?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  /** Renders a nested submenu when this row is active. */
  submenu?: ContextMenuItem[];
}

interface Props {
  x: number;
  y: number;
  items: ContextMenuItem[];
  onClose: () => void;
}

const ROW_H = 28;

/**
 * Floating right-click menu — rendered via a portal to document.body so it
 * escapes the canvas's overflow-hidden clipping (which previously hid every
 * submenu). Submenus open on hover OR click for robustness across input
 * styles. Closes on outside click, Escape, or item activation.
 */
export default function BoardContextMenu({ x, y, items, onClose }: Props) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    // Outside-click closes the menu. We listen for BOTH pointerdown and
    // mousedown on the capture phase of document so we never miss the event
    // (some flows stop bubbling on canvas tools). Submenus render via their
    // own portals, so we walk to the nearest [data-menu-portal] to decide
    // whether the click is "inside" the menu hierarchy.
    const isInsideMenu = (target: EventTarget | null): boolean => {
      const t = target as HTMLElement | null;
      return !!(t && t.closest && t.closest("[data-menu-portal]"));
    };
    const onDown = (e: Event) => {
      if (isInsideMenu(e.target)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    // Defer attaching so the same click that opened the menu doesn't close it.
    const handle = window.setTimeout(() => {
      document.addEventListener("pointerdown", onDown, true);
      document.addEventListener("mousedown", onDown, true);
    }, 0);
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(handle);
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  // Clamp inside viewport.
  const W = 240;
  const realRows = items.filter((i) => i.kind !== "separator").length;
  const seps = items.length - realRows;
  const H = realRows * ROW_H + seps * 9 + 8;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const left = Math.min(x, vw - W - 8);
  const top = Math.min(y, vh - H - 8);

  const node = (
    <div
      ref={ref}
      role="menu"
      aria-label="ボードメニュー"
      onContextMenu={(e) => e.preventDefault()}
      data-menu-portal
      className="board-context-menu fixed z-[10000] min-w-[240px] rounded-lg border border-white/10 bg-black/85 py-1 shadow-2xl backdrop-blur-md"
      style={{ left, top }}
    >
      {items.map((it, i) => (
        <Row key={i} item={it} onClose={onClose} />
      ))}
    </div>
  );
  if (typeof document === "undefined") return node;
  return createPortal(node, document.body);
}

function Row({
  item,
  onClose,
}: {
  item: ContextMenuItem;
  onClose: () => void;
}) {
  const rowRef = useRef<HTMLDivElement | null>(null);
  const [submenuOpen, setSubmenuOpen] = useState(false);
  const [submenuPos, setSubmenuPos] = useState<{ x: number; y: number } | null>(
    null,
  );

  // Compute submenu position based on row's screen bounds, so it can render
  // via portal and not depend on the parent menu's stacking/overflow.
  const openSubmenu = () => {
    const r = rowRef.current?.getBoundingClientRect();
    if (!r) return;
    setSubmenuPos({ x: r.right + 2, y: r.top });
    setSubmenuOpen(true);
  };
  const closeSubmenu = () => setSubmenuOpen(false);

  if (item.kind === "separator") {
    return (
      <div role="separator" className="my-1 h-px bg-white/10" />
    );
  }

  const Icon = item.icon;
  const hasSubmenu = !!(item.submenu && item.submenu.length > 0);

  return (
    <div
      ref={rowRef}
      className="relative"
      onMouseEnter={hasSubmenu ? openSubmenu : undefined}
      onMouseLeave={hasSubmenu ? closeSubmenu : undefined}
    >
      <button
        type="button"
        role="menuitem"
        aria-haspopup={hasSubmenu ? "menu" : undefined}
        aria-expanded={hasSubmenu ? submenuOpen : undefined}
        disabled={item.disabled}
        onClick={(e) => {
          if (item.disabled) return;
          if (hasSubmenu) {
            // Click toggles the submenu — works even if hover lost it.
            e.preventDefault();
            e.stopPropagation();
            if (submenuOpen) closeSubmenu();
            else openSubmenu();
            return;
          }
          item.onClick?.();
          onClose();
        }}
        className={cn(
          "flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[12px] transition",
          item.disabled && "cursor-not-allowed opacity-30",
          !item.disabled &&
            !item.danger &&
            "text-white/85 hover:bg-white/10 hover:text-white",
          !item.disabled &&
            item.danger &&
            "text-[var(--danger)]/90 hover:bg-[var(--danger)]/15 hover:text-[var(--danger)]",
        )}
      >
        {Icon ? (
          <Icon size={12} className="shrink-0 opacity-80" />
        ) : (
          <span className="w-3 shrink-0" />
        )}
        <span className="min-w-0 flex-1 truncate">{item.label}</span>
        {item.shortcut && (
          <span className="font-mono text-[9px] text-white/35">
            {item.shortcut}
          </span>
        )}
        {hasSubmenu && <span className="text-white/45">›</span>}
      </button>

      {hasSubmenu && submenuOpen && submenuPos && (
        <PortalSubmenu
          x={submenuPos.x}
          y={submenuPos.y}
          items={item.submenu!}
          onClose={onClose}
          onLeave={closeSubmenu}
        />
      )}
    </div>
  );
}

function PortalSubmenu({
  x,
  y,
  items,
  onClose,
  onLeave,
}: {
  x: number;
  y: number;
  items: ContextMenuItem[];
  onClose: () => void;
  onLeave: () => void;
}) {
  const W = 220;
  const realRows = items.filter((i) => i.kind !== "separator").length;
  const seps = items.length - realRows;
  const H = realRows * ROW_H + seps * 9 + 8;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const left = Math.min(x, vw - W - 8);
  const top = Math.min(y, vh - H - 8);
  const node = (
    <div
      role="menu"
      onMouseLeave={onLeave}
      data-menu-portal
      className="fixed z-[10001] min-w-[220px] rounded-lg border border-white/10 bg-black/85 py-1 shadow-2xl backdrop-blur-md"
      style={{ left, top }}
    >
      {items.map((it, i) => (
        <Row key={i} item={it} onClose={onClose} />
      ))}
    </div>
  );
  if (typeof document === "undefined") return node;
  return createPortal(node, document.body);
}

export const ICONS = {
  Copy,
  Trash2,
  Lock,
  Unlock,
  Eye,
  EyeOff,
  Group,
  Ungroup,
  ArrowUpToLine,
  ArrowDownToLine,
  ArrowUp,
  ArrowDown,
  Frame,
  AlignLeft,
  AlignCenterHorizontal,
  AlignRight,
  AlignStartVertical,
  AlignCenterVertical,
  AlignEndVertical,
  LayoutGrid,
};
