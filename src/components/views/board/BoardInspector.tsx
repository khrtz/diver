import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Italic,
  Strikethrough,
  Type as TypeIcon,
  Square as SquareIcon,
  RectangleHorizontal,
  RectangleVertical,
  Cloud,
  Diamond,
} from "lucide-react";
import type {
  Annotation,
  ArrowAnnotation,
  DrawAnnotation,
  FrameAnnotation,
  GroupAnnotation,
  ShapeAnnotation,
  StampAnnotation,
  StickyAnnotation,
  StickyShape,
  TextAnnotation,
} from "./boardModel";
import { DEFAULT_STICKY_COLORS, DEFAULT_STAMPS } from "./boardModel";
import { cn } from "../../../lib/utils";

interface Props {
  annotation: Annotation;
  onChange: (a: Annotation) => void;
}

const SHAPE_FILLS = [
  "transparent",
  "rgba(255,255,255,0.06)",
  "rgba(16,185,129,0.18)",
  "rgba(92,200,255,0.18)",
  "rgba(255,83,113,0.18)",
  "rgba(253,224,71,0.18)",
];

const STROKE_COLORS = [
  "#ededee",
  "#5cc8ff",
  "#10b981",
  "#ff5371",
  "#fbbf24",
  "#a78bfa",
  "#f472b6",
];

const TEXT_COLORS = [
  "#ededee",
  "#5cc8ff",
  "#10b981",
  "#ff5371",
  "#fbbf24",
  "#a78bfa",
  "#0d1140",
];

/**
 * Right-side property editor for whichever annotation is currently selected.
 * Each branch is type-specific because the editable surface differs (fonts
 * for text, colors for sticky, stroke for shapes/arrows, name for frames).
 */
export default function BoardInspector({ annotation: a, onChange }: Props) {
  return (
    <div className="border-b border-[var(--border)] bg-[var(--panel-2-solid)] p-3">
      <div className="mb-2 flex items-center gap-2">
        <span className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">
          {labelForKind(a.kind)}
        </span>
      </div>
      {a.kind === "text" && (
        <TextInspector a={a as TextAnnotation} onChange={onChange} />
      )}
      {a.kind === "sticky" && (
        <StickyInspector a={a as StickyAnnotation} onChange={onChange} />
      )}
      {a.kind === "draw" && (
        <DrawInspector a={a as DrawAnnotation} onChange={onChange} />
      )}
      {a.kind === "stamp" && (
        <StampInspector a={a as StampAnnotation} onChange={onChange} />
      )}
      {(a.kind === "rect" || a.kind === "ellipse") && (
        <ShapeInspector a={a as ShapeAnnotation} onChange={onChange} />
      )}
      {a.kind === "arrow" && (
        <ArrowInspector a={a as ArrowAnnotation} onChange={onChange} />
      )}
      {a.kind === "frame" && (
        <FrameInspector a={a as FrameAnnotation} onChange={onChange} />
      )}
      {a.kind === "group" && (
        <GroupInspector a={a as GroupAnnotation} onChange={onChange} />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- shared

function Row({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="mb-2 flex items-center gap-2 last:mb-0">
      <span className="w-12 shrink-0 text-[10px] uppercase tracking-wide text-[var(--text-muted)]">
        {label}
      </span>
      <div className="flex min-w-0 flex-1 items-center gap-1">{children}</div>
    </div>
  );
}

function ColorSwatches({
  values,
  current,
  onPick,
  allowTransparent,
}: {
  values: string[];
  current: string;
  onPick: (c: string) => void;
  allowTransparent?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1">
      {values.map((c) => {
        const isTransparent = c === "transparent";
        return (
          <button
            key={c}
            onClick={() => onPick(c)}
            title={c}
            className={cn(
              "h-5 w-5 rounded border transition",
              current === c
                ? "border-[var(--accent)] ring-1 ring-[var(--accent)]"
                : "border-white/15 hover:border-white/30",
            )}
            style={{
              background:
                isTransparent && allowTransparent
                  ? "repeating-conic-gradient(#666 0% 25%, #999 0% 50%) 50% / 8px 8px"
                  : c,
            }}
          />
        );
      })}
    </div>
  );
}

function NumberInput({
  value,
  onChange,
  min,
  max,
  step,
  suffix,
}: {
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
}) {
  return (
    <div className="flex items-center gap-1 rounded border border-[var(--border)] bg-black/30 px-1.5">
      <input
        type="number"
        value={Math.round(value * 100) / 100}
        onChange={(e) => {
          const v = parseFloat(e.target.value);
          if (!Number.isNaN(v)) onChange(v);
        }}
        min={min}
        max={max}
        step={step ?? 1}
        className="w-12 bg-transparent text-[11px] text-[var(--text)] outline-none"
      />
      {suffix && (
        <span className="text-[10px] text-[var(--text-muted)]">{suffix}</span>
      )}
    </div>
  );
}

function TextInput({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <input
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      className="min-w-0 flex-1 rounded border border-[var(--border)] bg-black/30 px-2 py-1 text-[11px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
    />
  );
}

// ---------------------------------------------------------------- text

function TextInspector({
  a,
  onChange,
}: {
  a: TextAnnotation;
  onChange: (a: Annotation) => void;
}) {
  return (
    <>
      <Row label="サイズ">
        <NumberInput
          value={a.fontSize}
          onChange={(v) => onChange({ ...a, fontSize: Math.max(8, v) })}
          min={8}
          max={200}
          suffix="px"
        />
      </Row>
      <Row label="装飾">
        <button
          onClick={() => onChange({ ...a, bold: !a.bold })}
          className={cn(
            "flex h-6 w-6 items-center justify-center rounded border",
            a.bold
              ? "border-[var(--accent)] bg-[var(--accent)]/20 text-[var(--text)]"
              : "border-white/10 text-[var(--text-dim)] hover:bg-white/5",
          )}
        >
          <Bold size={11} />
        </button>
        <button
          onClick={() => onChange({ ...a, italic: !a.italic })}
          className={cn(
            "flex h-6 w-6 items-center justify-center rounded border",
            a.italic
              ? "border-[var(--accent)] bg-[var(--accent)]/20 text-[var(--text)]"
              : "border-white/10 text-[var(--text-dim)] hover:bg-white/5",
          )}
        >
          <Italic size={11} />
        </button>
      </Row>
      <Row label="揃え">
        {(
          [
            { v: "left" as const, Icon: AlignLeft },
            { v: "center" as const, Icon: AlignCenter },
            { v: "right" as const, Icon: AlignRight },
          ]
        ).map(({ v, Icon }) => (
          <button
            key={v}
            onClick={() => onChange({ ...a, align: v })}
            className={cn(
              "flex h-6 w-6 items-center justify-center rounded border",
              a.align === v
                ? "border-[var(--accent)] bg-[var(--accent)]/20 text-[var(--text)]"
                : "border-white/10 text-[var(--text-dim)] hover:bg-white/5",
            )}
          >
            <Icon size={11} />
          </button>
        ))}
      </Row>
      <Row label="色">
        <ColorSwatches
          values={TEXT_COLORS}
          current={a.color}
          onPick={(c) => onChange({ ...a, color: c })}
        />
      </Row>
    </>
  );
}

// ---------------------------------------------------------------- sticky

function StickyInspector({
  a,
  onChange,
}: {
  a: StickyAnnotation;
  onChange: (a: Annotation) => void;
}) {
  const shapes: Array<{ v: StickyShape; Icon: typeof SquareIcon; label: string }> = [
    { v: "square", Icon: SquareIcon, label: "正方形" },
    { v: "wide", Icon: RectangleHorizontal, label: "横長" },
    { v: "tall", Icon: RectangleVertical, label: "縦長" },
    { v: "cloud", Icon: Cloud, label: "雲" },
    { v: "diamond", Icon: Diamond, label: "ダイア" },
  ];
  const fonts: Array<{ v: NonNullable<StickyAnnotation["fontFamily"]>; label: string }> = [
    { v: "sans", label: "Aa" },
    { v: "serif", label: "Aa" },
    { v: "mono", label: "Aa" },
    { v: "handwritten", label: "Aa" },
  ];
  const fontFamilyHint: Record<string, string> = {
    sans: "Inter, system-ui, sans-serif",
    serif: '"Source Serif Pro", Georgia, serif',
    mono: '"JetBrains Mono", ui-monospace, monospace',
    handwritten: '"Caveat", "Comic Sans MS", cursive',
  };
  return (
    <>
      <Row label="紙色">
        <ColorSwatches
          values={DEFAULT_STICKY_COLORS}
          current={a.color}
          onPick={(c) => onChange({ ...a, color: c })}
        />
      </Row>
      <Row label="アクセント">
        <ColorSwatches
          values={["#10b981", "#5cc8ff", "#f59e0b", "#ef4444", "#a78bfa", "#ec4899", "transparent"]}
          current={a.accent ?? "transparent"}
          onPick={(c) =>
            onChange({ ...a, accent: c === "transparent" ? null : c })
          }
          allowTransparent
        />
      </Row>
      <Row label="形状">
        {shapes.map(({ v, Icon, label }) => (
          <button
            key={v}
            onClick={() => onChange({ ...a, shape: v })}
            title={label}
            className={cn(
              "flex h-6 w-6 items-center justify-center rounded border",
              (a.shape ?? "square") === v
                ? "border-[var(--accent)] bg-[var(--accent)]/20 text-[var(--text)]"
                : "border-white/10 text-[var(--text-dim)] hover:bg-white/5",
            )}
          >
            <Icon size={11} />
          </button>
        ))}
      </Row>
      <Row label="装飾">
        <button
          onClick={() => onChange({ ...a, bold: !a.bold })}
          className={cn(
            "flex h-6 w-6 items-center justify-center rounded border",
            a.bold
              ? "border-[var(--accent)] bg-[var(--accent)]/20 text-[var(--text)]"
              : "border-white/10 text-[var(--text-dim)] hover:bg-white/5",
          )}
        >
          <Bold size={11} />
        </button>
        <button
          onClick={() => onChange({ ...a, italic: !a.italic })}
          className={cn(
            "flex h-6 w-6 items-center justify-center rounded border",
            a.italic
              ? "border-[var(--accent)] bg-[var(--accent)]/20 text-[var(--text)]"
              : "border-white/10 text-[var(--text-dim)] hover:bg-white/5",
          )}
        >
          <Italic size={11} />
        </button>
        <button
          onClick={() => onChange({ ...a, strike: !a.strike })}
          className={cn(
            "flex h-6 w-6 items-center justify-center rounded border",
            a.strike
              ? "border-[var(--accent)] bg-[var(--accent)]/20 text-[var(--text)]"
              : "border-white/10 text-[var(--text-dim)] hover:bg-white/5",
          )}
        >
          <Strikethrough size={11} />
        </button>
      </Row>
      <Row label="字体">
        {fonts.map(({ v, label }) => (
          <button
            key={v}
            onClick={() => onChange({ ...a, fontFamily: v })}
            className={cn(
              "flex h-6 min-w-6 items-center justify-center rounded border px-1 text-[11px]",
              (a.fontFamily ?? "sans") === v
                ? "border-[var(--accent)] bg-[var(--accent)]/20 text-[var(--text)]"
                : "border-white/10 text-[var(--text-dim)] hover:bg-white/5",
            )}
            style={{ fontFamily: fontFamilyHint[v] }}
            title={v}
          >
            {label}
          </button>
        ))}
      </Row>
      <Row label="サイズ">
        <NumberInput
          value={a.fontSize}
          onChange={(v) => onChange({ ...a, fontSize: Math.max(8, v) })}
          min={8}
          max={64}
          suffix="px"
        />
      </Row>
      <Row label="傾き">
        <NumberInput
          value={a.tilt ?? 0}
          onChange={(v) => onChange({ ...a, tilt: Math.max(-15, Math.min(15, v)) })}
          min={-15}
          max={15}
          step={1}
          suffix="°"
        />
        <button
          onClick={() => onChange({ ...a, tilt: (Math.random() - 0.5) * 8 })}
          title="ランダム"
          className="rounded border border-white/10 px-1.5 py-0.5 text-[10px] text-[var(--text-dim)] hover:bg-white/5"
        >
          ↻
        </button>
      </Row>
    </>
  );
}

function DrawInspector({
  a,
  onChange,
}: {
  a: DrawAnnotation;
  onChange: (a: Annotation) => void;
}) {
  return (
    <>
      <Row label="色">
        <ColorSwatches
          values={["#ededee", "#ff5371", "#fbbf24", "#10b981", "#5cc8ff", "#a78bfa", "#0d1140"]}
          current={a.stroke}
          onPick={(c) => onChange({ ...a, stroke: c })}
        />
      </Row>
      <Row label="太さ">
        <NumberInput
          value={a.strokeWidth}
          onChange={(v) => onChange({ ...a, strokeWidth: Math.max(0.5, v) })}
          min={0.5}
          max={40}
          step={0.5}
          suffix="px"
        />
      </Row>
      <Row label="種類">
        {(["ink", "marker", "highlighter"] as const).map((s) => (
          <button
            key={s}
            onClick={() => onChange({ ...a, style: s })}
            className={cn(
              "rounded border px-2 py-0.5 text-[10px]",
              (a.style ?? "ink") === s
                ? "border-[var(--accent)] bg-[var(--accent)]/20 text-[var(--text)]"
                : "border-white/10 text-[var(--text-dim)] hover:bg-white/5",
            )}
          >
            {s === "ink" ? "ペン" : s === "marker" ? "マーカー" : "蛍光"}
          </button>
        ))}
      </Row>
    </>
  );
}

function StampInspector({
  a,
  onChange,
}: {
  a: StampAnnotation;
  onChange: (a: Annotation) => void;
}) {
  return (
    <>
      <Row label="絵文字">
        <input
          value={a.emoji}
          onChange={(e) => onChange({ ...a, emoji: e.target.value })}
          className="w-12 rounded border border-[var(--border)] bg-black/30 px-2 py-1 text-center text-[16px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
          maxLength={4}
        />
      </Row>
      <Row label="">
        <div className="flex flex-wrap gap-1">
          {DEFAULT_STAMPS.map((e) => (
            <button
              key={e}
              onClick={() => onChange({ ...a, emoji: e })}
              className={cn(
                "h-6 w-6 rounded border text-[14px]",
                a.emoji === e
                  ? "border-[var(--accent)] bg-[var(--accent)]/20"
                  : "border-white/10 hover:bg-white/5",
              )}
            >
              {e}
            </button>
          ))}
        </div>
      </Row>
    </>
  );
}

void TypeIcon;

// ---------------------------------------------------------------- shape

function ShapeInspector({
  a,
  onChange,
}: {
  a: ShapeAnnotation;
  onChange: (a: Annotation) => void;
}) {
  return (
    <>
      <Row label="塗り">
        <ColorSwatches
          values={SHAPE_FILLS}
          current={a.fill}
          onPick={(c) => onChange({ ...a, fill: c })}
          allowTransparent
        />
      </Row>
      <Row label="線色">
        <ColorSwatches
          values={STROKE_COLORS}
          current={a.stroke}
          onPick={(c) => onChange({ ...a, stroke: c })}
        />
      </Row>
      <Row label="線幅">
        <NumberInput
          value={a.strokeWidth}
          onChange={(v) =>
            onChange({ ...a, strokeWidth: Math.max(0, v) })
          }
          min={0}
          max={20}
          step={0.5}
          suffix="px"
        />
      </Row>
      <Row label="ラベル">
        <TextInput
          value={a.text ?? ""}
          onChange={(v) => onChange({ ...a, text: v })}
          placeholder="テキスト"
        />
      </Row>
    </>
  );
}

// ---------------------------------------------------------------- arrow

function ArrowInspector({
  a,
  onChange,
}: {
  a: ArrowAnnotation;
  onChange: (a: Annotation) => void;
}) {
  return (
    <>
      <Row label="色">
        <ColorSwatches
          values={STROKE_COLORS}
          current={a.stroke}
          onPick={(c) => onChange({ ...a, stroke: c })}
        />
      </Row>
      <Row label="太さ">
        <NumberInput
          value={a.strokeWidth}
          onChange={(v) =>
            onChange({ ...a, strokeWidth: Math.max(1, v) })
          }
          min={1}
          max={20}
          step={0.5}
          suffix="px"
        />
      </Row>
      <Row label="矢印">
        <button
          onClick={() =>
            onChange({
              ...a,
              endHead: a.endHead === "arrow" ? "none" : "arrow",
            })
          }
          className={cn(
            "rounded border px-2 py-1 text-[10px]",
            a.endHead === "arrow"
              ? "border-[var(--accent)] bg-[var(--accent)]/20 text-[var(--text)]"
              : "border-white/10 text-[var(--text-dim)] hover:bg-white/5",
          )}
        >
          {a.endHead === "arrow" ? "あり" : "なし"}
        </button>
      </Row>
    </>
  );
}

// ---------------------------------------------------------------- frame

function FrameInspector({
  a,
  onChange,
}: {
  a: FrameAnnotation;
  onChange: (a: Annotation) => void;
}) {
  return (
    <>
      <Row label="名前">
        <TextInput
          value={a.name}
          onChange={(v) => onChange({ ...a, name: v })}
          placeholder="フレーム"
        />
      </Row>
      <Row label="塗り">
        <ColorSwatches
          values={SHAPE_FILLS}
          current={a.fill}
          onPick={(c) => onChange({ ...a, fill: c })}
          allowTransparent
        />
      </Row>
      <Row label="枠">
        <ColorSwatches
          values={STROKE_COLORS}
          current={a.stroke}
          onPick={(c) => onChange({ ...a, stroke: c })}
        />
      </Row>
    </>
  );
}

// ---------------------------------------------------------------- group

function GroupInspector({
  a,
  onChange,
}: {
  a: GroupAnnotation;
  onChange: (a: Annotation) => void;
}) {
  return (
    <Row label="名前">
      <TextInput
        value={a.name ?? ""}
        onChange={(v) => onChange({ ...a, name: v })}
        placeholder="グループ"
      />
    </Row>
  );
}

function labelForKind(k: Annotation["kind"]): string {
  switch (k) {
    case "text":
      return "テキスト";
    case "sticky":
      return "付箋";
    case "rect":
      return "矩形";
    case "ellipse":
      return "楕円";
    case "arrow":
      return "矢印";
    case "frame":
      return "フレーム";
    case "group":
      return "グループ";
    case "draw":
      return "手書き";
    case "stamp":
      return "スタンプ";
    case "imageRef":
      return "画像リンク";
  }
}
