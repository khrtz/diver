import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, Info } from "lucide-react";
import { cn } from "../../lib/utils";

/**
 * Imperative replacement for window.prompt / window.confirm / alert.
 *
 * Mounted once via <DialogRoot /> in App. Anywhere in the app:
 *
 *   const name = await askInput({ title: "フォルダ名", initial: current });
 *   if (await askConfirm({ title: "削除しますか？", danger: true })) {…}
 *
 * Returns null/false on Esc/Cancel. Promise-based so callsites read
 * almost identically to the native APIs they replace, but the chrome
 * is fully owned (i18n, focus-trap, theme, accessibility).
 */

type DialogReq =
  | {
      kind: "input";
      title: string;
      message?: string;
      initial?: string;
      placeholder?: string;
      confirmLabel?: string;
      cancelLabel?: string;
      validate?: (v: string) => string | null;
      multiline?: boolean;
      resolve: (value: string | null) => void;
    }
  | {
      kind: "confirm";
      title: string;
      message?: string;
      confirmLabel?: string;
      cancelLabel?: string;
      danger?: boolean;
      resolve: (value: boolean) => void;
    }
  | {
      kind: "alert";
      title: string;
      message?: string;
      confirmLabel?: string;
      tone?: "info" | "warn";
      resolve: () => void;
    };

let pushReq: ((req: DialogReq) => void) | null = null;

export function askInput(opts: {
  title: string;
  message?: string;
  initial?: string;
  placeholder?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  validate?: (v: string) => string | null;
  multiline?: boolean;
}): Promise<string | null> {
  return new Promise((resolve) => {
    if (!pushReq) {
      const v = window.prompt(opts.title, opts.initial ?? "");
      resolve(v);
      return;
    }
    pushReq({ kind: "input", ...opts, resolve });
  });
}

export function askConfirm(opts: {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}): Promise<boolean> {
  return new Promise((resolve) => {
    if (!pushReq) {
      resolve(window.confirm(opts.message ?? opts.title));
      return;
    }
    pushReq({ kind: "confirm", ...opts, resolve });
  });
}

export function notify(opts: {
  title: string;
  message?: string;
  confirmLabel?: string;
  tone?: "info" | "warn";
}): Promise<void> {
  return new Promise((resolve) => {
    if (!pushReq) {
      window.alert(opts.message ?? opts.title);
      resolve();
      return;
    }
    pushReq({ kind: "alert", ...opts, resolve: () => resolve() });
  });
}

export default function DialogRoot() {
  const [req, setReq] = useState<DialogReq | null>(null);

  useEffect(() => {
    pushReq = (r) => setReq(r);
    return () => {
      pushReq = null;
    };
  }, []);

  if (!req) return null;
  return createPortal(
    <DialogShell key={(req as { __k?: number }).__k ?? Math.random()} req={req} onDone={() => setReq(null)} />,
    document.body,
  );
}

function DialogShell({ req, onDone }: { req: DialogReq; onDone: () => void }) {
  const [value, setValue] = useState(
    req.kind === "input" ? (req.initial ?? "") : "",
  );
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const confirmBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (req.kind === "input") {
      const el = inputRef.current;
      if (el) {
        el.focus();
        if (el instanceof HTMLInputElement) el.select();
      }
    } else {
      confirmBtnRef.current?.focus();
    }
  }, [req.kind]);

  const close = () => {
    if (req.kind === "input") req.resolve(null);
    else if (req.kind === "confirm") req.resolve(false);
    else req.resolve();
    onDone();
  };

  const submit = () => {
    if (req.kind === "input") {
      const v = value;
      if (req.validate) {
        const err = req.validate(v);
        if (err) {
          setError(err);
          return;
        }
      }
      req.resolve(v);
    } else if (req.kind === "confirm") {
      req.resolve(true);
    } else {
      req.resolve();
    }
    onDone();
  };

  const danger = req.kind === "confirm" && !!req.danger;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-start justify-center bg-black/55 px-4 pt-[18vh] backdrop-blur-sm animate-in fade-in duration-100"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          close();
        } else if (e.key === "Enter" && req.kind !== "input") {
          e.stopPropagation();
          submit();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="dlg-title"
        className="elev-2 w-full max-w-md rounded-xl p-5 animate-in fade-in zoom-in-95 duration-150"
      >
        <div className="flex items-start gap-3">
          {req.kind === "alert" && req.tone === "warn" && (
            <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-[var(--warn)]/15 text-[var(--warn)]">
              <AlertTriangle size={15} />
            </span>
          )}
          {req.kind === "alert" && req.tone !== "warn" && (
            <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-[var(--select-bg)] text-[var(--select)]">
              <Info size={15} />
            </span>
          )}
          {danger && (
            <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-[var(--danger)]/15 text-[var(--danger)]">
              <AlertTriangle size={15} />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <div id="dlg-title" className="t-key font-semibold">
              {req.title}
            </div>
            {req.message && (
              <div className="t-body mt-1 whitespace-pre-line text-[var(--text-dim)]">
                {req.message}
              </div>
            )}
          </div>
        </div>

        {req.kind === "input" && (
          <div className="mt-3">
            {req.multiline ? (
              <textarea
                ref={(el) => {
                  inputRef.current = el;
                }}
                value={value}
                onChange={(e) => {
                  setValue(e.target.value);
                  if (error) setError(null);
                }}
                placeholder={req.placeholder}
                rows={4}
                className="t-body w-full resize-y rounded-md border border-[var(--border-strong)] bg-[var(--panel-2)] px-2.5 py-2 outline-none focus:border-[var(--select-ring)]"
              />
            ) : (
              <input
                ref={(el) => {
                  inputRef.current = el;
                }}
                value={value}
                onChange={(e) => {
                  setValue(e.target.value);
                  if (error) setError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    submit();
                  }
                }}
                placeholder={req.placeholder}
                className="t-body h-9 w-full rounded-md border border-[var(--border-strong)] bg-[var(--panel-2)] px-2.5 outline-none focus:border-[var(--select-ring)]"
              />
            )}
            {error && (
              <div className="t-micro mt-1.5 text-[var(--danger)]">{error}</div>
            )}
          </div>
        )}

        <div className="mt-4 flex items-center justify-end gap-2">
          {req.kind !== "alert" && (
            <button
              onClick={close}
              className="t-body inline-flex h-8 items-center rounded-md px-3 text-[var(--text-dim)] hover:bg-white/[0.06] hover:text-[var(--text)]"
            >
              {("cancelLabel" in req && req.cancelLabel) || "キャンセル"}
            </button>
          )}
          <button
            ref={confirmBtnRef}
            onClick={submit}
            className={cn(
              "t-body inline-flex h-8 items-center rounded-md px-3 font-medium",
              danger
                ? "bg-[var(--danger)] text-white hover:bg-[var(--danger)]/90"
                : "btn-primary",
            )}
          >
            {("confirmLabel" in req && req.confirmLabel) ||
              (req.kind === "confirm"
                ? danger
                  ? "削除"
                  : "OK"
                : req.kind === "alert"
                  ? "OK"
                  : "保存")}
          </button>
        </div>
      </div>
    </div>
  );
}
