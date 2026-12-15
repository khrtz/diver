import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, Check } from "lucide-react";
import { useTranslation } from "react-i18next";
import { api } from "../../api";
import { useStore } from "../../store";
import type { Item } from "../../types";

interface Props {
  open: boolean;
  onClose: () => void;
  /** Called after items have been added to the board. */
  onAdded: () => void;
  boardId: number;
}

export default function BoardItemPicker({
  open,
  onClose,
  onAdded,
  boardId,
}: Props) {
  const { t } = useTranslation();
  const activeLibraryId = useStore((s) => s.activeLibraryId);
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(false);
  const [picked, setPicked] = useState<Set<number>>(new Set());

  useEffect(() => {
    if (!open) return;
    setPicked(new Set());
    setLoading(true);
    void api
      .queryItems({
        libraryId: activeLibraryId,
        sort: "added_desc",
        limit: 500,
      })
      .then(setItems)
      .finally(() => setLoading(false));
  }, [open, activeLibraryId]);

  const toggle = (id: number) =>
    setPicked((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const onConfirm = async () => {
    if (picked.size === 0) {
      onClose();
      return;
    }
    // Place added items at their NATURAL size (capped to MAX_DIM on the long
    // edge) and lay them out in a tight masonry-style grid. This matches
    // PureRef/Miro behavior — images come in big enough to read, not as
    // tiny thumbnails the user has to manually scale up.
    const MAX_DIM = 720;
    const FALLBACK = 480;
    const gap = 24;
    const ids = Array.from(picked);
    const sized = ids.map((id) => {
      const it = items.find((x) => x.id === id);
      const iw = it?.width ?? 0;
      const ih = it?.height ?? 0;
      let w = iw || FALLBACK;
      let h = ih || FALLBACK;
      const long = Math.max(w, h);
      if (long > MAX_DIM) {
        const k = MAX_DIM / long;
        w *= k;
        h *= k;
      }
      return { id, w, h };
    });
    const cols = Math.max(1, Math.ceil(Math.sqrt(sized.length)));
    const colWidths: number[] = new Array(cols).fill(0);
    const colHeights: number[] = new Array(cols).fill(0);
    // Pre-compute target column width = max width of any tile in that col.
    sized.forEach((s, i) => {
      const c = i % cols;
      colWidths[c] = Math.max(colWidths[c], s.w);
    });
    let z = Math.floor(Date.now() / 1000);
    const colXOffsets: number[] = [];
    let acc = 0;
    for (let c = 0; c < cols; c++) {
      colXOffsets[c] = acc;
      acc += colWidths[c] + gap;
    }
    const totalW = acc - gap;
    for (let i = 0; i < sized.length; i++) {
      const s = sized[i];
      const c = i % cols;
      const x =
        colXOffsets[c] + (colWidths[c] - s.w) / 2 - totalW / 2;
      const y = colHeights[c];
      try {
        await api.addItemToBoard({
          boardId,
          itemId: s.id,
          x,
          y,
          width: s.w,
          height: s.h,
          zOrder: z + i,
        });
      } catch (e) {
        console.error("addItemToBoard failed", s.id, e);
      }
      colHeights[c] = y + s.h + gap;
    }
    onAdded();
    onClose();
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
            initial={{ scale: 0.96, y: 8, opacity: 0 }}
            animate={{ scale: 1, y: 0, opacity: 1 }}
            exit={{ scale: 0.96, y: 8, opacity: 0 }}
            transition={{ type: "spring", stiffness: 320, damping: 28 }}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[82vh] w-[860px] max-w-[92vw] flex-col rounded-xl border border-[var(--border-strong)] bg-[var(--panel-solid)] shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3">
              <div className="text-sm font-semibold text-[var(--text)]">
                {t("board.pickerTitle", { defaultValue: "画像を追加" })}
              </div>
              <button
                onClick={onClose}
                className="rounded p-1 text-[var(--text-dim)] hover:bg-white/5 hover:text-white"
              >
                <X size={16} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3">
              {loading ? (
                <div className="grid grid-cols-6 gap-2">
                  {Array.from({ length: 18 }).map((_, i) => (
                    <div
                      key={i}
                      className="skeleton aspect-square rounded-md"
                      style={{ animationDelay: `${i * 60}ms` }}
                    />
                  ))}
                </div>
              ) : (
                <div className="grid grid-cols-6 gap-2">
                  {items.map((it) => {
                    const on = picked.has(it.id);
                    return (
                      <button
                        key={it.id}
                        onClick={() => toggle(it.id)}
                        className="group relative aspect-square overflow-hidden rounded-md bg-[var(--panel-2-solid)] ring-1 ring-inset ring-white/[0.06]"
                      >
                        <PickerThumb item={it} />
                        <span
                          className={
                            "absolute inset-0 transition " +
                            (on
                              ? "ring-[3px] ring-[var(--select)] bg-[var(--select-bg)]"
                              : "ring-0")
                          }
                        />
                        {on && (
                          <span className="absolute right-1 top-1 grid size-5 place-items-center rounded-full bg-[var(--accent)] text-white">
                            <Check size={12} />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between border-t border-[var(--border)] px-5 py-3">
              <div className="text-xs text-[var(--text-dim)]">
                {t("board.pickedCount", {
                  count: picked.size,
                  defaultValue: `${picked.size} 件選択`,
                })}
              </div>
              <div className="flex gap-2">
                <button
                  onClick={onClose}
                  className="rounded-md border border-[var(--border)] px-3 py-1.5 text-xs text-[var(--text-dim)] hover:bg-white/5"
                >
                  {t("common.cancel", { defaultValue: "キャンセル" })}
                </button>
                <button
                  onClick={onConfirm}
                  disabled={picked.size === 0}
                  className="rounded-md bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-40"
                >
                  {t("board.pickerConfirm", {
                    count: picked.size,
                    defaultValue: `${picked.size} 件を追加`,
                  })}
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

import { useTileMedia } from "../common/Tile";

function PickerThumb({ item }: { item: Item }) {
  const { thumbSrc, visible, ref } = useTileMedia(item);
  return (
    <div ref={ref} className="size-full">
      {visible && thumbSrc && (
        <img
          src={thumbSrc}
          alt=""
          loading="lazy"
          decoding="async"
          className="pointer-events-none size-full object-cover"
        />
      )}
    </div>
  );
}
