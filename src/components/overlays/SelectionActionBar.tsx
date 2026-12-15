import { motion, AnimatePresence } from "framer-motion";
import {
  FolderInput,
  Star,
  Trash2,
  X as XIcon,
} from "lucide-react";
import { useStore } from "../../store";
import { api } from "../../api";
import { showToast } from "../common/Toast";
import { spring } from "../../lib/motion";
import { useReducedMotion } from "../../hooks/useReducedMotion";

/* Floating action bar that drops in from the top of the viewport when 2+
 * items are selected. Eagle puts batch actions in a bottom strip; this
 * top-centered floating pill is our differentiator and keeps the actions
 * close to the cursor when shift-clicking through a grid. */
export default function SelectionActionBar() {
  const reduced = useReducedMotion();
  const selectedIds = useStore((s) => s.selectedIds);
  const items = useStore((s) => s.items);
  const openMovePicker = useStore((s) => s.openMovePicker);
  const clearSelection = useStore((s) => s.clearSelection);
  const refreshItems = useStore((s) => s.refreshItems);
  const refreshSidebar = useStore((s) => s.refreshSidebar);

  const visible = selectedIds.size >= 2;
  const ids = Array.from(selectedIds);

  /* Use the current selection's favorite state as the toggle hint: if
   * everything is already favorited, the action unfavorites; otherwise it
   * favorites the rest. Same pattern as Eagle's batch favorite. */
  const allFavorited =
    visible &&
    items.length > 0 &&
    ids.every((id) => items.find((it) => it.id === id)?.isFavorite);

  const onFavorite = async () => {
    const next = !allFavorited;
    await Promise.all(ids.map((id) => api.setItemFavorite(id, next)));
    await Promise.all([refreshItems(), refreshSidebar()]);
    showToast(
      next
        ? `${ids.length} 件をお気に入りに追加しました`
        : `${ids.length} 件のお気に入りを解除しました`,
      "success",
    );
  };

  const onTrash = async () => {
    await Promise.all(ids.map((id) => api.deleteItem(id)));
    await Promise.all([refreshItems(), refreshSidebar()]);
    showToast(`${ids.length} 件をゴミ箱へ移動しました`, "success");
  };

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="selection-action-bar"
          initial={{ y: -16, opacity: 0, scale: 0.96 }}
          animate={{ y: 0, opacity: 1, scale: 1 }}
          exit={{ y: -12, opacity: 0, scale: 0.97 }}
          transition={reduced ? { duration: 0.01 } : spring.gentle}
          className="pointer-events-none fixed inset-x-0 top-12 z-40 flex justify-center"
        >
          <div className="glass lit pointer-events-auto flex items-center gap-1 rounded-full border border-[var(--border-strong)] py-1 pl-2 pr-1 shadow-2xl shadow-black/40">
            <span className="inline-flex items-center gap-1.5 pl-1 pr-2 text-[12px] tabular-nums text-[var(--text)]">
              <span
                className="size-1.5 rounded-full bg-[var(--accent)] shadow-[0_0_10px_var(--accent-glow)]"
                aria-hidden
              />
              <span className="font-medium">{selectedIds.size}</span>
              <span className="text-[var(--text-dim)]">件選択中</span>
            </span>
            <span className="h-4 w-px bg-[var(--border)]" aria-hidden />
            <ActionBtn label="移動" icon={<FolderInput size={14} />} onClick={openMovePicker} />
            <ActionBtn
              label={allFavorited ? "お気に入りを解除" : "お気に入り"}
              icon={
                <Star
                  size={14}
                  className={allFavorited ? "fill-[var(--accent)] text-[var(--accent)]" : ""}
                />
              }
              onClick={onFavorite}
            />
            <ActionBtn
              label="ゴミ箱へ"
              icon={<Trash2 size={14} />}
              onClick={onTrash}
              danger
            />
            <span className="h-4 w-px bg-[var(--border)]" aria-hidden />
            <ActionBtn
              label="選択解除"
              icon={<XIcon size={14} />}
              onClick={clearSelection}
            />
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function ActionBtn({
  label,
  icon,
  onClick,
  danger,
}: {
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      title={label}
      className={
        "inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[12px] font-medium text-[var(--text-dim)] transition hover:bg-white/8 hover:text-[var(--text)] " +
        (danger ? "hover:!text-[var(--danger)]" : "")
      }
    >
      {icon}
      <span className="hidden md:inline">{label}</span>
    </button>
  );
}
