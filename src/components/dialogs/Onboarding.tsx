import { useState } from "react";
import { motion } from "framer-motion";
import { FolderOpen, Sparkles } from "lucide-react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { useTranslation } from "react-i18next";
import { useStore } from "../../store";

export default function Onboarding() {
  const { t } = useTranslation();
  const addLibrary = useStore((s) => s.addLibrary);
  const [busy, setBusy] = useState(false);

  const onChoose = async () => {
    setBusy(true);
    try {
      const dir = await openDialog({ directory: true, multiple: false });
      if (dir && typeof dir === "string") {
        const name = dir.split(/[\\/]/).filter(Boolean).pop() || "Default";
        await addLibrary(name, dir);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-full items-center justify-center bg-[var(--bg)]">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-[420px] rounded-2xl border border-[var(--border-strong)] bg-[var(--panel-solid)] p-7 shadow-2xl"
      >
        <div className="mb-2 inline-flex items-center gap-2 rounded-full bg-[var(--accent)]/10 px-2.5 py-1 text-[11px] font-medium text-[var(--accent)]">
          <Sparkles size={12} /> Diver
        </div>
        <h1 className="text-xl font-semibold text-white">{t("onboarding.title")}</h1>
        <p className="mt-1.5 text-sm text-[var(--text-dim)]">
          {t("onboarding.description")}
        </p>

        <button
          onClick={onChoose}
          disabled={busy}
          className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent)] py-2.5 text-sm font-medium text-white transition hover:bg-[var(--accent-hover)] disabled:opacity-60"
        >
          <FolderOpen size={16} />
          {t("onboarding.chooseFolder")}
        </button>

        <div className="mt-4 text-[11px] leading-relaxed text-[var(--text-dim)]">
          {t("onboarding.footerPre")} <code className="rounded bg-[var(--panel-2)] px-1">images/</code>{" "}
          {t("onboarding.footerMid")} <code className="rounded bg-[var(--panel-2)] px-1">thumbs/</code>{" "}
          {t("onboarding.footerPost")}
        </div>
      </motion.div>
    </div>
  );
}
