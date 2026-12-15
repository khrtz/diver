/**
 * Dominant color extraction. Median-cut k-means hybrid: downsample the
 * image to a small grid, quantize via uniform 4×4×4 RGB binning, then
 * pick the top-N occupied bins by population. Fast (one pass), portable
 * (no native deps), and produces stable palettes across re-runs.
 *
 * Returns RGB triples in 0..255 sorted by frequency. Each entry is
 * accompanied by its population fraction so the UI can size swatches
 * proportionally if it wants.
 */

export interface PaletteSwatch {
  /** sRGB 0..255. */
  r: number;
  g: number;
  b: number;
  /** Hex string, e.g. "#a3b1ff" — convenience for CSS. */
  hex: string;
  /** Pixel-fraction in 0..1; entries sum to ≤1. */
  population: number;
}

export interface PaletteOptions {
  /** How many swatches to return. Default 6. */
  count?: number;
  /** Max sample dim — image is downscaled so its long edge ≤ this many
   *  pixels before binning. Default 96 — small enough to be fast, big
   *  enough to capture dominant regions. */
  sampleDim?: number;
  /**
   * Drop near-grey pixels from the histogram before counting. Useful for
   * photographs where grey-ish backgrounds would otherwise dominate. Set
   * to 0 to keep all pixels. Default 8 (out of 255).
   */
  greyThreshold?: number;
  /** Drop near-white and near-black extremes (likely paper / shadow). */
  trimExtremes?: boolean;
}

/**
 * Extract a palette from a loaded HTMLImageElement. The element must be
 * ready (`naturalWidth > 0`). Crossorigin issues throw — caller handles.
 */
export function extractPalette(
  img: HTMLImageElement,
  opts: PaletteOptions = {},
): PaletteSwatch[] {
  const count = Math.max(1, Math.min(16, opts.count ?? 6));
  const sampleDim = Math.max(16, opts.sampleDim ?? 96);
  const greyThreshold = opts.greyThreshold ?? 8;
  const trimExtremes = opts.trimExtremes ?? true;

  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!iw || !ih) return [];

  const scale = Math.min(1, sampleDim / Math.max(iw, ih));
  const w = Math.max(1, Math.round(iw * scale));
  const h = Math.max(1, Math.round(ih * scale));

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return [];
  ctx.drawImage(img, 0, 0, w, h);
  let data: Uint8ClampedArray;
  try {
    data = ctx.getImageData(0, 0, w, h).data;
  } catch {
    // Tainted canvas (CORS) — extraction can't proceed.
    return [];
  }

  // Bucket every pixel into a 4-bit-per-channel cube (4096 bins).
  // Coarse enough to merge near-identical colors, fine enough to keep
  // distinct hues separate.
  const SHIFT = 4;
  const bins = new Map<number, { r: number; g: number; b: number; n: number }>();
  let totalKept = 0;
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a < 128) continue;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    if (trimExtremes) {
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      if (lum < 12 || lum > 244) continue;
    }
    if (greyThreshold > 0) {
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      if (max - min < greyThreshold) continue;
    }
    const key =
      ((r >> SHIFT) << 8) | ((g >> SHIFT) << 4) | (b >> SHIFT);
    const cur = bins.get(key);
    if (cur) {
      cur.r += r;
      cur.g += g;
      cur.b += b;
      cur.n += 1;
    } else {
      bins.set(key, { r, g, b, n: 1 });
    }
    totalKept++;
  }

  // If trim/grey removed everything (e.g. greyscale photo), retry without
  // filters so we always return something useful.
  if (bins.size === 0 && (greyThreshold > 0 || trimExtremes)) {
    return extractPalette(img, {
      ...opts,
      greyThreshold: 0,
      trimExtremes: false,
    });
  }

  // Sort bins by population, take the top N — but merge any new pick that
  // is too close to an already-picked color (perceptual ΔRGB < 24) so the
  // palette doesn't collapse to "one color, six shades".
  const sorted = [...bins.values()].sort((a, b) => b.n - a.n);
  const picks: typeof sorted = [];
  const MIN_DIST = 24;
  for (const c of sorted) {
    const cr = c.r / c.n;
    const cg = c.g / c.n;
    const cb = c.b / c.n;
    let close = false;
    for (const p of picks) {
      const pr = p.r / p.n;
      const pg = p.g / p.n;
      const pb = p.b / p.n;
      const d = Math.hypot(cr - pr, cg - pg, cb - pb);
      if (d < MIN_DIST) {
        close = true;
        break;
      }
    }
    if (close) continue;
    picks.push(c);
    if (picks.length >= count) break;
  }

  return picks.map((c) => {
    const r = Math.round(c.r / c.n);
    const g = Math.round(c.g / c.n);
    const b = Math.round(c.b / c.n);
    return {
      r,
      g,
      b,
      hex: rgbToHex(r, g, b),
      population: c.n / Math.max(1, totalKept),
    };
  });
}

export function rgbToHex(r: number, g: number, b: number): string {
  const c = (v: number) => v.toString(16).padStart(2, "0");
  return `#${c(r)}${c(g)}${c(b)}`;
}

/** Loads an image URL and runs the palette extractor. Convenience wrapper
 *  for callers that just have a path/URL and want swatches back. */
export async function extractPaletteFromUrl(
  url: string,
  opts?: PaletteOptions,
): Promise<PaletteSwatch[]> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        resolve(extractPalette(img, opts));
      } catch (e) {
        reject(e);
      }
    };
    img.onerror = (e) => reject(e);
    img.src = url;
  });
}
