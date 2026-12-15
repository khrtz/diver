import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { CheckCircle2, AlertCircle, Info, X } from "lucide-react";
import { cn } from "../../lib/utils";

type ToastTone = "success" | "error" | "info";

interface ToastEntry {
  id: number;
  text: string;
  tone: ToastTone;
  /** ms — 0 means sticky until dismissed. */
  duration: number;
}

let nextId = 1;
let pushHandler:
  | ((text: string, tone?: ToastTone, duration?: number) => void)
  | null = null;

export function showToast(
  text: string,
  tone: ToastTone = "info",
  duration = 2400,
) {
  if (pushHandler) pushHandler(text, tone, duration);
  else console.log("[toast]", tone, text);
}

/** Singleton toast container. Mount once in App; any code can call
 *  `showToast()` to surface a brief, non-modal status message. */
export default function ToastRoot() {
  const [items, setItems] = useState<ToastEntry[]>([]);

  useEffect(() => {
    pushHandler = (text, tone = "info", duration = 2400) => {
      const id = nextId++;
      setItems((prev) => [...prev, { id, text, tone, duration }]);
      if (duration > 0) {
        window.setTimeout(() => {
          setItems((prev) => prev.filter((t) => t.id !== id));
        }, duration);
      }
    };
    return () => {
      pushHandler = null;
    };
  }, []);

  if (items.length === 0) return null;
  return createPortal(
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex flex-col items-center gap-1.5 px-4">
      {items.map((t) => (
        <div
          key={t.id}
          className={cn(
            "pointer-events-auto flex max-w-sm items-center gap-2 rounded-lg border px-3 py-2 text-[12px] shadow-2xl backdrop-blur",
            "animate-in fade-in slide-in-from-bottom-2 duration-150",
            t.tone === "success"
              ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-200"
              : t.tone === "error"
                ? "border-rose-400/30 bg-rose-400/10 text-rose-200"
                : "border-[var(--border-strong)] bg-[var(--panel-solid)]/95 text-[var(--text)]",
          )}
        >
          <span className="shrink-0">
            {t.tone === "success" ? (
              <CheckCircle2 size={13} />
            ) : t.tone === "error" ? (
              <AlertCircle size={13} />
            ) : (
              <Info size={13} />
            )}
          </span>
          <span className="min-w-0 flex-1 truncate">{t.text}</span>
          <button
            onClick={() => setItems((prev) => prev.filter((p) => p.id !== t.id))}
            className="shrink-0 rounded p-0.5 text-current/70 hover:bg-white/10 hover:text-current"
            aria-label="閉じる"
          >
            <X size={11} />
          </button>
        </div>
      ))}
    </div>,
    document.body,
  );
}
