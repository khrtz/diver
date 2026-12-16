import { useEffect, useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  X,
  Search,
  Settings as SettingsIcon,
  Image as ImageIcon,
  Library as LibraryIcon,
  Download as DownloadIcon,
  Camera,
  Video as VideoIcon,
  Sparkles,
  Cloud,
  FolderOpen,
  Plus,
  Pencil,
  Trash2,
  Check,
  ScanSearch,
  Wand2,
  Copy as CopyIcon,
  Bell,
  Code2,
} from "lucide-react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { openUrl as openExternal } from "@tauri-apps/plugin-opener";
import { useUpdate } from "../../update";
import { useTranslation } from "react-i18next";
import { useStore } from "../../store";
import { api } from "../../api";
import { runImport, newSessionId, useActivity } from "../../activity";
import type { AiTaggerStatus, ClipStatus } from "../../types";
import {
  SUPPORTED_LOCALES,
  LOCALE_LABELS,
  setLocale,
  type Locale,
} from "../../i18n";

/* ── Local-storage backed scalar settings. Read once, persisted on change. */
const STORAGE_KEYS = {
  screenshotFormat: "imagebox.screenshot.format",
  screenshotAutoTag: "imagebox.screenshot.autoTag",
  screenshotNotify: "imagebox.screenshot.notify",
  videoAutoplay: "imagebox.video.autoplay",
  videoLoopDefault: "imagebox.video.loop",
  videoMutedDefault: "imagebox.video.muted",
  videoVolumeDefault: "imagebox.video.volume",
  gridTargetPx: "imagebox.grid.targetPx",
  notifyOnSave: "imagebox.notify.onSave",
  notifyOnDuplicate: "imagebox.notify.onDuplicate",
} as const;

function ls<T>(key: string, fallback: T): T {
  const v = localStorage.getItem(key);
  if (v == null) return fallback;
  try {
    return JSON.parse(v) as T;
  } catch {
    return v as unknown as T;
  }
}
function setLs<T>(key: string, v: T) {
  try {
    localStorage.setItem(key, typeof v === "string" ? v : JSON.stringify(v));
  } catch {}
}

type CategoryId =
  | "general"
  | "display"
  | "libraries"
  | "import"
  | "screenshot"
  | "video"
  | "notifications"
  | "ai"
  | "duplicates"
  | "cloud"
  | "advanced";

interface CategoryDef {
  id: CategoryId;
  label: string;
  icon: React.ReactNode;
  group: "main" | "ai" | "system";
  /** Lower-case search index built from labels + setting keywords. */
  keywords: string;
}

const ICON = 14;

function makeCategories(t: (k: string, opts?: any) => string): CategoryDef[] {
  return [
    {
      id: "general",
      label: t("settings.cat.general", { defaultValue: "一般" }),
      icon: <SettingsIcon size={ICON} />,
      group: "main",
      keywords: "general language theme appearance 言語 テーマ ダーク ライト",
    },
    {
      id: "display",
      label: t("settings.cat.display", { defaultValue: "表示" }),
      icon: <ImageIcon size={ICON} />,
      group: "main",
      keywords: "display grid masonry density 表示 グリッド 密度",
    },
    {
      id: "libraries",
      label: t("settings.cat.libraries", { defaultValue: "ライブラリ" }),
      icon: <LibraryIcon size={ICON} />,
      group: "main",
      keywords: "library libraries path active ライブラリ パス アクティブ",
    },
    {
      id: "import",
      label: t("settings.cat.import", { defaultValue: "インポート" }),
      icon: <DownloadIcon size={ICON} />,
      group: "main",
      keywords: "import clipboard pixiv x twitter URL 取り込み クリップボード",
    },
    {
      id: "screenshot",
      label: t("settings.cat.screenshot", { defaultValue: "スクリーンショット" }),
      icon: <Camera size={ICON} />,
      group: "main",
      keywords: "screenshot capture png jpg webp スクショ 形式",
    },
    {
      id: "video",
      label: t("settings.cat.video", { defaultValue: "動画" }),
      icon: <VideoIcon size={ICON} />,
      group: "main",
      keywords: "video autoplay loop volume 動画 自動再生 ループ 音量",
    },
    {
      id: "notifications",
      label: t("settings.cat.notifications", { defaultValue: "通知" }),
      icon: <Bell size={ICON} />,
      group: "main",
      keywords: "notifications toast 通知 トースト",
    },
    {
      id: "ai",
      label: t("settings.cat.ai", { defaultValue: "AI" }),
      icon: <Sparkles size={ICON} />,
      group: "ai",
      keywords: "ai tagger clip wd14 タグ 検索 セマンティック",
    },
    {
      id: "duplicates",
      label: t("settings.cat.duplicates", { defaultValue: "重複検出" }),
      icon: <CopyIcon size={ICON} />,
      group: "ai",
      keywords: "duplicates phash 重複",
    },
    {
      id: "cloud",
      label: t("settings.cat.cloud", { defaultValue: "クラウド同期" }),
      icon: <Cloud size={ICON} />,
      group: "system",
      keywords: "cloud drive google sync クラウド ドライブ 同期",
    },
    {
      id: "advanced",
      label: t("settings.cat.advanced", { defaultValue: "高度な設定" }),
      icon: <Code2 size={ICON} />,
      group: "system",
      keywords: "advanced data version 高度 データ バージョン",
    },
  ];
}

/* ── Dialog ────────────────────────────────────────────────────────────── */

export default function SettingsDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [active, setActive] = useState<CategoryId>("general");
  const [search, setSearch] = useState("");

  const categories = useMemo(() => makeCategories(t), [t]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return categories;
    return categories.filter(
      (c) =>
        c.label.toLowerCase().includes(q) ||
        c.keywords.toLowerCase().includes(q),
    );
  }, [categories, search]);

  // Auto-select the first matching category when search filters the list.
  useEffect(() => {
    if (filtered.length > 0 && !filtered.some((c) => c.id === active)) {
      setActive(filtered[0].id);
    }
  }, [filtered, active]);

  // Up/Down arrows in the search input cycle through visible categories so
  // the user can search-and-pick without leaving the keyboard.
  const onSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (filtered.length === 0) return;
    const idx = filtered.findIndex((c) => c.id === active);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      const next = filtered[(idx + 1) % filtered.length];
      setActive(next.id);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      const next = filtered[(idx - 1 + filtered.length) % filtered.length];
      setActive(next.id);
    } else if (e.key === "Escape" && search) {
      e.preventDefault();
      e.stopPropagation();
      setSearch("");
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-md"
        >
          <motion.div
            initial={{ scale: 0.97, y: 8, opacity: 0 }}
            animate={{ scale: 1, y: 0, opacity: 1 }}
            exit={{ scale: 0.97, y: 8, opacity: 0 }}
            transition={{ type: "spring", stiffness: 320, damping: 28 }}
            onClick={(e) => e.stopPropagation()}
            className="flex h-[78vh] w-[1040px] max-w-[96vw] flex-col overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--panel-solid)] shadow-2xl"
          >
            <div className="flex flex-1 min-h-0">
              {/* Left nav */}
              <aside className="flex w-[220px] shrink-0 flex-col border-r border-[var(--border)] bg-[var(--bg-1)]/60">
                <div className="flex items-center justify-between gap-2 px-4 pb-2 pt-4">
                  <div className="text-[13px] font-semibold tracking-wide">
                    {t("settings.preferences", { defaultValue: "環境設定" })}
                  </div>
                </div>

                {/* Search */}
                <div className="relative px-3">
                  <span className="pointer-events-none absolute left-5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]">
                    <Search size={12} />
                  </span>
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    onKeyDown={onSearchKey}
                    placeholder={t("settings.searchPlaceholder", {
                      defaultValue: "検索…",
                    })}
                    className="h-7 w-full rounded-md border border-[var(--border)] bg-[var(--panel-2)] pl-7 pr-2 text-[11.5px] text-[var(--text)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)]/60 focus:outline-none"
                  />
                </div>

                <nav className="mt-3 flex-1 overflow-y-auto pb-3">
                  <CategoryGroup
                    title={t("settings.group.main", { defaultValue: "" })}
                    items={filtered.filter((c) => c.group === "main")}
                    active={active}
                    onPick={setActive}
                  />
                  <CategoryGroup
                    title={t("settings.group.ai", { defaultValue: "AI" })}
                    items={filtered.filter((c) => c.group === "ai")}
                    active={active}
                    onPick={setActive}
                  />
                  <CategoryGroup
                    title={t("settings.group.system", { defaultValue: "システム" })}
                    items={filtered.filter((c) => c.group === "system")}
                    active={active}
                    onPick={setActive}
                  />
                </nav>
              </aside>

              {/* Right pane */}
              <section className="flex min-w-0 flex-1 flex-col">
                {/* Header */}
                <div className="flex items-center justify-between border-b border-[var(--border)] px-6 py-3.5">
                  <div className="flex items-center gap-2 text-[13.5px] font-semibold">
                    {categories.find((c) => c.id === active)?.icon}
                    {categories.find((c) => c.id === active)?.label}
                  </div>
                  <button
                    onClick={onClose}
                    className="rounded p-1 text-[var(--text-dim)] hover:bg-white/5 hover:text-white"
                    aria-label="close"
                  >
                    <X size={15} />
                  </button>
                </div>

                {/* Content */}
                <div className="flex-1 overflow-y-auto px-6 py-5">
                  <CategoryContent
                    id={active}
                    onClose={onClose}
                  />
                </div>

                {/* Footer */}
                <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--border)] bg-[var(--bg-1)]/40 px-5 py-3">
                  <button
                    onClick={onClose}
                    className="rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-3.5 py-1.5 text-[12.5px] hover:bg-white/5"
                  >
                    {t("common.close")}
                  </button>
                </div>
              </section>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* ── Left nav helpers ──────────────────────────────────────────────────── */

function CategoryGroup({
  title,
  items,
  active,
  onPick,
}: {
  title: string;
  items: CategoryDef[];
  active: CategoryId;
  onPick: (id: CategoryId) => void;
}) {
  if (items.length === 0) return null;
  return (
    <div className="mt-2">
      {title && (
        <div className="mt-2 px-4 pb-1 text-[9.5px] font-semibold uppercase tracking-[0.16em] text-[var(--text-muted)]">
          {title}
        </div>
      )}
      {items.map((c) => (
        <button
          key={c.id}
          onClick={() => onPick(c.id)}
          className={
            "group relative flex w-full items-center gap-2 px-4 py-1.5 text-[12.5px] transition " +
            (active === c.id
              ? "bg-[var(--accent)]/12 text-white"
              : "text-[var(--text-dim)] hover:bg-white/[0.03] hover:text-white")
          }
        >
          {active === c.id && (
            <span
              className="absolute left-0 top-1/2 h-5 w-[2px] -translate-y-1/2 rounded-r-full bg-[var(--accent)]"
              aria-hidden
            />
          )}
          <span className="flex h-4 w-4 shrink-0 items-center justify-center text-[var(--text-dim)]">
            {c.icon}
          </span>
          <span className="truncate">{c.label}</span>
        </button>
      ))}
    </div>
  );
}

/* ── Category dispatch ─────────────────────────────────────────────────── */

function CategoryContent({
  id,
  onClose,
}: {
  id: CategoryId;
  onClose: () => void;
}) {
  switch (id) {
    case "general":
      return <GeneralPane />;
    case "display":
      return <DisplayPane />;
    case "libraries":
      return <LibrariesPane onClose={onClose} />;
    case "import":
      return <ImportPane />;
    case "screenshot":
      return <ScreenshotPane />;
    case "video":
      return <VideoPane />;
    case "notifications":
      return <NotificationsPane />;
    case "ai":
      return <AiPane onClose={onClose} />;
    case "duplicates":
      return <DuplicatesPane onClose={onClose} />;
    case "cloud":
      return <CloudPane />;
    case "advanced":
      return <AdvancedPane />;
  }
}

/* ── Common building blocks ────────────────────────────────────────────── */

function Card({
  title,
  description,
  children,
}: {
  title?: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="mb-3 overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--panel-2)]">
      {(title || description) && (
        <div className="border-b border-[var(--border)] px-4 py-2.5">
          {title && (
            <div className="text-[12px] font-semibold tracking-wide">{title}</div>
          )}
          {description && (
            <div className="mt-0.5 text-[11px] leading-relaxed text-[var(--text-dim)]">
              {description}
            </div>
          )}
        </div>
      )}
      <div className="px-4 py-3">{children}</div>
    </div>
  );
}

function Row({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-1.5">
      <div className="min-w-0">
        <div className="text-[12px]">{label}</div>
        {hint && (
          <div className="mt-0.5 text-[10.5px] text-[var(--text-dim)]">
            {hint}
          </div>
        )}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function Toggle({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`relative h-5 w-9 shrink-0 rounded-full transition-colors duration-200 outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/60 ${
        checked
          ? "bg-[var(--accent)] shadow-[inset_0_0_0_1px_rgba(0,0,0,0.15)]"
          : "bg-white/15 hover:bg-white/20 shadow-[inset_0_1px_2px_rgba(0,0,0,0.25)]"
      }`}
    >
      <span
        className={`absolute top-0.5 size-4 rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,0.35)] transition-[left,transform] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] ${
          checked ? "left-[18px]" : "left-0.5"
        }`}
      />
    </button>
  );
}

function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div
      role="radiogroup"
      className="inline-flex shrink-0 rounded-md border border-[var(--border)] bg-[var(--bg-1)] p-0.5"
    >
      {options.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={
            "rounded px-3 py-1 text-[11.5px] font-medium transition " +
            (value === o.value
              ? "bg-[var(--panel-solid)] text-[var(--text)] shadow-sm"
              : "text-[var(--text-dim)] hover:text-[var(--text)]")
          }
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Slider({
  value,
  min,
  max,
  step,
  onChange,
  format,
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  format?: (n: number) => string;
}) {
  return (
    <div className="flex items-center gap-2">
      <input
        type="range"
        min={min}
        max={max}
        step={step ?? 1}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="h-1 w-32 accent-[var(--accent)]"
      />
      <span className="w-12 text-right font-mono text-[11px] tabular-nums text-[var(--text-dim)]">
        {format ? format(value) : value}
      </span>
    </div>
  );
}

/* ── Panes ─────────────────────────────────────────────────────────────── */

function GeneralPane() {
  const { t, i18n } = useTranslation();
  const theme = useStore((s) => s.theme);
  const setTheme = useStore((s) => s.setTheme);
  const surface = useStore((s) => s.surface);
  const setSurface = useStore((s) => s.setSurface);
  const accent = useStore((s) => s.accent);
  const setAccent = useStore((s) => s.setAccent);

  return (
    <>
      <Card title={t("settings.appearance", { defaultValue: "外観" })}>
        <Row
          label={t("settings.theme", { defaultValue: "テーマ" })}
          hint={t("settings.themeHint", {
            defaultValue: "ダークまたはライト",
          })}
        >
          <Segmented
            value={theme}
            options={[
              { value: "dark", label: t("settings.themeDark") },
              { value: "light", label: t("settings.themeLight") },
            ]}
            onChange={setTheme}
          />
        </Row>
        <Row
          label={t("settings.surface", { defaultValue: "サーフェス" })}
          hint={t("settings.surfaceHint", {
            defaultValue: "Glass = 既定の半透明、OLED = 真っ黒、Sepia = 暖色",
          })}
        >
          <Segmented
            value={surface}
            options={[
              { value: "glass", label: "Glass" },
              { value: "oled", label: "OLED" },
              { value: "sepia", label: "Sepia" },
            ]}
            onChange={setSurface}
          />
        </Row>
        <Row
          label={t("settings.accent", { defaultValue: "アクセントカラー" })}
          hint={t("settings.accentHint", {
            defaultValue: "選択リング・ボタン・アクティブ表示に使われる色",
          })}
        >
          <AccentPicker value={accent} onChange={setAccent} />
        </Row>
      </Card>

      <Card title={t("settings.language", { defaultValue: "言語" })}>
        <Row
          label={t("settings.language")}
          hint={t("settings.languageDescription")}
        >
          <Segmented
            value={(i18n.language?.split("-")[0] ?? "ja") as Locale}
            options={SUPPORTED_LOCALES.map((loc) => ({
              value: loc as Locale,
              label: LOCALE_LABELS[loc as Locale],
            }))}
            onChange={(v) => void setLocale(v)}
          />
        </Row>
      </Card>
      <UpdateCard />
    </>
  );
}

const ACCENT_PRESETS = [
  { name: "Emerald", hex: "#10b981" },
  { name: "Cyan", hex: "#06b6d4" },
  { name: "Blue", hex: "#3b82f6" },
  { name: "Indigo", hex: "#6366f1" },
  { name: "Violet", hex: "#8b5cf6" },
  { name: "Pink", hex: "#ec4899" },
  { name: "Orange", hex: "#f97316" },
  { name: "Amber", hex: "#f59e0b" },
];

function AccentPicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (hex: string) => void;
}) {
  const isPreset = ACCENT_PRESETS.some(
    (p) => p.hex.toLowerCase() === value.toLowerCase(),
  );
  return (
    <div className="flex items-center gap-2">
      <div className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--bg-1)] p-0.5">
        {ACCENT_PRESETS.map((p) => {
          const active = p.hex.toLowerCase() === value.toLowerCase();
          return (
            <button
              key={p.hex}
              onClick={() => onChange(p.hex)}
              title={p.name}
              aria-label={p.name}
              className={
                "size-5 rounded transition " +
                (active
                  ? "ring-2 ring-white/70 ring-offset-1 ring-offset-[var(--bg-1)]"
                  : "hover:scale-110")
              }
              style={{ backgroundColor: p.hex }}
            />
          );
        })}
      </div>
      <input
        type="color"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        title={isPreset ? "Custom hex" : `Custom: ${value}`}
        className="h-6 w-7 cursor-pointer rounded border border-[var(--border)] bg-transparent"
      />
    </div>
  );
}

function UpdateCard() {
  const { t } = useTranslation();
  const info = useUpdate((s) => s.info);
  const check = useUpdate((s) => s.check);
  const [checking, setChecking] = useState(false);
  const onCheck = async () => {
    setChecking(true);
    await check();
    setChecking(false);
  };
  return (
    <Card title={t("update.title")}>
      <Row
        label={info ? t("update.current", { version: info.current }) : t("update.title")}
        hint={
          checking
            ? t("update.checking")
            : info
              ? info.available
                ? t("update.newer", { version: info.latest })
                : t("update.latest")
              : undefined
        }
      >
        <SecondaryBtn onClick={() => void onCheck()}>{t("update.check")}</SecondaryBtn>
      </Row>
    </Card>
  );
}

function DisplayPane() {
  const { t } = useTranslation();
  const groupBySource = useStore((s) => s.groupBySource);
  const setGroupBySource = useStore((s) => s.setGroupBySource);
  const density = useStore((s) => s.density);
  const setDensity = useStore((s) => s.setDensity);
  const [targetPx, setTargetPx] = useState<number>(() =>
    ls<number>(STORAGE_KEYS.gridTargetPx, 240),
  );

  return (
    <>
      <Card title={t("settings.display.density", { defaultValue: "情報密度" })}>
        <Row
          label={t("settings.display.densityLabel", { defaultValue: "UI 密度" })}
          hint={t("settings.display.densityHint", {
            defaultValue: "全体のフォント・行間・余白を一括スケール",
          })}
        >
          <Segmented
            value={density}
            options={[
              { value: "compact", label: t("settings.display.densityCompact", { defaultValue: "コンパクト" }) },
              { value: "comfortable", label: t("settings.display.densityComfortable", { defaultValue: "標準" }) },
              { value: "spacious", label: t("settings.display.densitySpacious", { defaultValue: "ゆとり" }) },
            ]}
            onChange={setDensity}
          />
        </Row>
      </Card>

      <Card title={t("settings.display.grid", { defaultValue: "グリッド" })}>
        <Row
          label={t("settings.display.targetPx", { defaultValue: "サムネイル目標サイズ" })}
          hint={t("settings.display.targetPxHint", {
            defaultValue: "メイソンリー / グリッドの 1 セルの目標横幅 (px)。小さいほど多列。",
          })}
        >
          <Slider
            value={targetPx}
            min={140}
            max={360}
            step={10}
            onChange={(v) => {
              setTargetPx(v);
              setLs(STORAGE_KEYS.gridTargetPx, v);
            }}
            format={(n) => `${n}px`}
          />
        </Row>
        <Row
          label={t("settings.display.group", { defaultValue: "ソースで自動グループ化" })}
          hint={t("settings.display.groupHint", {
            defaultValue: "同じ投稿元の画像を 1 枚にまとめる",
          })}
        >
          <Toggle checked={groupBySource} onChange={setGroupBySource} />
        </Row>
      </Card>
    </>
  );
}

function LibrariesPane({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const libraries = useStore((s) => s.libraries);
  const activeLibraryId = useStore((s) => s.activeLibraryId);
  const refreshLibraries = useStore((s) => s.refreshLibraries);
  const refreshSidebar = useStore((s) => s.refreshSidebar);
  const refreshItems = useStore((s) => s.refreshItems);
  const setActiveLibrary = useStore((s) => s.setActiveLibrary);
  const addLibrary = useStore((s) => s.addLibrary);

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingName, setEditingName] = useState("");

  const onAddLibrary = async () => {
    const dir = await openDialog({ directory: true, multiple: false });
    if (!dir || typeof dir !== "string") return;
    const name = dir.split(/[\\/]/).filter(Boolean).pop() || "Library";
    await addLibrary(name, dir);
  };
  const onRename = async (id: number) => {
    if (!editingName.trim()) return;
    await api.renameLibrary(id, editingName.trim());
    setEditingId(null);
    await refreshLibraries();
    await refreshSidebar();
  };
  const onDelete = async (id: number) => {
    const { askConfirm } = await import("../common/Dialog");
    if (
      !(await askConfirm({
        title: t("settings.confirmDeleteLibrary"),
        danger: true,
        confirmLabel: t("common.delete", { defaultValue: "削除" }),
      }))
    )
      return;
    await api.deleteLibrary(id);
    await refreshLibraries();
    await refreshSidebar();
    await refreshItems();
  };
  const onActivate = async (id: number) => setActiveLibrary(id);
  const onOpen = async (id: number) => api.openLibraryDir(id);
  const onScan = async (id: number) => {
    const { askConfirm } = await import("../common/Dialog");
    if (
      !(await askConfirm({
        title: t("settings.confirmScanLibrary"),
        confirmLabel: "スキャン",
      }))
    )
      return;
    void runImport(t("settings.scanLabel"), async (sid) => {
      await api.scanLibrary(sid, id);
    })
      .then(() => Promise.all([refreshSidebar(), refreshItems(), refreshLibraries()]))
      .catch(() => {});
    onClose();
  };

  return (
    <Card description={t("settings.librariesHint1") + " " + t("settings.librariesHintActive") + " " + t("settings.librariesHint2")}>
      <div className="space-y-1.5">
        {libraries.length === 0 && (
          <div className="rounded-md border border-dashed border-[var(--border)] p-3 text-center text-[11.5px] text-[var(--text-dim)]">
            {t("settings.noLibraries")}
          </div>
        )}
        {libraries.map((lib) => {
          const isActive = lib.id === activeLibraryId;
          const isEditing = editingId === lib.id;
          return (
            <div
              key={lib.id}
              className={
                "group flex items-center gap-2 rounded-md border bg-[var(--panel-solid)] p-2.5 " +
                (isActive ? "border-[var(--accent)]/60" : "border-[var(--border)]")
              }
            >
              <div className="grid size-7 shrink-0 place-items-center rounded bg-white/5 text-[var(--text-dim)]">
                <FolderOpen size={13} />
              </div>
              <div className="min-w-0 flex-1">
                {isEditing ? (
                  <input
                    autoFocus
                    value={editingName}
                    onChange={(e) => setEditingName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") onRename(lib.id);
                      if (e.key === "Escape") setEditingId(null);
                    }}
                    onBlur={() => onRename(lib.id)}
                    className="w-full rounded border border-[var(--border)] bg-[var(--bg-1)] px-1.5 py-0.5 text-[12px] outline-none"
                  />
                ) : (
                  <div className="flex items-center gap-1.5 text-[12.5px] font-medium">
                    {lib.name}
                    {isActive && (
                      <span className="rounded bg-[var(--accent)]/20 px-1.5 py-px text-[9px] uppercase tracking-wider text-[var(--accent)]">
                        Active
                      </span>
                    )}
                  </div>
                )}
                <div className="truncate text-[10px] text-[var(--text-dim)]" title={lib.rootPath}>
                  {lib.rootPath}
                </div>
                <div className="mt-0.5 text-[9.5px] text-[var(--text-dim)]/80">
                  {lib.itemCount} {t("common.items")}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition group-hover:opacity-100">
                {!isActive && (
                  <Mini title={t("settings.makeActive")} onClick={() => onActivate(lib.id)}>
                    <Check size={12} />
                  </Mini>
                )}
                <Mini title={t("settings.scanLibrary")} onClick={() => onScan(lib.id)}>
                  <ScanSearch size={12} />
                </Mini>
                <Mini title={t("settings.open")} onClick={() => onOpen(lib.id)}>
                  <FolderOpen size={12} />
                </Mini>
                <Mini
                  title={t("settings.rename")}
                  onClick={() => {
                    setEditingId(lib.id);
                    setEditingName(lib.name);
                  }}
                >
                  <Pencil size={12} />
                </Mini>
                <Mini title={t("settings.delete")} danger onClick={() => onDelete(lib.id)}>
                  <Trash2 size={12} />
                </Mini>
              </div>
            </div>
          );
        })}
        <button
          onClick={onAddLibrary}
          className="inline-flex items-center gap-1.5 rounded-md border border-dashed border-[var(--border)] px-3 py-2 text-[11.5px] text-[var(--text-dim)] hover:border-[var(--accent)]/60 hover:text-white"
        >
          <Plus size={12} /> {t("settings.addLibrary")}
        </button>
      </div>
    </Card>
  );
}

function Mini({
  children,
  onClick,
  title,
  danger,
}: {
  children: React.ReactNode;
  onClick: () => void;
  title: string;
  danger?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      title={title}
      className={
        "grid size-6 place-items-center rounded text-[var(--text-dim)] hover:bg-white/8 " +
        (danger ? "hover:text-[var(--danger)]" : "hover:text-white")
      }
    >
      {children}
    </button>
  );
}

function ImportPane() {
  const { t } = useTranslation();
  const cbEnabled = useStore((s) => s.cbEnabled);
  const setCbEnabled = useStore((s) => s.setCbEnabled);
  const cbAutoSites = useStore((s) => s.cbAutoSites);
  const setCbAutoSite = useStore((s) => s.setCbAutoSite);
  const cbIgnored = useStore((s) => s.cbIgnored);
  const [, force] = useState(0);

  return (
    <>
      <Card
        title={t("settings.clipboard", { defaultValue: "クリップボード" })}
        description={t("settings.clipboardDescription")}
      >
        <Row
          label={t("settings.clipboardAutoDetect")}
          hint={
            cbIgnored.size > 0
              ? t("settings.clipboardIgnoring", { count: cbIgnored.size })
              : undefined
          }
        >
          <Toggle checked={cbEnabled} onChange={setCbEnabled} />
        </Row>
        {cbIgnored.size > 0 && (
          <button
            onClick={() => {
              cbIgnored.clear();
              localStorage.removeItem("imagebox.cb.ignoredUrls");
              force((n) => n + 1);
            }}
            className="text-[10.5px] text-[var(--accent)] hover:underline"
          >
            {t("settings.clipboardReset")}
          </button>
        )}
      </Card>

      {cbEnabled && (
        <Card
          title={t("settings.clipboardAutoTitle")}
          description={t("settings.clipboardAutoDesc")}
        >
          <Row
            label={t("settings.clipboardAutoPixivLabel")}
            hint={t("settings.clipboardAutoPixivHint")}
          >
            <Toggle
              checked={cbAutoSites.has("pixiv")}
              onChange={(v) => setCbAutoSite("pixiv", v)}
            />
          </Row>
          <Row
            label={t("settings.clipboardAutoXLabel")}
            hint={t("settings.clipboardAutoXHint")}
          >
            <Toggle
              checked={cbAutoSites.has("x")}
              onChange={(v) => setCbAutoSite("x", v)}
            />
          </Row>
          <Row
            label={t("settings.clipboardAutoImageLabel")}
            hint={t("settings.clipboardAutoImageHint")}
          >
            <Toggle
              checked={cbAutoSites.has("image")}
              onChange={(v) => setCbAutoSite("image", v)}
            />
          </Row>
        </Card>
      )}
    </>
  );
}

function ScreenshotPane() {
  const { t } = useTranslation();
  type Fmt = "png" | "jpg" | "webp";
  const [fmt, setFmt] = useState<Fmt>(() =>
    ls<Fmt>(STORAGE_KEYS.screenshotFormat, "png"),
  );
  const [autoTag, setAutoTag] = useState(() =>
    ls<boolean>(STORAGE_KEYS.screenshotAutoTag, true),
  );
  const [notify, setNotify] = useState(() =>
    ls<boolean>(STORAGE_KEYS.screenshotNotify, true),
  );

  return (
    <>
      <Card title={t("settings.screenshot.format", { defaultValue: "形式と品質" })}>
        <Row
          label={t("settings.screenshot.fileFormat", { defaultValue: "ファイル形式" })}
          hint={t("settings.screenshot.fileFormatHint", {
            defaultValue: "PNG = ロスレス、JPG = 軽量、WebP = 中間",
          })}
        >
          <Segmented<Fmt>
            value={fmt}
            options={[
              { value: "png", label: "PNG" },
              { value: "jpg", label: "JPG" },
              { value: "webp", label: "WebP" },
            ]}
            onChange={(v) => {
              setFmt(v);
              setLs(STORAGE_KEYS.screenshotFormat, v);
            }}
          />
        </Row>
      </Card>

      <Card title={t("settings.screenshot.options", { defaultValue: "オプション" })}>
        <Row
          label={t("settings.screenshot.autoTag", {
            defaultValue: "自動的に「Screenshot」タグを追加",
          })}
        >
          <Toggle
            checked={autoTag}
            onChange={(v) => {
              setAutoTag(v);
              setLs(STORAGE_KEYS.screenshotAutoTag, v);
            }}
          />
        </Row>
        <Row
          label={t("settings.screenshot.notify", {
            defaultValue: "保存成功時に通知を表示",
          })}
        >
          <Toggle
            checked={notify}
            onChange={(v) => {
              setNotify(v);
              setLs(STORAGE_KEYS.screenshotNotify, v);
            }}
          />
        </Row>
      </Card>
    </>
  );
}

function VideoPane() {
  const { t } = useTranslation();
  const [autoplay, setAutoplay] = useState(() =>
    ls<boolean>(STORAGE_KEYS.videoAutoplay, true),
  );
  const [loop, setLoop] = useState(() =>
    ls<boolean>(STORAGE_KEYS.videoLoopDefault, false),
  );
  const [muted, setMuted] = useState(() =>
    ls<boolean>(STORAGE_KEYS.videoMutedDefault, false),
  );
  const [volume, setVolume] = useState(() =>
    ls<number>(STORAGE_KEYS.videoVolumeDefault, 1),
  );

  return (
    <Card title={t("settings.video.defaults", { defaultValue: "再生の既定値" })}>
      <Row
        label={t("settings.video.autoplay", { defaultValue: "自動再生 (プレビュー時)" })}
      >
        <Toggle
          checked={autoplay}
          onChange={(v) => {
            setAutoplay(v);
            setLs(STORAGE_KEYS.videoAutoplay, v);
          }}
        />
      </Row>
      <Row label={t("settings.video.loop", { defaultValue: "ループ再生" })}>
        <Toggle
          checked={loop}
          onChange={(v) => {
            setLoop(v);
            setLs(STORAGE_KEYS.videoLoopDefault, v);
          }}
        />
      </Row>
      <Row label={t("settings.video.muted", { defaultValue: "ミュート" })}>
        <Toggle
          checked={muted}
          onChange={(v) => {
            setMuted(v);
            setLs(STORAGE_KEYS.videoMutedDefault, v);
          }}
        />
      </Row>
      <Row label={t("settings.video.volume", { defaultValue: "音量" })}>
        <Slider
          value={volume}
          min={0}
          max={1}
          step={0.05}
          onChange={(v) => {
            setVolume(v);
            setLs(STORAGE_KEYS.videoVolumeDefault, v);
          }}
          format={(n) => `${Math.round(n * 100)}%`}
        />
      </Row>
    </Card>
  );
}

function NotificationsPane() {
  const { t } = useTranslation();
  const [onSave, setOnSave] = useState(() =>
    ls<boolean>(STORAGE_KEYS.notifyOnSave, true),
  );
  const [onDup, setOnDup] = useState(() =>
    ls<boolean>(STORAGE_KEYS.notifyOnDuplicate, true),
  );

  return (
    <Card
      title={t("settings.notify.title", { defaultValue: "ネイティブ通知" })}
      description={t("settings.notify.desc", {
        defaultValue: "Windows / macOS のシステム通知で操作結果を表示します。",
      })}
    >
      <Row
        label={t("settings.notify.onSave", { defaultValue: "保存完了時に通知" })}
      >
        <Toggle
          checked={onSave}
          onChange={(v) => {
            setOnSave(v);
            setLs(STORAGE_KEYS.notifyOnSave, v);
          }}
        />
      </Row>
      <Row
        label={t("settings.notify.onDup", { defaultValue: "重複検出時に通知" })}
      >
        <Toggle
          checked={onDup}
          onChange={(v) => {
            setOnDup(v);
            setLs(STORAGE_KEYS.notifyOnDuplicate, v);
          }}
        />
      </Row>
    </Card>
  );
}

function AiPane({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const refreshSidebar = useStore((s) => s.refreshSidebar);
  const refreshItems = useStore((s) => s.refreshItems);
  const [aiStatus, setAiStatus] = useState<AiTaggerStatus | null>(null);
  const [clipStatus, setClipStatus] = useState<ClipStatus | null>(null);
  const [aiSid, setAiSid] = useState<string | null>(null);
  const [clipSid, setClipSid] = useState<string | null>(null);

  useEffect(() => {
    void api.aiStatus().then(setAiStatus);
    void api.clipStatus().then(setClipStatus);
  }, []);

  const onDownloadAi = async () => {
    const sid = newSessionId();
    setAiSid(sid);
    useActivity.getState().start(sid, t("settings.aiDownloadLabel"));
    try {
      await api.aiDownloadModel(sid);
    } catch {}
    setAiStatus(await api.aiStatus());
  };
  const onTagAll = async () => {
    void runImport(t("settings.aiTagLabel"), async (sid) => {
      await api.aiTagItems({ sessionId: sid, limit: 500 });
    })
      .then(() => Promise.all([refreshSidebar(), refreshItems()]))
      .catch(() => {});
    onClose();
  };
  const onDownloadClip = async () => {
    const sid = newSessionId();
    setClipSid(sid);
    useActivity.getState().start(sid, t("settings.clipDownloadLabel"));
    try {
      await api.clipDownloadModels(sid);
    } catch {}
    setClipStatus(await api.clipStatus());
  };
  const onEmbedAll = async () => {
    void runImport(t("settings.clipEmbedLabel"), async (sid) => {
      await api.clipEmbedItems({ sessionId: sid, limit: 5000 });
    }).catch(() => {});
    onClose();
  };
  const onForceReembed = async () => {
    const { askConfirm } = await import("../common/Dialog");
    if (
      !(await askConfirm({
        title: t("settings.clipConfirmReembed"),
        danger: true,
        confirmLabel: "再埋め込み",
      }))
    )
      return;
    await api.clipClearEmbeddings();
    void runImport(t("settings.clipReembedLabel"), async (sid) => {
      await api.clipEmbedItems({ sessionId: sid, limit: 5000, force: true });
    }).catch(() => {});
    onClose();
  };

  return (
    <>
      <Card
        title="WD-Tagger v3 (ViT)"
        description={t("settings.aiDescription")}
      >
        <div className="text-[11.5px]">
          {aiStatus?.installed ? (
            <span className="text-[var(--accent)]">
              ✓ {t("settings.aiInstalled")}
            </span>
          ) : (
            <span className="text-[var(--text-dim)]">
              {t("settings.aiNotDownloaded")}
            </span>
          )}
        </div>
        {aiStatus && (
          <div className="mt-1 text-[10px] text-[var(--text-dim)]">
            {t("settings.aiModelPath")}{" "}
            <code className="rounded bg-black/40 px-1">{aiStatus.modelDir}</code>
          </div>
        )}
        <div className="mt-3 flex flex-wrap gap-1.5">
          {!aiStatus?.installed && (
            <DownloadButton sid={aiSid} onClick={onDownloadAi}>
              <DownloadIcon size={12} /> {t("settings.aiDownloadModel")}
            </DownloadButton>
          )}
          {aiStatus?.installed && (
            <PrimaryBtn onClick={onTagAll}>
              <Wand2 size={12} /> {t("settings.aiTagUntagged")}
            </PrimaryBtn>
          )}
        </div>
      </Card>

      <Card
        title="CLIP — Xenova/clip-vit-base-patch32"
        description={t("settings.clipDescription")}
      >
        <div className="text-[11.5px]">
          {clipStatus?.installed ? (
            <span className="text-[var(--accent)]">
              ✓ {t("settings.aiInstalled")}
            </span>
          ) : (
            <span className="text-[var(--text-dim)]">
              {t("settings.aiNotDownloaded")}
            </span>
          )}
        </div>
        {clipStatus?.installed && (
          <div className="mt-2 rounded border border-[var(--border)] bg-[var(--bg-1)] px-2 py-1.5 text-[10.5px] text-[var(--text-dim)]">
            {t("settings.clipEmbedded")}{" "}
            <span className="font-mono text-white">
              {clipStatus.embeddedCount}
            </span>
            {" / "}
            <span className="font-mono">{clipStatus.imageCount}</span>{" "}
            {t("settings.clipEmbeddedSuffix")}
            {clipStatus.embeddedCount === clipStatus.imageCount &&
              clipStatus.embeddedCount > 0 && (
                <span className="ml-1 text-[var(--accent)]">{t("settings.clipDone")}</span>
              )}
          </div>
        )}
        <div className="mt-3 flex flex-wrap gap-1.5">
          {!clipStatus?.installed && (
            <DownloadButton sid={clipSid} onClick={onDownloadClip}>
              <DownloadIcon size={12} /> {t("settings.clipDownload")}
            </DownloadButton>
          )}
          {clipStatus?.installed && (
            <>
              <PrimaryBtn onClick={onEmbedAll}>
                <Wand2 size={12} /> {t("settings.clipEmbedUntagged")}
              </PrimaryBtn>
              <SecondaryBtn onClick={onForceReembed}>
                {t("settings.clipReembed")}
              </SecondaryBtn>
            </>
          )}
        </div>
      </Card>
    </>
  );
}

/** Download button that shows the running download's progress and error
 *  in place, instead of only in the status bar behind this dialog. */
function DownloadButton({
  sid,
  onClick,
  children,
}: {
  sid: string | null;
  onClick: () => void;
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  const sess = useActivity((s) => (sid ? s.sessions[sid] : undefined));
  if (sess?.status === "running") {
    const pct =
      sess.total && sess.total > 0 ? Math.min(100, Math.floor((sess.current / sess.total) * 100)) : null;
    const file = sess.logs[sess.logs.length - 1];
    return (
      <div className="flex items-center gap-2 text-[11.5px] font-bold">
        <span className="inline-flex items-center gap-1.5 bg-[var(--accent)] px-3 py-1.5 text-white">
          {t("settings.downloading", { pct: pct ?? 0 })}
        </span>
        {file && <span className="truncate text-[10.5px] font-normal text-[var(--text-dim)]">{file.message}</span>}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1">
      <PrimaryBtn onClick={onClick}>{children}</PrimaryBtn>
      {sess?.status === "error" && (
        <span className="text-[10.5px] text-red-400">
          {t("settings.downloadFailed", { error: sess.error ?? "" })}
        </span>
      )}
    </div>
  );
}

function DuplicatesPane({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const onPhashBackfill = async () => {
    void runImport(t("settings.phashLabel"), async (sid) => {
      await api.phashBackfill({ sessionId: sid, limit: 10000 });
    }).catch(() => {});
    onClose();
  };
  return (
    <Card
      title={t("settings.phash", { defaultValue: "重複検出 (pHash)" })}
      description={t("settings.phashDescription")}
    >
      <PrimaryBtn onClick={onPhashBackfill}>
        {t("settings.phashBackfill")}
      </PrimaryBtn>
    </Card>
  );
}

function CloudPane() {
  const { t } = useTranslation();
  return (
    <Card
      title={t("settings.drive", { defaultValue: "Google Drive 同期" })}
    >
      <div className="text-[11.5px] leading-relaxed text-[var(--text-dim)]">
        <p>
          {t("settings.drivePara1Pre")}{" "}
          <span className="text-white">{t("settings.drivePara1Mid")}</span>{" "}
          {t("settings.drivePara1Post")}
        </p>
        <ol className="mt-2 list-decimal space-y-1 pl-4">
          <li>
            {t("settings.driveStep1Pre")}
            <a
              onClick={() => openExternal("https://www.google.com/drive/download/")}
              className="cursor-pointer text-[var(--accent)] underline-offset-2 hover:underline"
            >
              {t("settings.driveStep1Link")}
            </a>
            {t("settings.driveStep1Post")}
          </li>
          <li>
            {t("settings.driveStep2Pre")}{" "}
            <code className="rounded bg-black/40 px-1 font-mono text-[10.5px]">
              G:\My Drive\
            </code>{" "}
            {t("settings.driveStep2Mid")}{" "}
            <code className="rounded bg-black/40 px-1 font-mono text-[10.5px]">
              %USERPROFILE%\My Drive\
            </code>{" "}
            {t("settings.driveStep2Post")}{" "}
            <span className="text-white">imagebox</span>
            {t("settings.driveStep2End")}
          </li>
          <li>{t("settings.driveStep3")}</li>
          <li>
            {t("settings.driveStep4Pre")}{" "}
            <Cloud size={11} className="inline -mt-0.5 text-sky-300/90" />{" "}
            {t("settings.driveStep4Post")}
          </li>
        </ol>
        <p className="mt-2 text-[10px] text-[var(--text-muted)]">
          {t("settings.driveNote")}
        </p>
      </div>
    </Card>
  );
}

function AdvancedPane() {
  const { t } = useTranslation();
  const info = useStore((s) => s.info);
  return (
    <>
      <Card
        title={t("settings.advanced.data", { defaultValue: "データの場所" })}
      >
        <Row
          label={t("settings.advanced.configDir", { defaultValue: "設定ディレクトリ" })}
        >
          <code className="max-w-[360px] truncate rounded bg-black/40 px-2 py-0.5 font-mono text-[10.5px]" title={info?.configDir}>
            {info?.configDir ?? "—"}
          </code>
        </Row>
      </Card>

      <Card
        title={t("settings.advanced.about", { defaultValue: "Diver について" })}
      >
        <Row label="Version">
          <span className="font-mono text-[11px] tabular-nums text-[var(--text-dim)]">
            0.1.0
          </span>
        </Row>
        <Row label="Engine">
          <span className="font-mono text-[11px] text-[var(--text-dim)]">
            Tauri 2 · React 19 · SQLite
          </span>
        </Row>
      </Card>
    </>
  );
}

/* ── Buttons ───────────────────────────────────────────────────────────── */

function PrimaryBtn({
  onClick,
  children,
}: {
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent)] px-3 py-1.5 text-[11.5px] font-medium text-white hover:bg-[var(--accent-hover)]"
    >
      {children}
    </button>
  );
}

function SecondaryBtn({
  onClick,
  children,
}: {
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--panel-solid)] px-3 py-1.5 text-[11.5px] hover:bg-white/5"
    >
      {children}
    </button>
  );
}

