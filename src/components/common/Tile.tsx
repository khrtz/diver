import { useEffect, useRef, useState } from "react";
import { fileSrcForItem } from "../../api";
import { ensureVideoThumb } from "../../videoThumb";
import type { Item } from "../../types";

export function useTileMedia(item: Item, onThumbReady?: () => void) {
  const [thumbSrc, setThumbSrc] = useState<string | null>(null);
  const [fileSrc, setFileSrc] = useState<string | null>(null);
  const [visible, setVisible] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  const isVideo = item.kind === "video";
  const needsVideoThumb = isVideo && !item.thumbPath;

  useEffect(() => {
    if (!ref.current) return;
    const el = ref.current;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) setVisible(true);
        }
      },
      { rootMargin: "400px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    fileSrcForItem(item.id, "thumb").then((s) => {
      if (alive) setThumbSrc(s);
    });
    return () => {
      alive = false;
    };
  }, [visible, item.id, item.thumbPath]);

  useEffect(() => {
    if (!visible || !isVideo) return;
    let alive = true;
    fileSrcForItem(item.id, "file").then((s) => {
      if (alive) setFileSrc(s);
    });
    return () => {
      alive = false;
    };
  }, [visible, item.id, isVideo]);

  useEffect(() => {
    if (!visible || !needsVideoThumb || !fileSrc) return;
    let cancelled = false;
    ensureVideoThumb(item.id, fileSrc).then(() => {
      if (!cancelled && onThumbReady) onThumbReady();
    });
    return () => {
      cancelled = true;
    };
  }, [visible, needsVideoThumb, fileSrc, item.id, onThumbReady]);

  return { thumbSrc, fileSrc, visible, ref, isVideo };
}

export function hostOf(u: string): string {
  try {
    return new URL(u).host.replace(/^www\./, "");
  } catch {
    return u;
  }
}
