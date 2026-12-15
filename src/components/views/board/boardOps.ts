/**
 * Append-only ops log emitter. Every mutation that touches a board's
 * persisted state also writes an op describing the change, keyed by a
 * lamport-style monotonic counter so collab phase 3+ can replay/sync
 * them across devices and resolve conflicts deterministically.
 *
 * For the single-device MVP the ops are written but never read back —
 * they're scaffolding for the collab work, not load-bearing yet. The
 * cost is one extra row per mutation, which SQLite handles in <1ms.
 */
import { api } from "../../../api";
import type { Annotation, BoardMeta, ImageMeta } from "./boardModel";

const ACTOR_KEY = "imagebox.boardActorId.v1";
const LAMPORT_KEY = "imagebox.boardLamport.v1";

function getActorId(): string {
  let id = localStorage.getItem(ACTOR_KEY);
  if (!id) {
    id = `actor-${Date.now().toString(36)}-${Math.random()
      .toString(36)
      .slice(2, 10)}`;
    localStorage.setItem(ACTOR_KEY, id);
  }
  return id;
}

function nextLamport(): number {
  const raw = parseInt(localStorage.getItem(LAMPORT_KEY) ?? "0", 10);
  const next = (Number.isFinite(raw) ? raw : 0) + 1;
  localStorage.setItem(LAMPORT_KEY, String(next));
  return next;
}

function newOpId(): string {
  return `op-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 10)}`;
}

interface BaseEnvelope {
  boardId: number;
  objectId: string;
  opType: string;
  patch: unknown;
}

async function emit(env: BaseEnvelope): Promise<void> {
  try {
    await api.appendBoardOp({
      opId: newOpId(),
      boardId: env.boardId,
      actorId: getActorId(),
      seq: nextLamport(),
      lamport: nextLamport(),
      objectId: env.objectId,
      opType: env.opType,
      patch: JSON.stringify(env.patch),
      createdAt: new Date().toISOString(),
    });
  } catch (e) {
    // Phase-3 sync isn't live yet; if the DB write fails we lose this op
    // but the meta tables still hold the canonical state, so rendering
    // never breaks. Just log loudly.
    console.error("emit board op failed", env.opType, e);
  }
}

export const boardOps = {
  annotationUpsert(boardId: number, a: Annotation): void {
    void emit({
      boardId,
      objectId: `ann:${a.id}`,
      opType: "annotation.upsert",
      patch: a,
    });
  },
  annotationDelete(boardId: number, annId: string): void {
    void emit({
      boardId,
      objectId: `ann:${annId}`,
      opType: "annotation.delete",
      patch: { annId },
    });
  },
  imageMetaUpsert(boardId: number, itemId: number, m: ImageMeta): void {
    void emit({
      boardId,
      objectId: `img:${itemId}`,
      opType: "imageMeta.upsert",
      patch: m,
    });
  },
  settingsUpsert(boardId: number, s: BoardMeta): void {
    void emit({
      boardId,
      objectId: `settings:${boardId}`,
      opType: "settings.upsert",
      patch: {
        bgColor: s.bgColor ?? null,
        showGrid: !!s.showGrid,
        gridSize: s.gridSize ?? 32,
        snapToGrid: !!s.snapToGrid,
      },
    });
  },
};
