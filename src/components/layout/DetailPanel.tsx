import { useEffect, useState } from "react";
import {
  Star,
  Trash2,
  ExternalLink,
  FolderInput,
  X,
  Bookmark,
  Plus,
  Maximize2,
  Sparkles,
  Wand2,
  RotateCcw,
  ChevronRight,
  Copy,
} from "lucide-react";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { useTranslation } from "react-i18next";
import { useStore } from "../../store";
import { api, fileSrcForItem } from "../../api";
import { formatBytes, formatDate, cn } from "../../lib/utils";
import { openUrl as openExternal } from "@tauri-apps/plugin-opener";
import VideoPlayer from "../common/VideoPlayer";
import ResizeHandle from "../common/ResizeHandle";
import {
  type PaletteSwatch,
  extractPaletteFromUrl,
} from "../../lib/colorExtract";
import { showToast } from "../common/Toast";
import { askConfirm } from "../common/Dialog";

const DETAIL_WIDTH_KEY = "imagebox.detail.width";
const DETAIL_MIN_W = 240;
const DETAIL_MAX_W = 720;
const DETAIL_DEFAULT_W = 320;
function loadDetailWidth(): number {
  const v = parseInt(localStorage.getItem(DETAIL_WIDTH_KEY) ?? "", 10);
  return Number.isFinite(v) && v >= DETAIL_MIN_W && v <= DETAIL_MAX_W
    ? v
    : DETAIL_DEFAULT_W;
}

export default function DetailPanel() {
  const { t } = useTranslation();
  const item = useStore((s) => s.selected);
  const view = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);
  const folders = useStore((s) => s.folders);
  const collections = useStore((s) => s.collections);
  const refreshSidebar = useStore((s) => s.refreshSidebar);
  const refreshItems = useStore((s) => s.refreshItems);
  const select = useStore((s) => s.select);
  const openLightbox = useStore((s) => s.openLightbox);

  const [src, setSrc] = useState<string | null>(null);
  const [tagInput, setTagInput] = useState("");
  const [notesDraft, setNotesDraft] = useState("");
  const [width, setWidth] = useState<number>(loadDetailWidth);
  // Rename state must live above the early returns below — Rules of Hooks
  // requires the same hook count on every render of this component.
  const [renaming, setRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState("");
  // Drag handle is on the LEFT edge — moving cursor leftward grows the panel.
  const onResize = (dx: number) =>
    setWidth((w) =>
      Math.max(DETAIL_MIN_W, Math.min(DETAIL_MAX_W, w - dx)),
    );
  const persistWidth = () => localStorage.setItem(DETAIL_WIDTH_KEY, String(width));

  // Best-effort display name: source title beats filename for crawled assets,
  // filename for everything else. Computed even when item is null so the
  // dependent rename effect below can run unconditionally.
  const displayName = item
    ? item.sourceTitle?.trim() || item.filePath.split(/[\\/]/).pop() || ""
    : "";

  useEffect(() => {
    if (!item) return;
    setNotesDraft(item.notes ?? "");
    fileSrcForItem(item.id, "file").then(setSrc);
  }, [item?.id, item?.filePath]);

  // Selecting a new item resets rename state and seeds the draft. Runs
  // unconditionally so hook order is stable; guards on item inside.
  useEffect(() => {
    if (!item) return;
    setRenaming(false);
    setRenameDraft(displayName);
  }, [item?.id, displayName]);

  // F2 anywhere puts the header into rename mode for the current item.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.key === "F2") {
        e.preventDefault();
        setRenaming(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Board view: hide entirely until something is selected (canvas owns
  // most of the screen real estate; detail is on-demand).
  if (view.kind === "board" && !item) {
    return null;
  }

  if (!item) {
    return (
      <aside
        style={{ width }}
        className="glass lit relative flex h-full shrink-0 items-center justify-center border-l border-[var(--border)] text-sm text-[var(--text-dim)]"
      >
        <ResizeHandle edge="left" onResize={onResize} onEnd={persistWidth} />
        <div className="px-6 text-center text-xs">
          {t("detail.emptySelect")}
        </div>
      </aside>
    );
  }

  const reload = async () => {
    await Promise.all([refreshSidebar(), refreshItems()]);
    await select(item.id);
  };

  const onToggleFav = async () => {
    await api.setItemFavorite(item.id, !item.isFavorite);
    await reload();
  };

  const onAddTag = async () => {
    const name = tagInput.trim();
    if (!name) return;
    await api.addTagToItem(item.id, name);
    setTagInput("");
    await reload();
  };

  const onRemoveTag = async (name: string) => {
    await api.removeTagFromItem(item.id, name);
    await reload();
  };

  const onMoveFolder = async (folderId: number | null) => {
    await api.setItemFolder(item.id, folderId);
    await reload();
  };

  const onToggleCollection = async (collectionId: number) => {
    if (item.collections.includes(collectionId)) {
      await api.removeItemFromCollection(item.id, collectionId);
    } else {
      await api.addItemToCollection(item.id, collectionId);
    }
    await reload();
  };

  const onSaveNotes = async () => {
    await api.setItemNotes(item.id, notesDraft || null);
    await reload();
  };

  const isTrashed = !!item.deletedAt;

  const onDelete = async () => {
    if (
      !(await askConfirm({
        title: t("detail.confirmDelete"),
        danger: true,
        confirmLabel: t("common.delete", { defaultValue: "削除" }),
      }))
    )
      return;
    await api.deleteItem(item.id);
    await select(null);
    await refreshItems();
  };

  const onRestore = async () => {
    await api.restoreItem(item.id);
    await select(null);
    await Promise.all([refreshItems(), refreshSidebar()]);
  };

  const onPermanentlyDelete = async () => {
    if (
      !(await askConfirm({
        title: t("detail.confirmPermanentDelete", {
          defaultValue: "完全に削除しますか？",
        }),
        message: "ファイルがディスクから消え、復元できません。",
        danger: true,
        confirmLabel: "完全削除",
      }))
    )
      return;
    await api.permanentlyDeleteItem(item.id);
    await select(null);
    await Promise.all([refreshItems(), refreshSidebar()]);
  };

  const commitRename = async () => {
    const next = renameDraft.trim();
    setRenaming(false);
    if (next === displayName) return;
    await api.setItemTitle(item.id, next.length > 0 ? next : null);
    await reload();
  };

  return (
    <aside
      style={{ width }}
      className="glass lit relative flex h-full shrink-0 flex-col border-l border-[var(--border)]"
    >
      <ResizeHandle edge="left" onResize={onResize} onEnd={persistWidth} />
      {/* Header — title + meta strip. No bottom border (the hairline above
       * the first Section provides the visual break). */}
      <div className="flex items-start gap-2 px-4 pt-4 pb-3">
        <div className="min-w-0 flex-1">
          {renaming ? (
            <input
              autoFocus
              value={renameDraft}
              onChange={(e) => setRenameDraft(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Enter") void commitRename();
                else if (e.key === "Escape") {
                  setRenameDraft(displayName);
                  setRenaming(false);
                }
              }}
              onBlur={commitRename}
              onFocus={(e) => e.target.select()}
              className="t-key w-full rounded-md border border-[var(--select-ring)] bg-[var(--bg)] px-1.5 py-1 font-semibold outline-none"
            />
          ) : (
            <button
              onDoubleClick={() => setRenaming(true)}
              className="t-key block w-full truncate text-left font-semibold"
              title={`${displayName}\n(F2 で名前を変更)`}
            >
              {displayName}
            </button>
          )}
          <div className="t-micro mt-1 flex items-center gap-2.5 text-[var(--text-muted)]">
            {item.width && item.height && (
              <span className="num">
                {item.width}×{item.height}
              </span>
            )}
            {item.width && item.height && <span className="opacity-30">·</span>}
            <span className="num">{formatBytes(item.sizeBytes)}</span>
            <span className="opacity-30">·</span>
            <span className="uppercase tracking-wider">
              {item.mime?.split("/")[1] ?? item.kind}
            </span>
          </div>
        </div>
        <button
          onClick={() => select(null)}
          className="rounded-md p-1 text-[var(--text-muted)] hover:bg-white/5 hover:text-white"
          title={t("common.close")}
        >
          <X size={14} />
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col">
        {/* Hero image — taller, framed, with subtle vignette. The actions
         * float as an overlay on hover so the image owns the space. */}
        <div className="px-3 pt-3">
          <div
            className="group relative overflow-hidden rounded-xl bg-black shadow-[0_8px_32px_-12px_rgba(0,0,0,0.7)] ring-1 ring-white/[0.06]"
            onClick={() => item.kind !== "video" && openLightbox()}
            style={{ aspectRatio: item.width && item.height ? `${item.width}/${item.height}` : undefined, maxHeight: 360 }}
          >
            {src &&
              (item.kind === "video" ? (
                <VideoPlayer src={src} itemKey={item.id} className="block size-full" autoPlay={false} />
              ) : (
                <img
                  src={src}
                  alt=""
                  className="block size-full cursor-zoom-in object-contain"
                />
              ))}
            {/* Bottom gradient lifts overlay buttons against bright images. */}
            <div
              aria-hidden
              className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/65 to-transparent opacity-0 transition-opacity group-hover:opacity-100"
            />
            {item.kind !== "video" && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  openLightbox();
                }}
                className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-md bg-black/60 px-2 py-1 text-[11px] text-white/80 opacity-0 backdrop-blur transition group-hover:opacity-100 hover:bg-black/80 hover:text-white"
                title={t("detail.expandTip")}
              >
                <Maximize2 size={11} />
                {t("detail.expandLabel")}
              </button>
            )}
          </div>
        </div>

        {/* Action row */}
        <div className="flex items-center gap-1.5 px-3 pt-3">
          <DetailActionPrimary
            active={item.isFavorite}
            label={t("detail.favoriteLabel")}
            tip={
              item.isFavorite
                ? t("detail.favoriteOn")
                : t("detail.favoriteOff")
            }
            icon={
              <Star
                size={12}
                className={item.isFavorite ? "fill-current" : ""}
              />
            }
            onClick={onToggleFav}
          />
          {item.sourceUrl && (
            <DetailActionGhost
              tip={item.sourceUrl}
              icon={<ExternalLink size={12} />}
              onClick={() => openExternal(item.sourceUrl!)}
            />
          )}
          <DetailActionGhost
            tip={t("detail.revealTip")}
            icon={<FolderInput size={12} />}
            onClick={() => api.revealItem(item.id)}
          />
          <div className="ml-auto flex items-center gap-1.5">
            {isTrashed ? (
              <>
                <button
                  onClick={onRestore}
                  title={t("detail.restoreTip", {
                    defaultValue: "ライブラリに戻す",
                  })}
                  className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-2 text-[11px] font-medium text-[var(--accent)] transition hover:border-[var(--accent)]/60 hover:bg-[var(--accent)]/20"
                >
                  <RotateCcw size={11} />
                  {t("detail.restoreLabel", { defaultValue: "復元" })}
                </button>
                <button
                  onClick={onPermanentlyDelete}
                  title={t("detail.permanentDeleteTip", {
                    defaultValue: "完全削除 (元に戻せません)",
                  })}
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--danger)]/40 bg-[var(--danger)]/10 text-[var(--danger)] transition hover:bg-[var(--danger)]/20"
                >
                  <Trash2 size={11} />
                </button>
              </>
            ) : (
              <button
                onClick={onDelete}
                title={t("detail.deleteTip")}
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--danger)]/40 bg-[var(--danger)]/10 text-[var(--danger)] transition hover:bg-[var(--danger)]/20"
              >
                <Trash2 size={11} />
              </button>
            )}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
        <div className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-[12px]">
          {item.sourceAuthor && (
            <>
              <Label>{t("detail.metaAuthor")}</Label>
              <Value>
                <button
                  onClick={() =>
                    setView({ kind: "author", name: item.sourceAuthor! })
                  }
                  title={`${item.sourceAuthor} の作品一覧`}
                  className="-mx-1 -my-0.5 rounded px-1 py-0.5 text-left text-[var(--accent-2,var(--accent))] underline decoration-[var(--accent)]/40 underline-offset-2 transition hover:bg-[var(--accent)]/10 hover:decoration-[var(--accent)]"
                >
                  {item.sourceAuthor}
                </button>
              </Value>
            </>
          )}
          {item.sourceSite && (
            <>
              <Label>{t("detail.metaSource")}</Label>
              <Value>
                <button
                  onClick={() =>
                    setView({ kind: "source", site: item.sourceSite! })
                  }
                  title={`${item.sourceSite} 由来の画像一覧`}
                  className="-mx-1 -my-0.5 rounded px-1 py-0.5 text-left uppercase text-[var(--accent-2,var(--accent))] underline decoration-[var(--accent)]/40 underline-offset-2 transition hover:bg-[var(--accent)]/10 hover:decoration-[var(--accent)]"
                >
                  {item.sourceSite}
                </button>
              </Value>
            </>
          )}
          <Label>{t("detail.metaAdded")}</Label>
          <Value>{formatDate(item.addedAt)}</Value>
        </div>

        <PaletteRow itemId={item.id} kind={item.kind} />

        {/* folder */}
        <Section title={t("detail.folder")}>
          <select
            value={item.folderId ?? ""}
            onChange={(e) =>
              onMoveFolder(e.target.value === "" ? null : Number(e.target.value))
            }
            className="h-8 w-full rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-2 text-xs outline-none focus:border-[var(--accent)]/60"
          >
            <option value="">{t("detail.uncategorized")}</option>
            {folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </Section>

        {/* collections */}
        <Section title={t("detail.collections")}>
          <div className="flex flex-wrap gap-1.5">
            {collections.length === 0 && (
              <span className="text-xs text-[var(--text-dim)]">{t("detail.noCollections")}</span>
            )}
            {collections.map((c) => {
              const on = item.collections.includes(c.id);
              return (
                <button
                  key={c.id}
                  onClick={() => onToggleCollection(c.id)}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] transition",
                    on
                      ? "border-[var(--accent)]/60 bg-[var(--accent)]/15 text-white"
                      : "border-[var(--border)] bg-[var(--panel-2)] text-[var(--text-dim)] hover:text-white",
                  )}
                >
                  <Bookmark size={10} />
                  {c.name}
                </button>
              );
            })}
          </div>
        </Section>

        {/* Click chip to filter; X reveals on hover to remove. */}
        <Section title={t("detail.tags")}>
          <div className="flex flex-wrap gap-1.5">
            {item.tags.length === 0 && (
              <span className="text-[11px] text-[var(--text-muted)]">
                {t("detail.noTags", { defaultValue: "タグなし" })}
              </span>
            )}
            {item.tags.map((tg) => {
              const tagId = useStore
                .getState()
                .tags.find((t) => t.name === tg)?.id;
              return (
                <span
                  key={tg}
                  className="group inline-flex items-center overflow-hidden rounded-full border border-[var(--border)] bg-[var(--panel-2)] text-[11px] transition hover:border-[var(--accent)]/40"
                >
                  <button
                    onClick={() => {
                      if (tagId != null) setView({ kind: "tag", id: tagId });
                    }}
                    title={`${tg} で絞り込む`}
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[var(--text-dim)] transition group-hover:text-[var(--text)]"
                  >
                    <span className="text-[9px] text-[var(--accent)]/70">
                      #
                    </span>
                    {tg}
                  </button>
                  <button
                    onClick={() => onRemoveTag(tg)}
                    title={`${tg} を外す`}
                    className="inline-flex h-full items-center px-1.5 text-[var(--text-muted)] opacity-0 transition hover:text-[var(--danger)] group-hover:opacity-100"
                  >
                    <X size={10} />
                  </button>
                </span>
              );
            })}
          </div>
          <div className="mt-2 flex gap-1.5">
            <input
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") onAddTag();
              }}
              placeholder={t("detail.addTagPlaceholder")}
              className="h-7 flex-1 rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-2 text-[11.5px] outline-none transition focus:border-[var(--accent)]/60"
            />
            <button
              onClick={onAddTag}
              disabled={!tagInput.trim()}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--panel-2)] text-[var(--text-dim)] transition hover:bg-white/5 hover:text-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Plus size={12} />
            </button>
          </div>
        </Section>

        <Section title={t("detail.ai")}>
          <AiStatus item={item} />
        </Section>

        <Section title={t("detail.notes")}>
          <textarea
            value={notesDraft}
            onChange={(e) => setNotesDraft(e.target.value)}
            onBlur={onSaveNotes}
            rows={4}
            placeholder={t("detail.notesPlaceholder")}
            className="t-body w-full resize-none rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-2 py-1.5 outline-none focus:border-[var(--select-ring)]"
          />
        </Section>

        <AdvancedDisclosure item={item} />
        </div>
      </div>
    </aside>
  );
}

/** Collapsible "詳細" block — keeps full path / hash / MIME out of the
 *  primary view (where they bloat the panel for the 95% of sessions
 *  that never need them) but one click away when they do.
 *  Open/closed state is persisted per-app, not per-item. */
function AdvancedDisclosure({ item }: { item: import("../../types").Item }) {
  const KEY = "imagebox.detail.advancedOpen";
  const [open, setOpen] = useState<boolean>(
    () => localStorage.getItem(KEY) === "1",
  );
  const toggle = () => {
    const next = !open;
    setOpen(next);
    localStorage.setItem(KEY, next ? "1" : "0");
  };
  return (
    <section className="mt-6">
      <div className="hairline mb-3" aria-hidden />
      <button
        onClick={toggle}
        className="t-micro group flex w-full items-center gap-1.5 font-medium text-[var(--text-dim)] hover:text-[var(--text)]"
      >
        <ChevronRight
          size={11}
          className={cn(
            "transition-transform",
            open && "rotate-90",
            "text-[var(--text-muted)] group-hover:text-[var(--text-dim)]",
          )}
        />
        <span>詳細</span>
      </button>
      {open && (
        <div className="mt-2 space-y-1.5">
          <KvCopy label="ファイルパス" value={item.filePath} mono />
          <KvCopy label="ハッシュ" value={item.hash} mono />
          <KvCopy label="MIME" value={item.mime} />
          {item.postedAt && (
            <KvCopy label="投稿日" value={item.postedAt} />
          )}
          {item.sourceUrl && (
            <KvCopy label="URL" value={item.sourceUrl} truncate />
          )}
        </div>
      )}
    </section>
  );
}

function KvCopy({
  label,
  value,
  mono,
  truncate,
}: {
  label: string;
  value: string;
  mono?: boolean;
  truncate?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const onCopy = async () => {
    try {
      await writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    } catch (err) {
      console.error("clipboard write failed", err);
    }
  };
  return (
    <div className="group/kv flex items-baseline gap-2 t-micro">
      <span className="w-[64px] shrink-0 text-[var(--text-muted)]">{label}</span>
      <span
        className={cn(
          "min-w-0 flex-1",
          truncate && "truncate",
          mono && "font-mono",
          "text-[var(--text-dim)]",
        )}
        title={value}
      >
        {value}
      </span>
      <button
        onClick={onCopy}
        title="コピー"
        className={cn(
          "shrink-0 rounded p-0.5 text-[var(--text-muted)] opacity-0 transition group-hover/kv:opacity-100 hover:text-[var(--text)]",
          copied && "text-[var(--success)] opacity-100",
        )}
      >
        <Copy size={10} />
      </button>
    </div>
  );
}

function AiStatus({ item }: { item: import("../../types").Item }) {
  const { t } = useTranslation();
  const aiTagCount = item.aiTags.length;
  const embeddings = item.embeddings;
  const hasClip = embeddings.some((m) => m.startsWith("clip"));
  const [hits, setHits] = useState<{ probe: string; score: number }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setHits(null);
    setOpen(false);
    setError(null);
  }, [item.id]);

  const onDescribe = async () => {
    if (busy) return;
    setOpen(true);
    if (hits || error) {
      // re-run on click after first
      setHits(null);
      setError(null);
    }
    setBusy(true);
    try {
      const r = await api.clipDescribe({ itemId: item.id, limit: 15 });
      setHits(r);
    } catch (e: any) {
      const msg = String(e?.message ?? e);
      console.error(msg);
      setError(msg);
      setHits([]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-1.5">
      <Row
        icon={<Wand2 size={11} />}
        label="WD-Tagger"
        value={
          aiTagCount > 0 ? (
            <span className="text-emerald-300">{t("detail.aiTagsCount", { count: aiTagCount })}</span>
          ) : (
            <span className="text-[var(--text-dim)]">{t("detail.aiUnprocessed")}</span>
          )
        }
      />
      <Row
        icon={<Sparkles size={11} />}
        label="CLIP"
        value={
          hasClip ? (
            <span className="text-emerald-300">
              ✓{" "}
              <span className="font-mono text-[10px] text-[var(--text-dim)]">
                {embeddings.filter((m) => m.startsWith("clip")).join(", ")}
              </span>
            </span>
          ) : (
            <span className="text-[var(--text-dim)]">{t("detail.aiUnprocessed")}</span>
          )
        }
      />
      {embeddings.filter((m) => !m.startsWith("clip")).length > 0 && (
        <div className="text-[10px] text-[var(--text-dim)]">
          {t("detail.aiOther", { models: embeddings.filter((m) => !m.startsWith("clip")).join(", ") })}
        </div>
      )}

      {hasClip && (
        <div>
          <button
            onClick={onDescribe}
            disabled={busy}
            className="mt-1 inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-2 py-1 text-[10.5px] text-[var(--text-dim)] hover:text-white disabled:opacity-50"
          >
            <Sparkles size={10} />
            {busy ? t("detail.aiAnalyzing") : open && hits ? t("detail.aiReanalyze") : t("detail.aiDescribe")}
          </button>
          {open && hits && hits.length > 0 && (
            <div className="mt-1.5 space-y-0.5 rounded-md border border-[var(--border)] bg-[var(--panel-2)] p-2">
              {hits.map((h) => (
                <ProbeBar key={h.probe} probe={h.probe} score={h.score} />
              ))}
              <div className="pt-1 text-[9.5px] leading-relaxed text-[var(--text-dim)]/80">
                {t("detail.aiHint")}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ProbeBar({ probe, score }: { probe: string; score: number }) {
  // Normalize to a 0-1 bar where 0.15 ~ noise, 0.35+ ~ strong
  const bar = Math.max(0, Math.min(1, (score - 0.15) / 0.25));
  return (
    <div className="flex items-center gap-2 text-[10.5px]">
      <div className="min-w-0 flex-1 truncate" title={probe}>
        {probe}
      </div>
      <div className="relative h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-white/8">
        <div
          className="absolute inset-y-0 left-0 rounded-full bg-[var(--accent)]"
          style={{ width: `${bar * 100}%` }}
        />
      </div>
      <div className="w-9 shrink-0 text-right font-mono text-[10px] text-[var(--text-dim)]">
        {score.toFixed(3)}
      </div>
    </div>
  );
}

function Row({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-2 text-xs">
      <span className="grid size-5 shrink-0 place-items-center rounded bg-white/5 text-[var(--text-dim)]">
        {icon}
      </span>
      <span className="text-[var(--text-dim)]">{label}</span>
      <span className="ml-auto truncate">{value}</span>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-6 first:mt-5">
      <div className="hairline mb-3" aria-hidden />
      <div className="mb-2 text-[11px] font-medium text-[var(--text-dim)]">
        {title}
      </div>
      {children}
    </section>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return <div className="text-[var(--text-muted)]">{children}</div>;
}
function Value({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <div className={cn("truncate text-[var(--text)]", className)}>{children}</div>;
}

function DetailActionPrimary({
  active,
  label,
  tip,
  icon,
  onClick,
}: {
  active: boolean;
  label: string;
  tip: string;
  icon: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      title={tip}
      className={cn(
        "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border px-2 text-[11px] font-medium transition",
        active
          ? "border-yellow-400/40 bg-yellow-400/15 text-yellow-200"
          : "border-[var(--border)] bg-[var(--panel-2)] text-[var(--text-dim)] hover:bg-white/5 hover:text-[var(--text)]",
      )}
    >
      {icon}
      <span className="hidden truncate xl:inline">{label}</span>
    </button>
  );
}

function DetailActionGhost({
  tip,
  icon,
  onClick,
}: {
  tip: string;
  icon: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      title={tip}
      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--text-dim)] transition hover:bg-white/5 hover:text-[var(--text)]"
    >
      {icon}
    </button>
  );
}

/**
 * Renders a 6-swatch palette extracted from the selected image. Recomputes
 * lazily on item change. Each swatch is click-to-copy hex. Skipped for
 * non-image kinds (video / gif first frame still shows since we draw via
 * the file URL — fine, it's the poster frame).
 */
function PaletteRow({
  itemId,
  kind,
}: {
  itemId: number;
  kind: string;
}) {
  const [swatches, setSwatches] = useState<PaletteSwatch[] | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (kind !== "image") {
      setSwatches(null);
      return;
    }
    let alive = true;
    setBusy(true);
    void (async () => {
      try {
        const url = await fileSrcForItem(itemId, "thumb");
        const palette = await extractPaletteFromUrl(url, { count: 6 });
        if (alive) setSwatches(palette);
      } catch (e) {
        console.error("palette extract failed", e);
        if (alive) setSwatches([]);
      } finally {
        if (alive) setBusy(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [itemId, kind]);

  if (kind !== "image") return null;
  if (busy && !swatches) {
    return (
      <div className="mt-3 flex h-8 items-center gap-1">
        {Array.from({ length: 6 }).map((_, i) => (
          <span
            key={i}
            className="skeleton h-7 flex-1 rounded-md"
          />
        ))}
      </div>
    );
  }
  if (!swatches || swatches.length === 0) return null;
  return (
    <div className="mt-3">
      <div className="mb-1 text-[9.5px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
        パレット
      </div>
      <div className="flex h-8 gap-1">
        {swatches.map((s) => (
          <button
            key={s.hex}
            onClick={() => {
              void navigator.clipboard.writeText(s.hex);
              showToast(`${s.hex} をコピー`);
            }}
            title={`${s.hex} (${(s.population * 100).toFixed(0)}%) — クリックでコピー`}
            className="group h-7 flex-1 rounded-md border border-white/10 transition hover:scale-[1.04] hover:border-white/30"
            style={{ background: s.hex, flexGrow: Math.max(0.5, s.population * 4) }}
          />
        ))}
      </div>
    </div>
  );
}
