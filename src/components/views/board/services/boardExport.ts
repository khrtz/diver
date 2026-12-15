import type { BoardItem } from "../../../../types";
import { fileSrcForItem } from "../../../../api";
import {
  type Annotation,
  type BoardMeta,
} from "../boardModel";
import { ribbonPath, smoothPath } from "../BoardAnnotation";

interface ExportArgs {
  boardId: number;
  placements: BoardItem[];
  meta: BoardMeta;
  /** Bounding box of every visible thing — drives the output canvas size. */
  contentBBox: { x: number; y: number; width: number; height: number };
}

/**
 * Renders the board's content bbox to a PNG download. Direct Canvas 2D —
 * each placement is loaded as an `<img>` and drawn with drawImage, each
 * annotation is rasterized via type-specific canvas calls. Avoids the
 * SVG-in-Image / foreignObject route entirely (which fails on WebView2).
 *
 * Intentionally accepts a pre-computed bbox so the caller controls cropping
 * (e.g. could export a single selection in the future).
 */
export async function exportBoardPng({
  boardId,
  placements,
  meta,
  contentBBox,
}: ExportArgs): Promise<void> {
  const PAD = 32;
  const W = Math.ceil(contentBBox.width + PAD * 2);
  const H = Math.ceil(contentBBox.height + PAD * 2);
  const ox = -contentBBox.x + PAD;
  const oy = -contentBBox.y + PAD;
  const bg = meta.bgColor || "#0c0c10";

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas ctx");

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  if (meta.showGrid) {
    drawGridBackdrop(ctx, W, H, meta.gridSize ?? 32, bg, ox, oy, contentBBox);
  }

  // Pre-load every image in parallel so the draw loop stays sync.
  const imgEls = new Map<number, HTMLImageElement>();
  await Promise.all(
    placements.map(async (p) => {
      try {
        const url = await fileSrcForItem(p.itemId, "file");
        const img = await loadImage(url);
        imgEls.set(p.itemId, img);
      } catch (e) {
        console.error("export: failed to load image", p.itemId, e);
      }
    }),
  );

  type Entry =
    | { kind: "img"; p: BoardItem }
    | { kind: "ann"; a: Annotation };
  const entries: Entry[] = [
    ...placements.map<Entry>((p) => ({ kind: "img", p })),
    ...Object.values(meta.annotations)
      .filter((a) => !a.hidden)
      .map<Entry>((a) => ({ kind: "ann", a })),
  ].sort((a, b) => {
    const za = a.kind === "img" ? a.p.zOrder : a.a.zOrder;
    const zb = b.kind === "img" ? b.p.zOrder : b.a.zOrder;
    return za - zb;
  });

  for (const e of entries) {
    if (e.kind === "img") {
      const p = e.p;
      const img = imgEls.get(p.itemId);
      if (!img) continue;
      drawRotated(
        ctx,
        p.rotation || 0,
        p.x + ox,
        p.y + oy,
        p.width,
        p.height,
        () => {
          // object-contain: shrink to fit while preserving aspect.
          const iw = img.naturalWidth || img.width;
          const ih = img.naturalHeight || img.height;
          const s = Math.min(p.width / iw, p.height / ih);
          const dw = iw * s;
          const dh = ih * s;
          const dx = p.x + ox + (p.width - dw) / 2;
          const dy = p.y + oy + (p.height - dh) / 2;
          ctx.drawImage(img, dx, dy, dw, dh);
        },
      );
    } else {
      drawAnnotationCanvas(ctx, e.a, ox, oy);
    }
  }

  const pngBlob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("toBlob failed"))),
      "image/png",
    ),
  );
  const url = URL.createObjectURL(pngBlob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `board-${boardId}-${Date.now()}.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Defer revoke so WebView2 has time to start the download.
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

// ----------------------------------------------------------------- helpers

function drawGridBackdrop(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  gs: number,
  bg: string,
  ox: number,
  oy: number,
  contentBBox: { x: number; y: number },
) {
  void contentBBox;
  ctx.strokeStyle = isLightBg(bg)
    ? "rgba(0,0,0,0.07)"
    : "rgba(255,255,255,0.05)";
  ctx.lineWidth = 1;
  // Align the grid to placement origin so it visually matches the live view.
  const startX = ox % gs;
  const startY = oy % gs;
  for (let xx = startX; xx < W; xx += gs) {
    ctx.beginPath();
    ctx.moveTo(xx, 0);
    ctx.lineTo(xx, H);
    ctx.stroke();
  }
  for (let yy = startY; yy < H; yy += gs) {
    ctx.beginPath();
    ctx.moveTo(0, yy);
    ctx.lineTo(W, yy);
    ctx.stroke();
  }
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(e);
    img.src = url;
  });
}

function drawRotated(
  ctx: CanvasRenderingContext2D,
  deg: number,
  x: number,
  y: number,
  w: number,
  h: number,
  draw: () => void,
) {
  if (!deg) {
    draw();
    return;
  }
  const cx = x + w / 2;
  const cy = y + h / 2;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((deg * Math.PI) / 180);
  ctx.translate(-cx, -cy);
  draw();
  ctx.restore();
}

/**
 * Per-annotation-kind canvas rendering for export. Mirrors the live
 * BoardAnnotation appearance closely; cloud sticky shapes and reaction
 * badges are intentionally simplified (closer to plain card / no badges)
 * so the export remains deterministic across renderers.
 */
function drawAnnotationCanvas(
  ctx: CanvasRenderingContext2D,
  a: Annotation,
  ox: number,
  oy: number,
) {
  const x = a.x + ox;
  const y = a.y + oy;
  const w = a.width;
  const h = a.height;

  if (a.kind === "rect") {
    drawRotated(ctx, a.rotation || 0, x, y, w, h, () => {
      ctx.fillStyle = a.fill;
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = a.stroke;
      ctx.lineWidth = a.strokeWidth;
      ctx.strokeRect(x, y, w, h);
      if (a.text) {
        ctx.fillStyle = a.textColor ?? "#fff";
        ctx.font = "14px Inter, system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(a.text, x + w / 2, y + h / 2);
      }
    });
    return;
  }
  if (a.kind === "ellipse") {
    drawRotated(ctx, a.rotation || 0, x, y, w, h, () => {
      ctx.beginPath();
      ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
      ctx.fillStyle = a.fill;
      ctx.fill();
      ctx.strokeStyle = a.stroke;
      ctx.lineWidth = a.strokeWidth;
      ctx.stroke();
      if (a.text) {
        ctx.fillStyle = a.textColor ?? "#fff";
        ctx.font = "14px Inter, system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(a.text, x + w / 2, y + h / 2);
      }
    });
    return;
  }
  if (a.kind === "arrow") {
    const x1 = x;
    const y1 = y;
    const x2 = x + w;
    const y2 = y + h;
    ctx.strokeStyle = a.stroke;
    ctx.fillStyle = a.stroke;
    ctx.lineWidth = a.strokeWidth;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    if (a.endHead === "arrow") {
      const ang = Math.atan2(y2 - y1, x2 - x1);
      const sz = Math.max(8, a.strokeWidth * 4);
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(
        x2 - sz * Math.cos(ang - Math.PI / 6),
        y2 - sz * Math.sin(ang - Math.PI / 6),
      );
      ctx.lineTo(
        x2 - sz * Math.cos(ang + Math.PI / 6),
        y2 - sz * Math.sin(ang + Math.PI / 6),
      );
      ctx.closePath();
      ctx.fill();
    }
    return;
  }
  if (a.kind === "frame") {
    ctx.fillStyle = a.fill;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = a.stroke;
    ctx.lineWidth = 1;
    ctx.strokeRect(x, y, w, h);
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.font = "500 12px Inter, system-ui, sans-serif";
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";
    ctx.fillText(a.name, x, y - 6);
    return;
  }
  if (a.kind === "text") {
    drawRotated(ctx, a.rotation || 0, x, y, w, h, () => {
      ctx.fillStyle = a.color;
      ctx.font = `${a.italic ? "italic " : ""}${a.bold ? 700 : 400} ${a.fontSize}px Inter, system-ui, sans-serif`;
      ctx.textBaseline = "top";
      ctx.textAlign =
        a.align === "center"
          ? "center"
          : a.align === "right"
          ? "right"
          : "left";
      const lineHeight = a.fontSize * 1.25;
      const lines = wrapLines(ctx, a.text, w - 8);
      const tx =
        a.align === "center"
          ? x + w / 2
          : a.align === "right"
          ? x + w - 4
          : x + 4;
      lines.forEach((ln, i) => ctx.fillText(ln, tx, y + 4 + i * lineHeight));
    });
    return;
  }
  if (a.kind === "sticky") {
    const cx = x + w / 2;
    const cy = y + h / 2;
    const tilt = a.tilt ?? 0;
    ctx.save();
    if (tilt) {
      ctx.translate(cx, cy);
      ctx.rotate((tilt * Math.PI) / 180);
      ctx.translate(-cx, -cy);
    }
    if (a.shape === "diamond") {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = a.color;
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.restore();
    } else {
      ctx.fillStyle = a.color;
      roundRect(ctx, x, y, w, h, 6);
      ctx.fill();
    }
    ctx.fillStyle = isDark(a.color) ? "#f5f5f5" : "#1a1a22";
    ctx.font = `${a.italic ? "italic " : ""}${a.bold ? 700 : 500} ${a.fontSize}px Inter, system-ui, sans-serif`;
    ctx.textBaseline = "top";
    ctx.textAlign = "left";
    const pad = 14;
    const lh = a.fontSize * 1.3;
    const lines = wrapLines(ctx, a.text, w - pad * 2);
    lines.forEach((ln, i) => ctx.fillText(ln, x + pad, y + pad + i * lh));
    ctx.restore();
    return;
  }
  if (a.kind === "draw") {
    if (a.points.length < 2) return;
    const pts = a.points.map((p) => ({
      x: p.x * a.width + x,
      y: p.y * a.height + y,
    }));
    const opacity =
      a.style === "highlighter"
        ? 0.32
        : a.style === "marker"
        ? 0.9
        : a.style === "pencil"
        ? 0.75
        : 1;
    ctx.save();
    ctx.globalAlpha = opacity;
    const useRibbon =
      !!a.widths &&
      a.widths.length === a.points.length &&
      (a.style === "ink" || a.style === "marker" || !a.style);
    if (useRibbon) {
      const widthsScaled = a.widths!.map((wm) => wm * a.strokeWidth);
      const path = new Path2D(ribbonPath(pts, widthsScaled));
      ctx.fillStyle = a.stroke;
      ctx.fill(path);
    } else {
      ctx.strokeStyle = a.stroke;
      ctx.lineWidth =
        a.style === "highlighter" ? a.strokeWidth * 2.4 : a.strokeWidth;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      const path = new Path2D(smoothPath(pts));
      ctx.stroke(path);
    }
    ctx.restore();
    return;
  }
  if (a.kind === "stamp") {
    drawRotated(ctx, a.rotation || 0, x, y, w, h, () => {
      const size = Math.min(w, h) * 0.85;
      ctx.font = `${size}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", system-ui`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(a.emoji, x + w / 2, y + h / 2);
    });
    return;
  }
  // group is decorative — skip in export.
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    if (!para) {
      out.push("");
      continue;
    }
    let line = "";
    for (const ch of para) {
      const test = line + ch;
      if (ctx.measureText(test).width > maxWidth && line) {
        out.push(line);
        line = ch;
      } else {
        line = test;
      }
    }
    if (line) out.push(line);
  }
  return out;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function isDark(hex: string): boolean {
  const m = hex.match(/^#?([0-9a-f]{6})$/i);
  if (!m) return false;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 0xff;
  const g = (n >> 8) & 0xff;
  const b = n & 0xff;
  return r * 0.299 + g * 0.587 + b * 0.114 < 90;
}

function isLightBg(bg: string | null | undefined): boolean {
  if (!bg) return false;
  const m = bg.match(/^#?([0-9a-f]{6})$/i);
  if (!m) return false;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 0xff;
  const g = (n >> 8) & 0xff;
  const b = n & 0xff;
  return r * 0.299 + g * 0.587 + b * 0.114 > 160;
}
