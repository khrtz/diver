/**
 * SQLite-backed BoardMeta sync. Bridges the Annotation/ImageMeta types
 * the front-end uses with the row-shaped tables the Rust side stores.
 *
 * - Annotations are JSON-encoded into a `payload` blob; the row also
 *   carries kind + parentId + zOrder as columns so the DB can ORDER BY
 *   and filter without parsing JSON.
 * - ImageMeta keeps each scalar field as its own column so trivial
 *   updates don't rewrite a blob.
 * - Settings is a single row per board.
 *
 * The hook calls `loadFromDb(boardId)` on mount; if the DB has nothing
 * for that board we one-shot migrate any pre-existing localStorage data
 * into SQLite. After that, every mutation is mirrored to the DB.
 */
import { api } from "../../../api";
import {
  type Annotation,
  type BoardMeta,
  type ImageMeta,
  emptyBoardMeta,
  loadBoardMeta,
} from "./boardModel";

export async function loadBoardMetaFromDb(boardId: number): Promise<{
  meta: BoardMeta;
  hadDbData: boolean;
}> {
  const snap = await api.getBoardMeta(boardId);
  const annotations: Record<string, Annotation> = {};
  for (const r of snap.annotations) {
    try {
      const parsed = JSON.parse(r.payload) as Annotation;
      annotations[r.annId] = parsed;
    } catch (e) {
      console.error("annotation payload parse failed", r.annId, e);
    }
  }
  const imageMeta: Record<number, ImageMeta> = {};
  for (const r of snap.imageMeta) {
    imageMeta[r.itemId] = {
      parentId: r.parentId,
      locked: r.locked || undefined,
      hidden: r.hidden || undefined,
      label: r.label ?? undefined,
      borderColor: r.borderColor ?? undefined,
      crop: r.crop ? safeParseCrop(r.crop) : undefined,
    };
  }
  const meta: BoardMeta = {
    version: 1,
    annotations,
    imageMeta,
    bgColor: snap.settings.bgColor,
    showGrid: snap.settings.showGrid,
    gridSize: snap.settings.gridSize,
    snapToGrid: snap.settings.snapToGrid,
  };
  const hadDbData =
    snap.annotations.length > 0 ||
    snap.imageMeta.length > 0 ||
    snap.settings.version > 1 ||
    snap.settings.bgColor != null ||
    snap.settings.showGrid;
  return { meta, hadDbData };
}

function safeParseCrop(s: string): ImageMeta["crop"] | undefined {
  try {
    const v = JSON.parse(s);
    if (
      v &&
      typeof v.x === "number" &&
      typeof v.y === "number" &&
      typeof v.w === "number" &&
      typeof v.h === "number"
    ) {
      return v;
    }
  } catch {}
  return undefined;
}

/**
 * Loads from DB, then if empty, performs the one-time localStorage →
 * DB migration so existing users don't lose their boards. The localStorage
 * row stays in place as a backup until we're sure no one's still on an
 * old version.
 */
export async function loadOrMigrateBoardMeta(
  boardId: number,
): Promise<BoardMeta> {
  try {
    const { meta, hadDbData } = await loadBoardMetaFromDb(boardId);
    if (hadDbData) return meta;
    // DB empty — try migrating from localStorage.
    const ls = loadBoardMeta(boardId);
    if (
      Object.keys(ls.annotations).length === 0 &&
      Object.keys(ls.imageMeta).length === 0 &&
      ls.bgColor == null &&
      !ls.showGrid
    ) {
      return meta;
    }
    await saveFullMetaToDb(boardId, ls);
    return ls;
  } catch (e) {
    // Backend not ready / Tauri offline — fall back to localStorage so
    // the board still loads.
    console.error("loadOrMigrateBoardMeta failed", e);
    return loadBoardMeta(boardId);
  }
}

async function saveFullMetaToDb(
  boardId: number,
  meta: BoardMeta,
): Promise<void> {
  const now = new Date().toISOString();
  await api.upsertBoardSettings({
    boardId,
    bgColor: meta.bgColor ?? null,
    showGrid: !!meta.showGrid,
    gridSize: meta.gridSize ?? 32,
    snapToGrid: !!meta.snapToGrid,
    updatedAt: now,
    version: 1,
  });
  const annRows = Object.values(meta.annotations).map((a) => ({
    boardId,
    annId: a.id,
    kind: a.kind,
    parentId: a.parentId,
    zOrder: a.zOrder,
    payload: JSON.stringify(a),
    updatedAt: now,
    version: 1,
  }));
  if (annRows.length > 0) {
    await api.upsertBoardAnnotationsBulk({ annotations: annRows });
  }
  for (const [k, m] of Object.entries(meta.imageMeta)) {
    await api.upsertBoardImageMeta({
      meta: {
        boardId,
        itemId: parseInt(k, 10),
        parentId: m.parentId,
        locked: !!m.locked,
        hidden: !!m.hidden,
        label: m.label ?? null,
        borderColor: m.borderColor ?? null,
        crop: m.crop ? JSON.stringify(m.crop) : null,
        updatedAt: now,
        version: 1,
      },
    });
  }
}

export async function syncSettingsToDb(
  boardId: number,
  meta: BoardMeta,
): Promise<void> {
  await api.upsertBoardSettings({
    boardId,
    bgColor: meta.bgColor ?? null,
    showGrid: !!meta.showGrid,
    gridSize: meta.gridSize ?? 32,
    snapToGrid: !!meta.snapToGrid,
    updatedAt: new Date().toISOString(),
    version: 1,
  });
}

export async function syncAnnotationsToDb(
  boardId: number,
  annotations: Annotation[],
): Promise<void> {
  if (annotations.length === 0) return;
  const now = new Date().toISOString();
  await api.upsertBoardAnnotationsBulk({
    annotations: annotations.map((a) => ({
      boardId,
      annId: a.id,
      kind: a.kind,
      parentId: a.parentId,
      zOrder: a.zOrder,
      payload: JSON.stringify(a),
      updatedAt: now,
      version: 1,
    })),
  });
}

export async function deleteAnnotationsInDb(
  boardId: number,
  ids: string[],
): Promise<void> {
  for (const id of ids) {
    await api.deleteBoardAnnotation(boardId, id);
  }
}

export async function syncImageMetaToDb(
  boardId: number,
  itemId: number,
  m: ImageMeta,
): Promise<void> {
  await api.upsertBoardImageMeta({
    meta: {
      boardId,
      itemId,
      parentId: m.parentId,
      locked: !!m.locked,
      hidden: !!m.hidden,
      label: m.label ?? null,
      borderColor: m.borderColor ?? null,
      crop: m.crop ? JSON.stringify(m.crop) : null,
      updatedAt: new Date().toISOString(),
      version: 1,
    },
  });
}

void emptyBoardMeta;
