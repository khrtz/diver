import { useEffect, useMemo, useRef, useState } from "react";
import type { BoardItem } from "../../../../types";
import {
  type BoardMeta,
  type ObjectId,
  annId,
  buildHierarchy,
  descendantsOf,
  isAnnId,
  isImgId,
  itemIdOf,
  uuidOf,
} from "../boardModel";
import { useStore } from "../../../../store";

interface Args {
  meta: BoardMeta;
  placements: BoardItem[];
}

/**
 * Selection plumbing — owns the `Set<ObjectId>` and the helpers that walk
 * the group/frame hierarchy: top-ancestor resolution (so clicking a child
 * selects the wrapping group, Figma-style), inherited lock/hide flags, and
 * descendant expansion (so dragging a group moves every leaf inside it).
 *
 * Also keeps the global app store in sync — when a single image is in the
 * selection, that item becomes the "selected" item so DetailPanel and
 * Lightbox can react.
 */
export function useBoardSelection({ meta, placements }: Args) {
  const [selected, setSelected] = useState<Set<ObjectId>>(new Set());

  // Mirror the most recently picked image into the global store so the
  // detail panel + lightbox can show its EXIF / source / etc.
  const lastPicked = useRef<number | null>(null);
  useEffect(() => {
    const ids = Array.from(selected).filter(isImgId);
    const next = ids.length === 0 ? null : itemIdOf(ids[ids.length - 1]);
    if (next === lastPicked.current) return;
    lastPicked.current = next;
    void useStore.getState().select(next);
  }, [selected]);

  const hier = useMemo(
    () => buildHierarchy(meta, placements),
    [meta, placements],
  );

  /** Walks up parentId until it hits a top-level object. Click-on-child
   *  resolves to the wrapping group/frame so selection feels intentional. */
  const topAncestor = (id: ObjectId): ObjectId => {
    const visited = new Set<ObjectId>();
    let cur = id;
    while (true) {
      if (visited.has(cur)) return cur;
      visited.add(cur);
      let parentId: string | null = null;
      if (isImgId(cur)) {
        parentId = meta.imageMeta[itemIdOf(cur)]?.parentId ?? null;
      } else {
        const a = meta.annotations[uuidOf(cur)];
        parentId = a?.parentId ?? null;
      }
      if (!parentId) return cur;
      cur = annId(parentId);
    }
  };

  /** True if this id OR any ancestor is hidden. */
  const isHidden = (id: ObjectId): boolean => {
    let cur = id;
    const visited = new Set<ObjectId>();
    while (true) {
      if (visited.has(cur)) return false;
      visited.add(cur);
      if (isImgId(cur)) {
        const m = meta.imageMeta[itemIdOf(cur)];
        if (m?.hidden) return true;
        if (!m?.parentId) return false;
        cur = annId(m.parentId);
      } else {
        const a = meta.annotations[uuidOf(cur)];
        if (!a) return false;
        if (a.hidden) return true;
        if (!a.parentId) return false;
        cur = annId(a.parentId);
      }
    }
  };

  /** Same shape as isHidden but for the locked flag. */
  const isLocked = (id: ObjectId): boolean => {
    let cur = id;
    const visited = new Set<ObjectId>();
    while (true) {
      if (visited.has(cur)) return false;
      visited.add(cur);
      if (isImgId(cur)) {
        const m = meta.imageMeta[itemIdOf(cur)];
        if (m?.locked) return true;
        if (!m?.parentId) return false;
        cur = annId(m.parentId);
      } else {
        const a = meta.annotations[uuidOf(cur)];
        if (!a) return false;
        if (a.locked) return true;
        if (!a.parentId) return false;
        cur = annId(a.parentId);
      }
    }
  };

  /** Expands a selection set to include every descendant of any group/frame
   *  in it. Used at drag time so a group drag carries its children. */
  const expandToDescendants = (sel: Set<ObjectId>): Set<ObjectId> => {
    const out = new Set<ObjectId>();
    for (const id of sel) {
      const d = descendantsOf(
        id,
        meta,
        hier.imgIdsByParent,
        hier.annIdsByParent,
      );
      for (const x of d) out.add(x);
    }
    return out;
  };

  const selectionLocked = useMemo(() => {
    if (selected.size === 0) return false;
    return Array.from(selected).every((id) => isLocked(id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, meta]);
  const selectionHidden = useMemo(() => {
    if (selected.size === 0) return false;
    return Array.from(selected).every((id) => isHidden(id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, meta]);

  // Re-export everything BoardCanvas needs — kept minimal so the hook
  // doesn't accidentally become a god-object.
  return {
    selected,
    setSelected,
    topAncestor,
    isHidden,
    isLocked,
    expandToDescendants,
    hier,
    selectionLocked,
    selectionHidden,
  };
}

export { isAnnId, isImgId };
