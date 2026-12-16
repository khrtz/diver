import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { openUrl } from "@tauri-apps/plugin-opener";
import { X } from "lucide-react";
import { useUpdate } from "../../update";

/** A strip above the app, shown when a newer release is out. */
export default function UpdateBar() {
  const { t } = useTranslation();
  const { info, dismissed, phase, progress, error, check, install, dismiss } = useUpdate();

  useEffect(() => {
    const id = window.setTimeout(() => void check(), 4000);
    return () => window.clearTimeout(id);
  }, [check]);

  if (!info?.available || dismissed) return null;
  const busy = phase === "downloading";
  return (
    <div className="flex h-9 shrink-0 items-center gap-3 bg-[#2438e8] px-4 text-[12.5px] font-bold text-white">
      <span className="truncate">
        {phase === "error"
          ? t("update.failed", { error })
          : busy
            ? t("update.downloading", { pct: progress })
            : t("update.available", { version: info.latest })}
      </span>
      <div className="ml-auto flex shrink-0 items-center gap-1">
        {!busy && (
          <button
            onClick={() => void openUrl(info.pageUrl)}
            className="px-2 py-1 text-white/85 hover:text-white"
          >
            {t("update.notes")}
          </button>
        )}
        {!busy && (
          <button
            onClick={() => void install()}
            className="bg-white px-3 py-1 text-[12px] font-bold text-[#2438e8] hover:bg-white/90"
          >
            {t("update.install")}
          </button>
        )}
        {!busy && (
          <button
            onClick={dismiss}
            aria-label={t("update.later")}
            title={t("update.later")}
            className="p-1 text-white/85 hover:text-white"
          >
            <X className="size-4" />
          </button>
        )}
      </div>
    </div>
  );
}
