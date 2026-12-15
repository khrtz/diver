import { useMemo, useState } from "react";
import {
  ChevronRight,
  ChevronDown,
  Lock,
  Unlock,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Type,
  StickyNote,
  Square,
  Circle,
  ArrowRight,
  Frame,
  Group,
  Layers,
  PanelRightClose,
} from "lucide-react";
import type { BoardItem, Item } from "../../../types";
import {
  type Annotation,
  type BoardMeta,
  type ObjectId,
  annId,
  imgId,
  isAnnId,
  isImgId,
  itemIdOf,
  uuidOf,
  buildHierarchy,
} from "./boardModel";
import { cn } from "../../../lib/utils";

interface Props {
  meta: BoardMeta;
  placements: BoardItem[];
  itemMap: Map<number, Item>;
  selected: Set<ObjectId>;
  onSelect: (ids: Set<ObjectId>, focus?: ObjectId) => void;
  onToggleLock: (id: ObjectId) => void;
  onToggleHidden: (id: ObjectId) => void;
  onRename: (id: ObjectId, name: string) => void;
  onClose: () => void;
}

interface Row {
  id: ObjectId;
  depth: number;
  label: string;
  icon: typeof ImageIcon;
  isContainer: boolean;
  expanded: boolean;
  hidden: boolean;
  locked: boolean;
}

/**
 * Right-side hierarchical panel — every object on the board, indented under
 * its containing group/frame. Click to select; double-click name to rename;
 * eye/lock toggles per row. Mirrors the canvas selection bidirectionally.
 */
export default function BoardLayersPanel({
  meta,
  placements,
  itemMap,
  selected,
  onSelect,
  onToggleLock,
  onToggleHidden,
  onRename,
  onClose,
}: Props) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [renaming, setRenaming] = useState<ObjectId | null>(null);

  const hier = useMemo(
    () => buildHierarchy(meta, placements),
    [meta, placements],
  );

  // zOrder from BoardItem for image rows; annotation has its own zOrder.
  const placementZ = useMemo(() => {
    const m = new Map<number, number>();
    for (const p of placements) m.set(p.itemId, p.zOrder);
    return m;
  }, [placements]);

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    const visit = (parentKey: string, depth: number) => {
      const childAnns = (hier.annIdsByParent.get(parentKey) ?? []).slice();
      const childImgs = (hier.imgIdsByParent.get(parentKey) ?? []).slice();
      // Sort by zOrder descending (top of canvas → top of list, like Figma).
      const sortedAnns = childAnns.sort(
        (a, b) =>
          (meta.annotations[uuidOf(b)]?.zOrder ?? 0) -
          (meta.annotations[uuidOf(a)]?.zOrder ?? 0),
      );
      const sortedImgs = childImgs.sort(
        (a, b) =>
          (placementZ.get(itemIdOf(b)) ?? 0) -
          (placementZ.get(itemIdOf(a)) ?? 0),
      );
      // Interleave annotations + images by zOrder.
      const all: Array<{ id: ObjectId; z: number }> = [
        ...sortedAnns.map((id) => ({
          id,
          z: meta.annotations[uuidOf(id)]?.zOrder ?? 0,
        })),
        ...sortedImgs.map((id) => ({
          id,
          z: placementZ.get(itemIdOf(id)) ?? 0,
        })),
      ].sort((a, b) => b.z - a.z);

      for (const e of all) {
        const id = e.id;
        if (isAnnId(id)) {
          const a = meta.annotations[uuidOf(id)];
          if (!a) continue;
          const isContainer = a.kind === "group" || a.kind === "frame";
          const expanded = isContainer ? !collapsed.has(a.id) : false;
          out.push({
            id,
            depth,
            label: labelForAnnotation(a),
            icon: iconForAnnotation(a),
            isContainer,
            expanded,
            hidden: !!a.hidden,
            locked: !!a.locked,
          });
          if (isContainer && expanded) visit(a.id, depth + 1);
        } else if (isImgId(id)) {
          const itemId = itemIdOf(id);
          const it = itemMap.get(itemId);
          const m = meta.imageMeta[itemId];
          out.push({
            id,
            depth,
            label:
              m?.label ||
              labelForItem(it) ||
              `画像 #${itemId}`,
            icon: ImageIcon,
            isContainer: false,
            expanded: false,
            hidden: !!m?.hidden,
            locked: !!m?.locked,
          });
        }
      }
    };
    visit("", 0);
    return out;
  }, [hier, meta, placementZ, itemMap, collapsed]);

  const toggleCollapse = (annUuid: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(annUuid)) next.delete(annUuid);
      else next.add(annUuid);
      return next;
    });
  };

  return (
    <div className="flex h-full w-full flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b border-[var(--border)] px-3 py-2">
        <Layers size={13} className="text-[var(--text-dim)]" />
        <div className="text-[12px] font-medium text-[var(--text)]">
          レイヤー
        </div>
        <span className="text-[10px] text-[var(--text-muted)]">
          {rows.length}
        </span>
        <button
          onClick={onClose}
          className="ml-auto rounded-md p-1 text-[var(--text-dim)] hover:bg-white/5 hover:text-[var(--text)]"
          title="閉じる"
        >
          <PanelRightClose size={13} />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto py-1">
        {rows.length === 0 && (
          <div className="px-3 py-6 text-center text-[11px] text-[var(--text-muted)]">
            ボードに何もありません
          </div>
        )}
        {rows.map((r) => {
          const Icon = r.icon;
          const isSelected = selected.has(r.id);
          const isRenaming = renaming === r.id;
          return (
            <div
              key={r.id}
              onClick={(e) => {
                if (isRenaming) return;
                if (e.shiftKey) {
                  const next = new Set(selected);
                  if (next.has(r.id)) next.delete(r.id);
                  else next.add(r.id);
                  onSelect(next);
                } else {
                  onSelect(new Set([r.id]), r.id);
                }
              }}
              onDoubleClick={() => setRenaming(r.id)}
              className={cn(
                "group flex h-7 cursor-pointer items-center gap-1 px-2 text-[11.5px] transition",
                isSelected
                  ? "bg-[var(--accent)]/15 text-[var(--text)]"
                  : "text-[var(--text-dim)] hover:bg-white/5 hover:text-[var(--text)]",
                r.hidden && "opacity-50",
              )}
              style={{ paddingLeft: 8 + r.depth * 12 }}
            >
              {r.isContainer ? (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleCollapse(uuidOf(r.id));
                  }}
                  className="flex h-4 w-4 items-center justify-center text-[var(--text-muted)] hover:text-[var(--text)]"
                >
                  {r.expanded ? (
                    <ChevronDown size={11} />
                  ) : (
                    <ChevronRight size={11} />
                  )}
                </button>
              ) : (
                <span className="w-4" />
              )}
              <Icon
                size={11}
                className={cn(
                  "shrink-0",
                  isSelected
                    ? "text-[var(--accent)]"
                    : "text-[var(--text-muted)]",
                )}
              />
              {isRenaming ? (
                <input
                  autoFocus
                  defaultValue={r.label}
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      onRename(r.id, e.currentTarget.value);
                      setRenaming(null);
                    } else if (e.key === "Escape") {
                      setRenaming(null);
                    }
                    e.stopPropagation();
                  }}
                  onBlur={(e) => {
                    onRename(r.id, e.currentTarget.value);
                    setRenaming(null);
                  }}
                  className="min-w-0 flex-1 rounded border border-[var(--accent)] bg-black/40 px-1 text-[11.5px] text-[var(--text)] outline-none"
                />
              ) : (
                <span className="min-w-0 flex-1 truncate">{r.label}</span>
              )}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleHidden(r.id);
                }}
                className={cn(
                  "shrink-0 rounded p-0.5 text-[var(--text-muted)] opacity-0 transition group-hover:opacity-100 hover:bg-white/10 hover:text-[var(--text)]",
                  r.hidden && "opacity-100 text-[var(--text-dim)]",
                )}
                title={r.hidden ? "表示" : "非表示"}
              >
                {r.hidden ? <EyeOff size={11} /> : <Eye size={11} />}
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleLock(r.id);
                }}
                className={cn(
                  "shrink-0 rounded p-0.5 text-[var(--text-muted)] opacity-0 transition group-hover:opacity-100 hover:bg-white/10 hover:text-[var(--text)]",
                  r.locked && "opacity-100 text-[var(--text-dim)]",
                )}
                title={r.locked ? "ロック解除" : "ロック"}
              >
                {r.locked ? <Lock size={11} /> : <Unlock size={11} />}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function labelForAnnotation(a: Annotation): string {
  switch (a.kind) {
    case "text":
      return truncate(a.text || "テキスト", 28);
    case "sticky":
      return truncate(a.text || "付箋", 28);
    case "rect":
      return a.text ? truncate(a.text, 28) : "矩形";
    case "ellipse":
      return a.text ? truncate(a.text, 28) : "楕円";
    case "arrow":
      return a.text ? truncate(a.text, 28) : "矢印";
    case "frame":
      return a.name || "フレーム";
    case "group":
      return a.name || "グループ";
    case "draw":
      return "手書き";
    case "stamp":
      return `スタンプ ${a.emoji}`;
    case "imageRef":
      return `画像リンク #${a.itemId}`;
  }
}

function iconForAnnotation(a: Annotation) {
  switch (a.kind) {
    case "text":
      return Type;
    case "sticky":
      return StickyNote;
    case "rect":
      return Square;
    case "ellipse":
      return Circle;
    case "arrow":
      return ArrowRight;
    case "frame":
      return Frame;
    case "group":
      return Group;
    case "draw":
      return ImageIcon;
    case "stamp":
      return ImageIcon;
    case "imageRef":
      return ImageIcon;
  }
}

function labelForItem(it: Item | undefined): string {
  if (!it) return "";
  const base = it.filePath.split(/[\\/]/).pop() ?? "";
  return base || (it.sourceTitle ?? "");
}

function truncate(s: string, n: number): string {
  if (s.length <= n) return s;
  return s.slice(0, n - 1) + "…";
}

void annId;
void imgId;
