import { motion, AnimatePresence } from "framer-motion";
import { Link as LinkIcon, Loader2, Plus, X, EyeOff } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useStore } from "../../store";

export default function ClipboardToast() {
  const { t: tr } = useTranslation();
  const SITE_LABEL: Record<string, string> = {
    x: tr("clipboard.siteX"),
    pixiv: tr("clipboard.sitePixiv"),
    image: tr("clipboard.siteImage"),
  };

  const t = useStore((s) => s.cbToast);
  const busy = useStore((s) => s.cbBusy);
  const accept = useStore((s) => s.cbAccept);
  const dismiss = useStore((s) => s.cbDismiss);
  const ignore = useStore((s) => s.cbIgnoreForever);

  return (
    <AnimatePresence>
      {t && (
        <motion.div
          key={t.url}
          initial={{ opacity: 0, y: 24, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 12, scale: 0.96 }}
          transition={{ type: "spring", stiffness: 320, damping: 28 }}
          className="fixed bottom-5 right-5 z-40 w-[360px] overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--panel-solid)] shadow-2xl"
        >
          <div className="flex items-start gap-2.5 p-3">
            <div className="grid size-8 shrink-0 place-items-center rounded-md bg-[var(--accent)]/15 text-[var(--accent)]">
              <LinkIcon size={15} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-dim)]">
                {tr("clipboard.header")} · {SITE_LABEL[t.kind] ?? t.kind}
              </div>
              <div className="mt-0.5 truncate font-mono text-xs" title={t.url}>
                {t.url}
              </div>
              <div className="mt-2 flex items-center gap-1.5">
                <button
                  onClick={accept}
                  disabled={busy}
                  className="inline-flex items-center gap-1 rounded-md bg-[var(--accent)] px-2.5 py-1 text-xs font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
                >
                  {busy ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : (
                    <Plus size={12} />
                  )}
                  {tr("clipboard.addBtn")}
                </button>
                <button
                  onClick={dismiss}
                  disabled={busy}
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-2.5 py-1 text-xs hover:bg-white/5 disabled:opacity-60"
                >
                  {tr("clipboard.ignoreBtn")}
                </button>
                <button
                  onClick={ignore}
                  disabled={busy}
                  className="ml-auto inline-flex items-center gap-1 text-[11px] text-[var(--text-dim)] hover:text-white disabled:opacity-60"
                  title={tr("clipboard.ignoreForeverTip")}
                >
                  <EyeOff size={11} /> {tr("clipboard.ignoreForever")}
                </button>
              </div>
            </div>
            <button
              onClick={dismiss}
              disabled={busy}
              className="rounded p-1 text-[var(--text-dim)] hover:bg-white/5 hover:text-white"
            >
              <X size={14} />
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
