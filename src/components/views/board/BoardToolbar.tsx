import {
  MousePointer2,
  Hand,
  Type,
  StickyNote,
  Square,
  Circle,
  ArrowRight,
  Frame,
  Group,
  Ungroup,
  Lock,
  Unlock,
  Eye,
  EyeOff,
  Copy,
  Trash2,
  ArrowUpToLine,
  ArrowDownToLine,
  LayoutGrid,
  Pencil,
  Smile,
} from "lucide-react";
import { cn } from "../../../lib/utils";

export type Tool =
  | "select"
  | "hand"
  | "text"
  | "sticky"
  | "rect"
  | "ellipse"
  | "arrow"
  | "frame"
  | "pen"
  | "stamp";

interface Props {
  tool: Tool;
  onToolChange: (t: Tool) => void;
  selectionCount: number;
  /** Whether the active selection is locked (mixed counts as not locked). */
  selectionLocked: boolean;
  selectionHidden: boolean;
  onGroup: () => void;
  onUngroup: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onBringFront: () => void;
  onSendBack: () => void;
  onToggleLock: () => void;
  onToggleHidden: () => void;
  onTidy: () => void;
}

interface ToolDef {
  id: Tool;
  label: string;
  icon: typeof MousePointer2;
  shortcut: string;
}

const TOOLS: ToolDef[] = [
  { id: "select", label: "選択", icon: MousePointer2, shortcut: "V" },
  { id: "hand", label: "パン", icon: Hand, shortcut: "H" },
  { id: "text", label: "テキスト", icon: Type, shortcut: "T" },
  { id: "sticky", label: "付箋", icon: StickyNote, shortcut: "N" },
  { id: "pen", label: "ペン", icon: Pencil, shortcut: "P" },
  { id: "stamp", label: "スタンプ", icon: Smile, shortcut: "S" },
  { id: "rect", label: "矩形", icon: Square, shortcut: "R" },
  { id: "ellipse", label: "楕円", icon: Circle, shortcut: "O" },
  { id: "arrow", label: "矢印", icon: ArrowRight, shortcut: "A" },
  { id: "frame", label: "フレーム", icon: Frame, shortcut: "F" },
];

/**
 * Floating tool palette — left-side vertical bar (top) plus a context strip
 * that appears when something is selected. Designed to feel like Figma/Miro:
 * one click to switch tool, single-letter shortcuts, persistent across pans.
 */
export default function BoardToolbar({
  tool,
  onToolChange,
  selectionCount,
  selectionLocked,
  selectionHidden,
  onGroup,
  onUngroup,
  onDuplicate,
  onDelete,
  onBringFront,
  onSendBack,
  onToggleLock,
  onToggleHidden,
  onTidy,
}: Props) {
  return (
    <>
      {/* Tools — vertical bar, top-left */}
      <div className="pointer-events-auto absolute left-3 top-3 flex flex-col gap-1 rounded-xl border border-white/10 bg-black/60 p-1 shadow-2xl backdrop-blur-md">
        {TOOLS.map((d) => {
          const Icon = d.icon;
          const active = tool === d.id;
          return (
            <button
              key={d.id}
              onClick={() => onToolChange(d.id)}
              title={`${d.label} (${d.shortcut})`}
              className={cn(
                "group relative flex h-8 w-8 items-center justify-center rounded-md transition",
                active
                  ? "bg-[var(--accent)] text-white shadow-md"
                  : "text-white/75 hover:bg-white/10 hover:text-white",
              )}
              aria-pressed={active}
            >
              <Icon size={14} strokeWidth={active ? 2.4 : 2} />
              <span
                className={cn(
                  "pointer-events-none absolute right-[-22px] top-1/2 -translate-y-1/2 font-mono text-[9px]",
                  active ? "text-white/70" : "text-white/35",
                )}
              >
                {d.shortcut}
              </span>
            </button>
          );
        })}
      </div>

      {/* Context strip — appears centered when there's a selection */}
      {selectionCount > 0 && (
        <div className="pointer-events-auto absolute left-1/2 top-3 flex -translate-x-1/2 items-center gap-0.5 rounded-xl border border-white/10 bg-black/60 px-1 py-1 shadow-2xl backdrop-blur-md">
          <span className="px-2 font-mono text-[10px] text-white/55">
            {selectionCount} 選択
          </span>
          <Divider />
          <CtxBtn
            title="グループ化 (⌘G)"
            icon={Group}
            onClick={onGroup}
            disabled={selectionCount < 2}
          />
          <CtxBtn
            title="グループ解除 (⌘⇧G)"
            icon={Ungroup}
            onClick={onUngroup}
          />
          <Divider />
          <CtxBtn
            title="最前面 (⌘⇧])"
            icon={ArrowUpToLine}
            onClick={onBringFront}
          />
          <CtxBtn
            title="最背面 (⌘⇧[)"
            icon={ArrowDownToLine}
            onClick={onSendBack}
          />
          <Divider />
          <CtxBtn
            title="整頓"
            icon={LayoutGrid}
            onClick={onTidy}
            disabled={selectionCount < 2}
          />
          <CtxBtn
            title="複製 (⌘D)"
            icon={Copy}
            onClick={onDuplicate}
          />
          <CtxBtn
            title={selectionLocked ? "ロック解除 (⌘L)" : "ロック (⌘L)"}
            icon={selectionLocked ? Unlock : Lock}
            onClick={onToggleLock}
            active={selectionLocked}
          />
          <CtxBtn
            title={selectionHidden ? "表示 (⌘⇧H)" : "非表示 (⌘⇧H)"}
            icon={selectionHidden ? EyeOff : Eye}
            onClick={onToggleHidden}
            active={selectionHidden}
          />
          <Divider />
          <CtxBtn
            title="削除 (Del)"
            icon={Trash2}
            onClick={onDelete}
            danger
          />
        </div>
      )}
    </>
  );
}

function Divider() {
  return <span className="mx-0.5 h-5 w-px shrink-0 bg-white/10" />;
}

function CtxBtn({
  title,
  icon: Icon,
  onClick,
  disabled,
  active,
  danger,
}: {
  title: string;
  icon: typeof MousePointer2;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      title={title}
      disabled={disabled}
      className={cn(
        "flex h-7 w-7 items-center justify-center rounded-md transition",
        disabled && "cursor-not-allowed opacity-30",
        !disabled && !active && !danger && "text-white/75 hover:bg-white/10 hover:text-white",
        active && "bg-white/15 text-white",
        danger && !disabled && "text-white/75 hover:bg-[var(--danger)]/20 hover:text-[var(--danger)]",
      )}
    >
      <Icon size={13} />
    </button>
  );
}
