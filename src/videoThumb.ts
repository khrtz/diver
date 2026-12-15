import { api } from "./api";

const inflight = new Set<number>();

export async function ensureVideoThumb(itemId: number, videoSrc: string): Promise<void> {
  if (inflight.has(itemId)) return;
  inflight.add(itemId);
  try {
    const blob = await captureFirstFrame(videoSrc);
    if (!blob) return;
    const buf = new Uint8Array(await blob.arrayBuffer());
    await api.saveVideoThumb(
      itemId,
      Array.from(buf),
      (blob as any).__w,
      (blob as any).__h,
    );
  } catch (e) {
    console.warn("video thumb generation failed", itemId, e);
  } finally {
    inflight.delete(itemId);
  }
}

function captureFirstFrame(src: string): Promise<(Blob & { __w?: number; __h?: number }) | null> {
  return new Promise((resolve) => {
    const v = document.createElement("video");
    v.src = src;
    v.muted = true;
    (v as any).playsInline = true;
    v.preload = "auto";
    v.crossOrigin = "anonymous";

    let settled = false;
    const cleanup = () => {
      v.removeAttribute("src");
      try {
        v.load();
      } catch {}
      v.remove();
    };
    const fail = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(null);
    };

    const onSeeked = () => {
      if (settled) return;
      try {
        const w = v.videoWidth || 480;
        const h = v.videoHeight || 270;
        const canvas = document.createElement("canvas");
        const max = 600;
        const scale = Math.min(1, max / Math.max(w, h));
        canvas.width = Math.round(w * scale);
        canvas.height = Math.round(h * scale);
        const ctx = canvas.getContext("2d");
        if (!ctx) return fail();
        ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(
          (b) => {
            settled = true;
            cleanup();
            if (!b) return resolve(null);
            const tagged = b as any;
            tagged.__w = w;
            tagged.__h = h;
            resolve(tagged);
          },
          "image/webp",
          0.85,
        );
      } catch {
        fail();
      }
    };

    v.addEventListener(
      "loadedmetadata",
      () => {
        const t = Math.min(0.5, (v.duration || 1) / 4);
        try {
          v.currentTime = isFinite(t) ? t : 0;
        } catch {
          fail();
        }
      },
      { once: true },
    );
    v.addEventListener("seeked", onSeeked, { once: true });
    v.addEventListener("error", fail, { once: true });
    setTimeout(fail, 15000);
  });
}
