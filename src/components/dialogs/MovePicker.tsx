import { useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { FolderTree, Bookmark, Inbox, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useStore } from "../../store";
import { cn } from "../../lib/utils";

type Choice =
  | { kind: "folder"; id: number; name: string }
  | { kind: "folder-clear"; name: string }
  | { kind: "collection"; id: number; name: string };

export default function MovePicker() {
  const { t } = useTranslation();
  const open = useStore((s) => s.movePickerOpen);
  const close = useStore((s) => s.closeMovePicker);
  const folders = useStore((s) => s.folders);
  const collections = useStore((s) => s.collections);
  const moveSelectionToFolder = useStore((s) => s.moveSelectionToFolder);
  const addSelectionToCollection = useStore((s) => s.addSelectionToCollection);
  const selectedIds = useStore((s) => s.selectedIds);

  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const all = useMemo<Choice[]>(() => {
    const arr: Choice[] = [];
    arr.push({ kind: "folder-clear", name: t("movePicker.uncategorized") });
    folders.forEach((f) => arr.push({ kind: "folder", id: f.id, name: f.name }));
    collections.forEach((c) =>
      arr.push({ kind: "collection", id: c.id, name: c.name }),
    );
    return arr;
  }, [folders, collections, t]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return all;
    return all.filter((c) => c.name.toLowerCase().includes(q));
  }, [all, query]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setCursor(0);
    setTimeout(() => inputRef.current?.focus(), 0);
  }, [open]);

  useEffect(() => {
    setCursor((c) => Math.min(c, Math.max(0, filtered.length - 1)));
  }, [filtered.length]);

  const choose = async (c: Choice) => {
    if (c.kind === "folder") await moveSelectionToFolder(c.id);
    else if (c.kind === "folder-clear") await moveSelectionToFolder(null);
    else if (c.kind === "collection") await addSelectionToCollection(c.id);
    close();
  };

  const onKey = async (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setCursor((c) => Math.min(c + 1, filtered.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setCursor((c) => Math.max(c - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const c = filtered[cursor];
      if (c) await choose(c);
    } else if (e.key === "Escape") {
      e.preventDefault();
      close();
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={close}
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 backdrop-blur-md pt-[15vh]"
        >
          <motion.div
            initial={{ scale: 0.97, y: -8, opacity: 0 }}
            animate={{ scale: 1, y: 0, opacity: 1 }}
            exit={{ scale: 0.97, y: -8, opacity: 0 }}
            transition={{ type: "spring", stiffness: 380, damping: 28 }}
            onClick={(e) => e.stopPropagation()}
            className="w-[480px] overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--panel-solid)] shadow-2xl"
          >
            <div className="flex items-center gap-2.5 border-b border-[var(--border)] px-3 py-2.5">
              <span className="grid size-6 shrink-0 place-items-center rounded-md bg-[var(--accent)]/15 text-[var(--accent)]">
                <Inbox size={14} />
              </span>
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={onKey}
                placeholder={t("movePicker.placeholder", { count: selectedIds.size })}
                className="flex-1 bg-transparent text-sm outline-none placeholder:text-[var(--text-dim)]"
              />
              <button
                onClick={close}
                className="rounded p-1 text-[var(--text-dim)] hover:bg-white/5 hover:text-white"
              >
                <X size={14} />
              </button>
            </div>

            <div className="max-h-[50vh] overflow-y-auto py-1">
              {filtered.length === 0 && (
                <div className="px-4 py-6 text-center text-xs text-[var(--text-dim)]">
                  {t("movePicker.noResults")}
                </div>
              )}
              {filtered.map((c, i) => (
                <Row
                  key={`${c.kind}-${"id" in c ? c.id : "clear"}`}
                  c={c}
                  active={i === cursor}
                  onMouseEnter={() => setCursor(i)}
                  onClick={() => choose(c)}
                />
              ))}
            </div>

            <div className="flex items-center gap-3 border-t border-[var(--border)] px-3 py-1.5 text-[10px] text-[var(--text-dim)]">
              <Hint k="↑↓">{t("movePicker.hintMove")}</Hint>
              <Hint k="↵">{t("movePicker.hintConfirm")}</Hint>
              <Hint k="esc">{t("movePicker.hintClose")}</Hint>
              <span className="ml-auto">{t("movePicker.selectedCount", { count: selectedIds.size })}</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function Row({
  c,
  active,
  onMouseEnter,
  onClick,
}: {
  c: Choice;
  active: boolean;
  onMouseEnter: () => void;
  onClick: () => void;
}) {
  const { t } = useTranslation();
  const Icon =
    c.kind === "collection"
      ? Bookmark
      : c.kind === "folder-clear"
        ? Inbox
        : FolderTree;
  const label =
    c.kind === "collection"
      ? t("movePicker.labelCollection")
      : c.kind === "folder-clear"
        ? ""
        : t("movePicker.labelFolder");
  return (
    <div
      onMouseEnter={onMouseEnter}
      onClick={onClick}
      className={cn(
        "flex cursor-pointer items-center gap-2.5 px-3 py-1.5 text-sm transition",
        active && "bg-[var(--accent)]/10",
      )}
    >
      <Icon
        size={14}
        className={cn(
          "shrink-0",
          active ? "text-[var(--accent)]" : "text-[var(--text-dim)]",
        )}
      />
      <span className="flex-1 truncate">{c.name}</span>
      {label && (
        <span className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
          {label}
        </span>
      )}
    </div>
  );
}

function Hint({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1">
      <kbd className="rounded border border-[var(--border)] bg-[var(--panel-2)] px-1 py-px text-[9px] font-mono text-[var(--text-dim)]">
        {k}
      </kbd>
      {children}
    </span>
  );
}
