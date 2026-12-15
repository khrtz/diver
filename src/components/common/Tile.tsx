import { useEffect, useRef, useState } from "react";
import { fileSrcForItem } from "../../api";
import { ensureVideoThumb } from "../../videoThumb";
import type { Item } from "../../types";

export function useTileMedia(item: Item, onThumbReady?: () => void) {
  const [thumbSrc, setThumbSrc] = useState<string | null>(null);
  const [fileSrc, setFileSrc] = useState<string | null>(null);
  const [visible, setVisible] = useState(false);
  const [hovered, setHovered] = useState(false);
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
    if (!isVideo) return () => io.disconnect();
    const enter = () => setHovered(true);
    const leave = () => setHovered(false);
    el.addEventListener("mouseenter", enter);
    el.addEventListener("mouseleave", leave);
    return () => {
      io.disconnect();
      el.removeEventListener("mouseenter", enter);
      el.removeEventListener("mouseleave", leave);
    };
  }, [isVideo]);

  // A video with no thumbnail yet resolves "thumb" to the video file itself,
  // which an <img> cannot show, so it waits for ensureVideoThumb below.
  useEffect(() => {
    if (!visible || needsVideoThumb) return;
    let alive = true;
    fileSrcForItem(item.id, "thumb").then((s) => {
      if (alive) setThumbSrc(s);
    });
    return () => {
      alive = false;
    };
  }, [visible, item.id, item.thumbPath, needsVideoThumb]);

  // The video file is read only while the pointer is on the tile. On a cloud
  // drive every visible tile reading its video made scrolling crawl.
  useEffect(() => {
    if (!visible || !isVideo || !hovered) {
      setFileSrc(null);
      return;
    }
    let alive = true;
    fileSrcForItem(item.id, "file").then((s) => {
      if (alive) setFileSrc(s);
    });
    return () => {
      alive = false;
    };
  }, [visible, item.id, isVideo, hovered]);

  // One-time poster capture for videos imported before they had one.
  useEffect(() => {
    if (!visible || !needsVideoThumb) return;
    let cancelled = false;
    fileSrcForItem(item.id, "file")
      .then((src) => (cancelled ? undefined : ensureVideoThumb(item.id, src)))
      .then(() => {
        if (!cancelled && onThumbReady) onThumbReady();
      });
    return () => {
      cancelled = true;
    };
  }, [visible, needsVideoThumb, item.id, onThumbReady]);

  return { thumbSrc, fileSrc, visible, ref, isVideo };
}

export function hostOf(u: string): string {
  try {
    return new URL(u).host.replace(/^www\./, "");
  } catch {
    return u;
  }
}
