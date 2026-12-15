import { useCallback, useEffect, useRef, useState } from "react";
import {
  type BoardMeta,
  type Annotation,
  type ImageMeta,
  loadBoardMeta,
  saveBoardMeta,
  emptyBoardMeta,
} from "./boardModel";
import {
  deleteAnnotationsInDb,
  loadOrMigrateBoardMeta,
  syncAnnotationsToDb,
  syncImageMetaToDb,
  syncSettingsToDb,
} from "./boardMetaDb";
import { boardOps } from "./boardOps";

/**
 * Per-board annotations + image metadata. Reads from SQLite on mount
 * (with a one-shot migration from the legacy localStorage payload), and
 * mirrors every mutation back to SQLite so collab phase 2's ops log has
 * a coherent rowset to diff against. localStorage stays as a backup so
 * users on older builds don't lose work — we only stop reading from it
 * once the DB has any rows.
 *
 * DB writes are deliberately fire-and-forget (`void`) — failures don't
 * block UI, but they do log. The 200ms localStorage write remains as a
 * second-tier safety net.
 */
export function useBoardMeta(boardId: number) {
  const [meta, setMeta] = useState<BoardMeta>(() => loadBoardMeta(boardId));
  const dirty = useRef(false);
  const saveTimer = useRef<number | null>(null);

  // Load on mount / boardId change. We optimistically display the
  // localStorage state instantly while the DB load completes; the DB
  // result then replaces it. For users who've never written to the DB
  // yet, the migration step will populate the DB from localStorage so
  // the optimistic display matches reality.
  useEffect(() => {
    let alive = true;
    setMeta(loadBoardMeta(boardId));
    dirty.current = false;
    void (async () => {
      const fromDb = await loadOrMigrateBoardMeta(boardId);
      if (alive) {
        setMeta(fromDb);
        dirty.current = false;
      }
    })();
    return () => {
      alive = false;
    };
  }, [boardId]);

  // localStorage debounced save — second-tier safety net, kept until the
  // DB migration is universal.
  useEffect(() => {
    if (!dirty.current) return;
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      saveBoardMeta(boardId, meta);
      saveTimer.current = null;
    }, 200);
    return () => {
      if (saveTimer.current) {
        window.clearTimeout(saveTimer.current);
        saveTimer.current = null;
      }
    };
  }, [meta, boardId]);

  const metaRef = useRef(meta);
  useEffect(() => {
    metaRef.current = meta;
  }, [meta]);

  useEffect(() => {
    return () => {
      if (saveTimer.current) {
        window.clearTimeout(saveTimer.current);
        saveTimer.current = null;
      }
      if (dirty.current) saveBoardMeta(boardId, metaRef.current);
    };
  }, [boardId]);

  const updateMeta = useCallback(
    (mut: (prev: BoardMeta) => BoardMeta) => {
      dirty.current = true;
      setMeta((prev) => mut(prev));
    },
    [],
  );

  const upsertAnnotation = useCallback(
    (a: Annotation) => {
      updateMeta((prev) => ({
        ...prev,
        annotations: { ...prev.annotations, [a.id]: a },
      }));
      void syncAnnotationsToDb(boardId, [a]);
      boardOps.annotationUpsert(boardId, a);
    },
    [updateMeta, boardId],
  );

  const upsertAnnotationsBulk = useCallback(
    (list: Annotation[]) => {
      if (list.length === 0) return;
      updateMeta((prev) => {
        const next = { ...prev.annotations };
        for (const a of list) next[a.id] = a;
        return { ...prev, annotations: next };
      });
      void syncAnnotationsToDb(boardId, list);
      for (const a of list) boardOps.annotationUpsert(boardId, a);
    },
    [updateMeta, boardId],
  );

  const removeAnnotations = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      updateMeta((prev) => {
        const next = { ...prev.annotations };
        for (const id of ids) delete next[id];
        return { ...prev, annotations: next };
      });
      void deleteAnnotationsInDb(boardId, ids);
      for (const id of ids) boardOps.annotationDelete(boardId, id);
    },
    [updateMeta, boardId],
  );

  const setImageMeta = useCallback(
    (itemId: number, patch: Partial<ImageMeta>) => {
      let merged: ImageMeta = { parentId: null };
      updateMeta((prev) => {
        const cur = prev.imageMeta[itemId] ?? { parentId: null };
        merged = { ...cur, ...patch };
        return {
          ...prev,
          imageMeta: { ...prev.imageMeta, [itemId]: merged },
        };
      });
      void syncImageMetaToDb(boardId, itemId, merged);
      boardOps.imageMetaUpsert(boardId, itemId, merged);
    },
    [updateMeta, boardId],
  );

  const setImageMetaBulk = useCallback(
    (entries: Array<[number, Partial<ImageMeta>]>) => {
      if (entries.length === 0) return;
      const mergedById = new Map<number, ImageMeta>();
      updateMeta((prev) => {
        const next = { ...prev.imageMeta };
        for (const [id, patch] of entries) {
          const cur = next[id] ?? { parentId: null };
          const merged: ImageMeta = { ...cur, ...patch };
          next[id] = merged;
          mergedById.set(id, merged);
        }
        return { ...prev, imageMeta: next };
      });
      for (const [id, m] of mergedById) {
        void syncImageMetaToDb(boardId, id, m);
        boardOps.imageMetaUpsert(boardId, id, m);
      }
    },
    [updateMeta, boardId],
  );

  const replaceMeta = useCallback(
    (next: BoardMeta) => {
      dirty.current = true;
      setMeta(next);
      // Mirror everything to DB on whole-meta replace (used by undo/redo
      // and `.diver-board` import). Settings + each annotation + each
      // image meta row — fire-and-forget.
      void syncSettingsToDb(boardId, next);
      void syncAnnotationsToDb(boardId, Object.values(next.annotations));
      for (const [k, m] of Object.entries(next.imageMeta)) {
        void syncImageMetaToDb(boardId, parseInt(k, 10), m);
      }
    },
    [boardId],
  );

  const setBgColor = useCallback(
    (c: string | null) => {
      updateMeta((prev) => {
        const next = { ...prev, bgColor: c };
        void syncSettingsToDb(boardId, next);
        boardOps.settingsUpsert(boardId, next);
        return next;
      });
    },
    [updateMeta, boardId],
  );

  const setShowGrid = useCallback(
    (v: boolean) => {
      updateMeta((prev) => {
        const next = { ...prev, showGrid: v };
        void syncSettingsToDb(boardId, next);
        boardOps.settingsUpsert(boardId, next);
        return next;
      });
    },
    [updateMeta, boardId],
  );
  const setGridSize = useCallback(
    (v: number) => {
      updateMeta((prev) => {
        const next = { ...prev, gridSize: Math.max(4, v) };
        void syncSettingsToDb(boardId, next);
        boardOps.settingsUpsert(boardId, next);
        return next;
      });
    },
    [updateMeta, boardId],
  );
  const setSnapToGrid = useCallback(
    (v: boolean) => {
      updateMeta((prev) => {
        const next = { ...prev, snapToGrid: v };
        void syncSettingsToDb(boardId, next);
        boardOps.settingsUpsert(boardId, next);
        return next;
      });
    },
    [updateMeta, boardId],
  );

  const reset = useCallback(() => {
    dirty.current = true;
    setMeta(emptyBoardMeta());
  }, []);

  return {
    meta,
    upsertAnnotation,
    upsertAnnotationsBulk,
    removeAnnotations,
    setImageMeta,
    setImageMetaBulk,
    replaceMeta,
    setBgColor,
    setShowGrid,
    setGridSize,
    setSnapToGrid,
    reset,
  };
}
