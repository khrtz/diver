import { useRef, useState } from "react";
import type { BoardItem } from "../../../../types";
import type { BoardMeta } from "../boardModel";
import { api } from "../../../../api";

interface Snapshot {
  placements: BoardItem[];
  meta: BoardMeta;
  ts: number;
}

interface Args {
  /** Live placements list — read at push time. */
  placements: BoardItem[];
  /** Live meta — read at push time. */
  meta: BoardMeta;
  /** Apply a placements list back to the board (also persists to backend). */
  onPlacementsChange: (next: BoardItem[]) => void;
  /** Replace meta wholesale (used for undo/redo). */
  replaceMeta: (next: BoardMeta) => void;
}

const HISTORY_LIMIT = 60;
const COALESCE_MS = 350;

/**
 * Snapshot-based undo/redo. Each command (drag, create, group, etc.) calls
 * `push()` BEFORE mutating; `undo()` rewinds, `redo()` re-applies. Coalesces
 * rapid pushes within COALESCE_MS so a burst of similar edits collapses to
 * a single user-perceptible step (e.g. arrow-key nudges).
 *
 * The hook owns its stacks via refs so the React tree only re-renders when
 * the can-undo/can-redo flags flip — pushes during a drag don't tax React.
 */
export function useBoardHistory({
  placements,
  meta,
  onPlacementsChange,
  replaceMeta,
}: Args) {
  const undoStack = useRef<Snapshot[]>([]);
  const redoStack = useRef<Snapshot[]>([]);
  const lastPushAt = useRef(0);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  const refreshFlags = () => {
    setCanUndo(undoStack.current.length > 0);
    setCanRedo(redoStack.current.length > 0);
  };

  const cloneSnap = (): Snapshot => ({
    placements: placements.map((p) => ({ ...p })),
    meta: JSON.parse(JSON.stringify(meta)) as BoardMeta,
    ts: Date.now(),
  });

  /** Push current state. `force=true` bypasses coalescing — call before
   *  any single-shot command (drag start, delete, group, etc.). */
  const push = (force = false) => {
    const now = Date.now();
    if (!force && now - lastPushAt.current < COALESCE_MS) return;
    lastPushAt.current = now;
    undoStack.current.push(cloneSnap());
    if (undoStack.current.length > HISTORY_LIMIT) undoStack.current.shift();
    redoStack.current.length = 0;
    refreshFlags();
  };

  const apply = (snap: Snapshot) => {
    onPlacementsChange(snap.placements);
    replaceMeta(snap.meta);
    // Persist placement diffs to backend so a reload sees the rewound state.
    for (const p of snap.placements) {
      void api.updateBoardItem({
        boardId: p.boardId,
        itemId: p.itemId,
        x: p.x,
        y: p.y,
        width: p.width,
        height: p.height,
        rotation: p.rotation,
        zOrder: p.zOrder,
      });
    }
  };

  const undo = () => {
    const snap = undoStack.current.pop();
    if (!snap) return;
    redoStack.current.push(cloneSnap());
    apply(snap);
    refreshFlags();
  };

  const redo = () => {
    const snap = redoStack.current.pop();
    if (!snap) return;
    undoStack.current.push(cloneSnap());
    apply(snap);
    refreshFlags();
  };

  return { push, undo, redo, canUndo, canRedo };
}
