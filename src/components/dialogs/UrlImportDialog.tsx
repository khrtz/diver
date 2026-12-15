import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, Link as LinkIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useStore } from "../../store";
import { api } from "../../api";
import { runImport } from "../../activity";
import { readText } from "@tauri-apps/plugin-clipboard-manager";

export default function UrlImportDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [url, setUrl] = useState("");
  const refreshSidebar = useStore((s) => s.refreshSidebar);
  const refreshItems = useStore((s) => s.refreshItems);

  const reset = () => setUrl("");

  const onSubmit = async () => {
    const u = url.trim();
    if (!u) return;
    void runImport(u, (sessionId) => api.importUrl(sessionId, u))
      .then(() => Promise.all([refreshSidebar(), refreshItems()]))
      .catch(() => {
        // error is shown in the activity panel
      });
    reset();
    onClose();
  };

  const onPaste = async () => {
    try {
      const t = await readText();
      if (t) setUrl(t);
    } catch {}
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
            className="w-[520px] rounded-xl border border-[var(--border-strong)] bg-[var(--panel-solid)] p-5 shadow-2xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <LinkIcon size={16} /> {t("urlImport.title")}
              </div>
              <button
                onClick={() => {
                  reset();
                  onClose();
                }}
                className="rounded p-1 text-[var(--text-dim)] hover:bg-white/5 hover:text-white"
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-3">
              <div className="flex gap-2">
                <input
                  autoFocus
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder={t("urlImport.placeholder")}
                  className="h-10 flex-1 rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-3 text-sm outline-none placeholder:text-[var(--text-dim)] focus:border-[var(--accent)]/60"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") onSubmit();
                  }}
                />
                <button
                  onClick={onPaste}
                  className="rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-3 text-xs text-[var(--text-dim)] hover:text-white"
                >
                  {t("urlImport.paste")}
                </button>
              </div>

              <div className="text-xs text-[var(--text-dim)]">
                {t("urlImport.description")}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  onClick={() => {
                    reset();
                    onClose();
                  }}
                  className="rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-3 py-1.5 text-sm hover:bg-white/5"
                >
                  {t("urlImport.close")}
                </button>
                <button
                  onClick={onSubmit}
                  disabled={!url.trim()}
                  className="rounded-md bg-[var(--accent)] px-4 py-1.5 text-sm font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
                >
                  {t("urlImport.submit")}
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
