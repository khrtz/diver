import { Pen, Highlighter, Pencil, Eraser, Brush } from "lucide-react";
import { cn } from "../../../lib/utils";

export type PenStyle = "ink" | "marker" | "highlighter" | "pencil" | "eraser";

interface Props {
  color: string;
  width: number;
  style: PenStyle;
  onColorChange: (c: string) => void;
  onWidthChange: (w: number) => void;
  onStyleChange: (s: PenStyle) => void;
  /** Closes the picker (clicked elsewhere or tool changed). */
  onDismiss?: () => void;
}

const COLORS = [
  "#ededee",
  "#1a1a22",
  "#ff5371",
  "#fbbf24",
  "#10b981",
  "#5cc8ff",
  "#a78bfa",
  "#ec4899",
  "#f97316",
  "#06b6d4",
];

const STYLES: Array<{ id: PenStyle; label: string; icon: typeof Pen }> = [
  { id: "ink", label: "ペン", icon: Pen },
  { id: "marker", label: "マーカー", icon: Brush },
  { id: "highlighter", label: "蛍光", icon: Highlighter },
  { id: "pencil", label: "鉛筆", icon: Pencil },
  { id: "eraser", label: "消しゴム", icon: Eraser },
];

const WIDTH_PRESETS = [1.5, 3, 6, 12, 24];

/**
 * Floating pen palette — color, style, and width. Sits next to the left
 * tool rail when pen tool is active. Always visible while drawing so the
 * user never has to leave the canvas to change inks.
 */
export default function BoardPenPicker({
  color,
  width,
  style,
  onColorChange,
  onWidthChange,
  onStyleChange,
}: Props) {
  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      className="pointer-events-auto absolute bottom-12 left-1/2 flex -translate-x-1/2 items-center gap-3 rounded-xl border border-white/10 bg-black/70 px-3 py-2 shadow-2xl backdrop-blur-md"
    >
      {/* Style — horizontal pill row */}
      <div className="flex items-center gap-1">
        {STYLES.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            onClick={() => onStyleChange(id)}
            title={label}
            className={cn(
              "flex h-8 w-8 items-center justify-center rounded-md border text-white/80 transition",
              style === id
                ? "border-[var(--accent)] bg-[var(--accent)]/20 text-white"
                : "border-white/10 hover:bg-white/10",
            )}
          >
            <Icon size={13} />
          </button>
        ))}
      </div>

      <span className="h-7 w-px bg-white/10" />

      {/* Colors — disabled for eraser */}
      <div className="flex items-center gap-1">
        {COLORS.map((c) => (
          <button
            key={c}
            onClick={() => onColorChange(c)}
            title={c}
            disabled={style === "eraser"}
            className={cn(
              "h-6 w-6 rounded-full border transition",
              color === c
                ? "border-[var(--accent)] ring-2 ring-[var(--accent)]/50"
                : "border-white/15 hover:border-white/40",
              style === "eraser" && "cursor-not-allowed opacity-30",
            )}
            style={{ background: c }}
          />
        ))}
        <label
          className={cn(
            "ml-1 flex h-6 w-6 items-center justify-center rounded-full border border-white/15 transition",
            style === "eraser" && "cursor-not-allowed opacity-30",
          )}
          title="カスタム色"
        >
          <input
            type="color"
            value={color}
            disabled={style === "eraser"}
            onChange={(e) => onColorChange(e.target.value)}
            className="h-full w-full cursor-pointer rounded-full border-0 bg-transparent p-0"
            style={{ appearance: "none" }}
          />
        </label>
      </div>

      <span className="h-7 w-px bg-white/10" />

      {/* Width — preset chips + slider */}
      <div className="flex items-center gap-1">
        {WIDTH_PRESETS.map((w) => (
          <button
            key={w}
            onClick={() => onWidthChange(w)}
            title={`${w}px`}
            className={cn(
              "grid h-8 w-8 place-items-center rounded-md border transition",
              Math.abs(width - w) < 0.4
                ? "border-[var(--accent)] bg-[var(--accent)]/15"
                : "border-white/10 hover:bg-white/10",
            )}
          >
            <span
              className="block rounded-full"
              style={{
                width: Math.min(20, Math.max(2, w)),
                height: Math.min(20, Math.max(2, w)),
                background: style === "eraser" ? "#fff" : color,
              }}
            />
          </button>
        ))}
        <div className="ml-1 flex items-center gap-1.5">
          <input
            type="range"
            min={0.5}
            max={32}
            step={0.5}
            value={width}
            onChange={(e) => onWidthChange(parseFloat(e.target.value))}
            className="w-20 accent-[var(--accent)]"
          />
          <span className="w-7 text-right font-mono text-[10px] text-white/55 tabular-nums">
            {width.toFixed(1)}
          </span>
        </div>
      </div>

      <span className="h-7 w-px bg-white/10" />

      <span className="text-[9.5px] text-white/45">Esc で抜ける</span>
    </div>
  );
}
