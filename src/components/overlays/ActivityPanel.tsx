import { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Loader2,
  CheckCircle2,
  XCircle,
  ChevronDown,
  ChevronUp,
  X,
  Trash2,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { useActivity, type Session, type LogLine } from "../../activity";
import { cn } from "../../lib/utils";

const AUTO_CLOSE_MS = 6000;

export default function ActivityPanel() {
  const { t } = useTranslation();
  const sessions = useActivity((s) => s.sessions);
  const order = useActivity((s) => s.order);
  const remove = useActivity((s) => s.remove);
  const clearFinished = useActivity((s) => s.clearFinished);

  const list = order.map((id) => sessions[id]).filter(Boolean);
  const running = list.filter((s) => s.status === "running");
  const finished = list.filter((s) => s.status !== "running");

  // Auto-remove successful sessions after a delay
  const timers = useRef<Record<string, number>>({});
  useEffect(() => {
    for (const s of list) {
      if (s.status === "done" && s.failed === 0 && !timers.current[s.id]) {
        timers.current[s.id] = window.setTimeout(() => {
          remove(s.id);
          delete timers.current[s.id];
        }, AUTO_CLOSE_MS);
      }
    }
    return () => {
      // intentionally don't clear timers — they self-fire
    };
  }, [list, remove]);

  if (list.length === 0) return null;

  return (
    <div className="pointer-events-none fixed bottom-5 right-5 z-30 flex w-[400px] flex-col gap-2">
      {finished.length > 1 && (
        <div className="pointer-events-auto self-end">
          <button
            onClick={clearFinished}
            className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--panel)]/80 px-2 py-1 text-[10px] text-[var(--text-dim)] backdrop-blur hover:text-white"
          >
            <Trash2 size={10} /> {t("activity.clearDone")}
          </button>
        </div>
      )}
      <AnimatePresence initial={false}>
        {running.concat(finished.slice(0, 4)).map((s) => (
          <SessionCard key={s.id} session={s} onClose={() => remove(s.id)} />
        ))}
      </AnimatePresence>
    </div>
  );
}

function SessionCard({
  session: s,
  onClose,
}: {
  session: Session;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(s.status !== "running");
  const total = s.total ?? 0;
  const pct =
    s.total && s.total > 0 ? Math.min(100, Math.round((s.current / s.total) * 100)) : null;

  const lastLog = s.logs[s.logs.length - 1];

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 16, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 8, scale: 0.96 }}
      transition={{ type: "spring", stiffness: 320, damping: 28 }}
      className={cn(
        "pointer-events-auto overflow-hidden rounded-xl border bg-[var(--panel-solid)] shadow-2xl",
        s.status === "running" && "border-[var(--accent)]/30",
        s.status === "done" && "border-[var(--border)]",
        s.status === "error" && "border-[var(--danger)]/40",
      )}
    >
      <div className="flex items-start gap-2.5 p-3">
        <div className="grid size-7 shrink-0 place-items-center rounded-md">
          {s.status === "running" && (
            <Loader2 size={15} className="animate-spin text-[var(--accent)]" />
          )}
          {s.status === "done" && (
            <CheckCircle2 size={16} className="text-emerald-400" />
          )}
          {s.status === "error" && (
            <XCircle size={16} className="text-[var(--danger)]" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1 truncate text-xs font-medium" title={s.label}>
              {s.label}
            </div>
            {pct != null && (
              <span className="shrink-0 text-[10px] tabular-nums text-[var(--text-dim)]">
                {s.current}/{total}
              </span>
            )}
          </div>

          {pct != null && (
            <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-white/8">
              <motion.div
                className={cn(
                  "h-full rounded-full",
                  s.status === "error" ? "bg-[var(--danger)]" : "bg-[var(--accent)]",
                )}
                initial={false}
                animate={{ width: `${pct}%` }}
                transition={{ type: "tween", duration: 0.3 }}
              />
            </div>
          )}

          {s.status !== "running" && (
            <div className="mt-1.5 text-[11px] text-[var(--text-dim)]">
              {s.status === "done" && (
                <>
                  {t("activity.added", { count: s.added })}
                  {s.deduped > 0 && ` · ${t("activity.deduped", { count: s.deduped })}`}
                  {s.failed > 0 && (
                    <span className="text-[var(--danger)]"> · {t("activity.failed", { count: s.failed })}</span>
                  )}
                </>
              )}
              {s.status === "error" && (
                <span className="text-[var(--danger)]">{s.error ?? t("activity.errorFallback")}</span>
              )}
            </div>
          )}

          {!expanded && lastLog && s.status === "running" && (
            <div className="mt-1 truncate text-[11px] text-[var(--text-dim)]" title={lastLog.message}>
              {lastLog.message}
            </div>
          )}

          {expanded && s.logs.length > 0 && (
            <LogList logs={s.logs} />
          )}

          <div className="mt-1.5 flex items-center gap-1">
            {s.logs.length > 0 && (
              <button
                onClick={() => setExpanded((v) => !v)}
                className="inline-flex items-center gap-1 rounded px-1 py-0.5 text-[10px] text-[var(--text-dim)] hover:bg-white/5 hover:text-white"
              >
                {expanded ? <ChevronUp size={10} /> : <ChevronDown size={10} />}
                {expanded ? t("activity.logsClose") : t("activity.logs", { count: s.logs.length })}
              </button>
            )}
          </div>
        </div>
        <button
          onClick={onClose}
          className="rounded p-1 text-[var(--text-dim)] hover:bg-white/5 hover:text-white"
        >
          <X size={13} />
        </button>
      </div>
    </motion.div>
  );
}

function LogList({ logs }: { logs: LogLine[] }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [logs.length]);
  return (
    <div
      ref={ref}
      className="mt-1.5 max-h-40 overflow-y-auto rounded-md border border-[var(--border)] bg-[var(--panel-2)] p-1.5 font-mono text-[10.5px] leading-relaxed"
    >
      {logs.map((l, i) => (
        <div
          key={i}
          className={cn(
            "whitespace-pre-wrap break-words",
            l.level === "warn" && "text-yellow-300",
            l.level === "error" && "text-[var(--danger)]",
            l.level === "info" && "text-[var(--text-dim)]",
          )}
        >
          {l.message}
        </div>
      ))}
    </div>
  );
}
