/**
 * `.diver-board` portable file format. Mirrors PureRef's `.pur` strategy —
 * one self-contained JSON file holds every placement, annotation, image
 * payload (data-URL embedded), and canvas setting. The user can email a
 * board to a collaborator and they get pixel-perfect parity without needing
 * the source images on disk.
 *
 * The file is plain JSON so it diffs cleanly in git, can be edited by hand
 * in a pinch, and survives schema additions (unknown fields are ignored).
 */
import type { BoardItem } from "../../../../types";
import { fileSrcForItem, api } from "../../../../api";
import {
  type BoardMeta,
  emptyBoardMeta,
} from "../boardModel";

const MAGIC = "diver-board";
const SCHEMA_VERSION = 1;

interface DiverBoardFile {
  magic: typeof MAGIC;
  schemaVersion: number;
  exportedAt: string;
  /** Display name copied from the source board for convenience. */
  name: string;
  meta: BoardMeta;
  /** Per-placement payload. `dataUrl` embeds the image so the file is
   *  self-contained — recipients don't need access to the user's library. */
  placements: Array<{
    itemId: number;
    x: number;
    y: number;
    width: number;
    height: number;
    rotation: number;
    zOrder: number;
    /** Filename hint (display only). */
    filename?: string;
    /** base64 data URL. Required for offline / portability. */
    dataUrl: string;
    /** Original mime so we can re-import as the right kind. */
    mime: string;
  }>;
}

interface ExportArgs {
  boardName: string;
  meta: BoardMeta;
  placements: BoardItem[];
}

/**
 * Serializes the board to a `.diver-board` JSON file and triggers a
 * download. Reads each image into a data URL — large boards can take a
 * few seconds and produce big files (megabytes), but the trade is
 * portability over compactness, same as PureRef.
 */
export async function exportBoardFile({
  boardName,
  meta,
  placements,
}: ExportArgs): Promise<void> {
  const enriched: DiverBoardFile["placements"] = await Promise.all(
    placements.map(async (p) => {
      let dataUrl = "";
      let mime = "image/png";
      try {
        const url = await fileSrcForItem(p.itemId, "file");
        const res = await fetch(url);
        const blob = await res.blob();
        mime = blob.type || mime;
        dataUrl = await blobToDataUrl(blob);
      } catch (e) {
        console.error("export-board: failed to read image", p.itemId, e);
      }
      return {
        itemId: p.itemId,
        x: p.x,
        y: p.y,
        width: p.width,
        height: p.height,
        rotation: p.rotation,
        zOrder: p.zOrder,
        dataUrl,
        mime,
      };
    }),
  );
  const file: DiverBoardFile = {
    magic: MAGIC,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    name: boardName,
    meta,
    placements: enriched,
  };
  const json = JSON.stringify(file, null, 2);
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${sanitizeFilename(boardName)}.diver-board`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

interface ImportResult {
  meta: BoardMeta;
  /** New placements to insert into the destination board, with freshly
   *  imported itemId values. Placement keeps original geometry. */
  placements: BoardItem[];
}

interface ImportArgs {
  /** Board to import INTO. The caller should clear that board first if
   *  they want a clean replacement, or leave existing content to merge. */
  boardId: number;
  /** Active session id used by the import API. */
  sessionId: string;
  /** Raw `.diver-board` JSON text. */
  fileText: string;
}

/**
 * Parses a `.diver-board` file and re-imports every embedded image via
 * `api.importBytes`, which deduplicates against the user's existing
 * library by hash. Returns a placement list keyed to the freshly known
 * itemIds, ready for `api.addItemToBoard`.
 *
 * Throws on a magic / schema mismatch so we don't silently corrupt the
 * user's board.
 */
export async function importBoardFile({
  boardId,
  sessionId,
  fileText,
}: ImportArgs): Promise<ImportResult> {
  const parsed = JSON.parse(fileText) as Partial<DiverBoardFile>;
  if (parsed.magic !== MAGIC) {
    throw new Error(`Not a .diver-board file (magic: ${parsed.magic})`);
  }
  if ((parsed.schemaVersion ?? 0) > SCHEMA_VERSION) {
    throw new Error(
      `Schema version ${parsed.schemaVersion} is newer than supported (${SCHEMA_VERSION})`,
    );
  }
  const meta = (parsed.meta ?? emptyBoardMeta()) as BoardMeta;
  const placements: BoardItem[] = [];
  for (const p of parsed.placements ?? []) {
    if (!p.dataUrl) continue;
    try {
      const bytes = await dataUrlToBytes(p.dataUrl);
      const summary = await api.importBytes(
        sessionId,
        Array.from(bytes),
        p.filename ?? `imported-${p.itemId}`,
      );
      placements.push({
        boardId,
        itemId: summary.itemId,
        x: p.x,
        y: p.y,
        width: p.width,
        height: p.height,
        rotation: p.rotation ?? 0,
        zOrder: p.zOrder,
      });
    } catch (e) {
      console.error("import-board: failed to import payload", e);
    }
  }
  return { meta, placements };
}

// ---------------------------------------------------------------- helpers

function blobToDataUrl(b: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = reject;
    r.readAsDataURL(b);
  });
}

// A board file comes from someone else. Only inline base64 images and
// videos are read, and they are decoded here instead of passed to fetch(),
// which would also load asset or web URLs written into the file.
async function dataUrlToBytes(dataUrl: string): Promise<Uint8Array> {
  const m = /^data:(image|video)\/[a-z0-9.+-]+;base64,([a-z0-9+/=\s]*)$/i.exec(dataUrl);
  if (!m) throw new Error("unsupported board payload");
  const bin = atob(m[2].replace(/\s+/g, ""));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function sanitizeFilename(s: string): string {
  return (
    s
      .replace(/[\\/:*?"<>|]+/g, "_")
      .replace(/\s+/g, "-")
      .trim() || "board"
  );
}
