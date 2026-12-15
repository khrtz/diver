import { readText } from "@tauri-apps/plugin-clipboard-manager";

const X_RE = /^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/[^\/?#]+\/status\/\d+/i;
const PIXIV_RE = /^https?:\/\/(?:www\.)?pixiv\.net\/(?:[a-z-]+\/)?artworks\/\d+/i;
const DIRECT_IMG_RE =
  /^https?:\/\/[^\s]+\.(?:jpe?g|png|gif|webp|avif|bmp|mp4|webm|mov)(?:\?[^\s]*)?$/i;

export type DetectedKind = "x" | "pixiv" | "image";

export interface Detected {
  url: string;
  kind: DetectedKind;
}

export function detect(text: string | null | undefined): Detected | null {
  if (!text) return null;
  const t = text.trim();
  if (t.length === 0 || t.length > 2048) return null;
  if (X_RE.test(t)) return { url: t, kind: "x" };
  if (PIXIV_RE.test(t)) return { url: t, kind: "pixiv" };
  if (DIRECT_IMG_RE.test(t)) return { url: t, kind: "image" };
  return null;
}

export type Watcher = { stop: () => void };

const DEBUG = true;
const log = (...args: unknown[]) => {
  if (DEBUG) console.log("[clipboard]", ...args);
};

export function startWatcher(
  onDetect: (d: Detected) => void,
  intervalMs = 1500,
): Watcher {
  let lastText: string | null = null;
  let stopped = false;
  let consecutiveErrors = 0;
  let primed = false;

  log("watcher started, interval =", intervalMs, "ms");

  const tick = async (cause: string) => {
    let t: string | null = null;
    try {
      t = (await readText()) ?? null;
      consecutiveErrors = 0;
    } catch (e) {
      consecutiveErrors++;
      // arboard throws ContentNotAvailable when clipboard only has image/HTML.
      if (consecutiveErrors === 1) log("readText failed:", e);
      return;
    }
    // First read after watcher start: just prime, don't fire. This avoids
    // re-importing whatever URL was already in the clipboard at startup.
    if (!primed) {
      primed = true;
      lastText = t;
      log("primed lastText:", t ? `${t.slice(0, 80)}…` : "(empty)");
      return;
    }
    if (t === lastText) return;
    log(
      `[${cause}] clipboard changed:`,
      t ? `${t.slice(0, 80)}${t.length > 80 ? "…" : ""}` : "(empty)",
    );
    lastText = t;
    const d = detect(t);
    if (d) {
      log("detected:", d.kind, d.url);
      onDetect(d);
    }
  };

  // Background tabs/windows throttle setInterval heavily on Chromium/WebView2,
  // so polling alone misses the user's "copy URL in Chrome → switch to Diver"
  // path. Run an extra tick whenever the window regains focus / visibility —
  // that's exactly when a fresh URL is most likely on the clipboard.
  const onFocus = () => void tick("focus");
  const onVisibility = () => {
    if (document.visibilityState === "visible") void tick("visible");
  };
  window.addEventListener("focus", onFocus);
  document.addEventListener("visibilitychange", onVisibility);

  const id = window.setInterval(() => {
    if (!stopped) void tick("interval");
  }, intervalMs);

  // Prime via the first tick rather than a separate readText call — avoids
  // racing against the user's first copy.
  void tick("prime");

  return {
    stop: () => {
      stopped = true;
      window.clearInterval(id);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
      log("watcher stopped");
    },
  };
}
