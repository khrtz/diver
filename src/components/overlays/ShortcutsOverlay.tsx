import { useEffect } from "react";
import { X } from "lucide-react";

interface Props {
  open: boolean;
  onClose: () => void;
}

interface ShortcutSection {
  title: string;
  rows: Array<[string, string]>;
}

/**
 * App-wide keyboard shortcuts cheat sheet. Opens with `?` from anywhere
 * (the App-level handler in App.tsx wires this up). The content is
 * organized by area — Global / Library / Board / Lightbox — so the user
 * can find what they need by context, not by alphabet.
 *
 * Designed as a centered modal with three columns. The visual language
 * borrows from macOS Settings.app — translucent panel, subtle dividers,
 * monospaced kbd badges with rounded corners.
 */
export default function ShortcutsOverlay({ open, onClose }: Props) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="キーボードショートカット"
      className="fixed inset-0 z-[300] flex items-center justify-center bg-black/70 p-8 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[85vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--panel-solid)] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3">
          <div>
            <div className="text-[14px] font-semibold text-[var(--text)]">
              キーボードショートカット
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">
              ? でいつでも開く · Esc で閉じる
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded p-1 text-[var(--text-dim)] transition hover:bg-white/5 hover:text-[var(--text)]"
          >
            <X size={14} />
          </button>
        </div>
        <div className="overflow-y-auto p-6">
          <div className="grid grid-cols-2 gap-x-10 gap-y-8 lg:grid-cols-3">
            {SECTIONS.map((s) => (
              <Section key={s.title} title={s.title} rows={s.rows} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function Section({ title, rows }: ShortcutSection) {
  return (
    <div>
      <div className="mb-2 border-b border-[var(--border)] pb-1.5 text-[10px] font-bold uppercase tracking-[0.18em] text-[var(--accent)]">
        {title}
      </div>
      <div className="space-y-1.5">
        {rows.map(([key, desc]) => (
          <div key={key + desc} className="flex items-center gap-2">
            <KbdSeq seq={key} />
            <span className="text-[12px] text-[var(--text-dim)]">{desc}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Renders a `+`-separated key combo as styled kbd badges. */
function KbdSeq({ seq }: { seq: string }) {
  const parts = seq.split(/\s*\+\s*/);
  return (
    <span className="inline-flex shrink-0 items-center gap-1">
      {parts.map((p, i) => (
        <span key={i} className="inline-flex items-center gap-1">
          <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded border border-[var(--border-strong)] bg-[var(--panel-2)] px-1.5 font-mono text-[10.5px] text-[var(--text)]">
            {p}
          </kbd>
          {i < parts.length - 1 && (
            <span className="text-[10px] text-[var(--text-muted)]">+</span>
          )}
        </span>
      ))}
    </span>
  );
}

const SECTIONS: ShortcutSection[] = [
  {
    title: "全体",
    rows: [
      ["?", "このオーバーレイ"],
      ["⌘+K", "コマンドパレット"],
      ["⌘+,", "設定"],
      ["⌘+F", "検索フォーカス"],
      ["Esc", "ダイアログ / 選択を閉じる"],
    ],
  },
  {
    title: "ライブラリ",
    rows: [
      ["⌘+A", "全選択"],
      ["F", "お気に入り 切替"],
      ["M", "移動先を選択"],
      ["Del", "ゴミ箱へ"],
      ["⏎ / ダブルクリック", "ライトボックス"],
      ["J / K / H / L", "vim 移動"],
      ["矢印キー", "選択移動"],
      ["⇧+矢印", "選択範囲を拡張"],
    ],
  },
  {
    title: "ボード — ツール",
    rows: [
      ["V", "選択"],
      ["H", "パン (もしくは Space ドラッグ)"],
      ["T", "テキスト"],
      ["N", "付箋"],
      ["P", "ペン"],
      ["S", "スタンプ"],
      ["R", "矩形"],
      ["O", "楕円"],
      ["A", "矢印"],
      ["F", "フレーム"],
    ],
  },
  {
    title: "ボード — 編集",
    rows: [
      ["⌘+Z", "元に戻す"],
      ["⌘+⇧+Z", "やり直す"],
      ["⌘+D", "複製"],
      ["⌘+C", "画像をクリップボード"],
      ["⌘+G", "グループ化"],
      ["⌘+⇧+G", "グループ解除"],
      ["⌘+L", "ロック / 解除"],
      ["⌘+⇧+H", "非表示 / 表示"],
      ["⌘+]", "前面へ"],
      ["⌘+⇧+]", "最前面"],
      ["⌘+[", "背面へ"],
      ["⌘+⇧+[", "最背面"],
      ["Del", "削除"],
    ],
  },
  {
    title: "ボード — 表示",
    rows: [
      ["⌘+0", "全表示 (フィット)"],
      ["⌘+A", "全選択"],
      ["スクロール", "ズーム (カーソル中心)"],
      ["スペース+ドラッグ", "パン"],
      ["右クリック", "メニュー"],
      ["矢印キー", "1px 移動"],
      ["⇧+矢印", "10px 移動"],
    ],
  },
  {
    title: "ライトボックス",
    rows: [
      ["← →", "前 / 次"],
      ["Esc", "閉じる"],
      ["F", "お気に入り 切替"],
      ["Del", "ゴミ箱へ"],
      ["Space", "ズーム切替"],
    ],
  },
];
