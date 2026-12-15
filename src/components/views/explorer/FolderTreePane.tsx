import { useEffect, useMemo, useState } from "react";
import {
  ChevronRight,
  ChevronDown,
  Folder as FolderIcon,
  FolderOpen,
  Library as LibraryIcon,
} from "lucide-react";
import type { Folder, Library } from "../../../types";
import { cn } from "../../../lib/utils";

interface Props {
  libraries: Library[];
  activeLibraryId: number | null;
  folders: Folder[];
  /** Currently shown folder (null = library root). */
  currentFolderId: number | null;
  /** Currently shown library (null = "all"). */
  currentLibraryId: number | null;
  onSelectLibrary: (id: number) => void;
  onSelectFolder: (id: number) => void;
}

interface TreeNode {
  folder: Folder;
  children: TreeNode[];
}

function buildTree(folders: Folder[], libraryId: number | null): TreeNode[] {
  const inLib = libraryId == null
    ? folders
    : folders.filter((f) => f.libraryId === libraryId);
  const byId = new Map<number, TreeNode>();
  for (const f of inLib) byId.set(f.id, { folder: f, children: [] });
  const roots: TreeNode[] = [];
  for (const node of byId.values()) {
    const pid = node.folder.parentId;
    if (pid != null && byId.has(pid)) byId.get(pid)!.children.push(node);
    else roots.push(node);
  }
  const sortRec = (ns: TreeNode[]) => {
    ns.sort((a, b) => a.folder.name.localeCompare(b.folder.name));
    for (const n of ns) sortRec(n.children);
  };
  sortRec(roots);
  return roots;
}

/** Compute the chain of ancestors of `folderId` so the tree auto-expands
 *  the path to the current location. */
function ancestorIds(folders: Folder[], id: number | null): Set<number> {
  const out = new Set<number>();
  if (id == null) return out;
  const byId = new Map(folders.map((f) => [f.id, f]));
  let cur = byId.get(id);
  while (cur) {
    out.add(cur.id);
    if (cur.parentId != null) cur = byId.get(cur.parentId);
    else cur = undefined;
  }
  return out;
}

/** Resizable left tree pane shown inside ExplorerView. Mirrors the sidebar
 *  conceptually but is dedicated to the Explorer experience: persistent
 *  expansion state, auto-expand on navigation, prominent active row. */
export default function FolderTreePane({
  libraries,
  activeLibraryId,
  folders,
  currentFolderId,
  currentLibraryId,
  onSelectLibrary,
  onSelectFolder,
}: Props) {
  const [expanded, setExpanded] = useState<Set<number>>(() => new Set());

  // Auto-expand the chain to the current folder so users always see where
  // they are in the tree.
  useEffect(() => {
    if (currentFolderId == null) return;
    setExpanded((prev) => {
      const next = new Set(prev);
      for (const id of ancestorIds(folders, currentFolderId)) next.add(id);
      return next;
    });
  }, [currentFolderId, folders]);

  const lib = libraries.find((l) => l.id === currentLibraryId) ?? null;
  const tree = useMemo(
    () => buildTree(folders, currentLibraryId),
    [folders, currentLibraryId],
  );

  const toggle = (id: number) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <aside className="flex w-56 shrink-0 flex-col overflow-hidden border-r border-[var(--border)] bg-[var(--bg-1)]/40">
      <div className="border-b border-[var(--border)] px-3 py-2">
        <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--text-muted)]">
          階層
        </div>
      </div>
      <div className="flex-1 overflow-y-auto py-1.5 text-[12px]">
        {/* Libraries (cross-library navigation). Hide when there's only one. */}
        {libraries.length > 1 &&
          libraries.map((l) => (
            <Row
              key={`lib-${l.id}`}
              indent={0}
              icon={<LibraryIcon size={12} className="text-sky-300/80" />}
              label={l.name}
              active={currentFolderId == null && currentLibraryId === l.id}
              isLibrary
              onClick={() => onSelectLibrary(l.id)}
            />
          ))}
        {libraries.length <= 1 && lib && (
          <Row
            indent={0}
            icon={<LibraryIcon size={12} className="text-sky-300/80" />}
            label={lib.name}
            active={currentFolderId == null}
            isLibrary
            onClick={() => onSelectLibrary(lib.id)}
          />
        )}

        {/* Folder tree */}
        {tree.map((n) => (
          <Branch
            key={n.folder.id}
            node={n}
            depth={1}
            expanded={expanded}
            currentFolderId={currentFolderId}
            onToggle={toggle}
            onSelect={onSelectFolder}
          />
        ))}

        {tree.length === 0 && (
          <div className="px-3 py-2 text-[11px] text-[var(--text-dim)]/70">
            フォルダなし
          </div>
        )}
      </div>
      {activeLibraryId != null && currentLibraryId !== activeLibraryId && (
        <div className="border-t border-[var(--border)] px-3 py-2 text-[9.5px] leading-relaxed text-[var(--text-muted)]">
          別のライブラリを表示中
        </div>
      )}
    </aside>
  );
}

function Branch({
  node,
  depth,
  expanded,
  currentFolderId,
  onToggle,
  onSelect,
}: {
  node: TreeNode;
  depth: number;
  expanded: Set<number>;
  currentFolderId: number | null;
  onToggle: (id: number) => void;
  onSelect: (id: number) => void;
}) {
  const isOpen = expanded.has(node.folder.id);
  const isActive = currentFolderId === node.folder.id;
  const hasChildren = node.children.length > 0;
  return (
    <>
      <Row
        indent={depth}
        icon={
          isOpen && hasChildren ? (
            <FolderOpen size={12} className="text-[var(--accent)]/80" />
          ) : (
            <FolderIcon size={12} className="text-[var(--text-dim)]" />
          )
        }
        label={node.folder.name}
        active={isActive}
        chevron={
          hasChildren ? (
            isOpen ? (
              <ChevronDown size={11} />
            ) : (
              <ChevronRight size={11} />
            )
          ) : null
        }
        count={node.folder.itemCount}
        onChevronClick={hasChildren ? () => onToggle(node.folder.id) : undefined}
        onClick={() => {
          // Click on the row itself selects (and lazily auto-expands).
          if (hasChildren && !isOpen) onToggle(node.folder.id);
          onSelect(node.folder.id);
        }}
      />
      {isOpen &&
        node.children.map((c) => (
          <Branch
            key={c.folder.id}
            node={c}
            depth={depth + 1}
            expanded={expanded}
            currentFolderId={currentFolderId}
            onToggle={onToggle}
            onSelect={onSelect}
          />
        ))}
    </>
  );
}

function Row({
  indent,
  icon,
  label,
  active,
  count,
  chevron,
  onChevronClick,
  onClick,
  isLibrary,
}: {
  indent: number;
  icon: React.ReactNode;
  label: string;
  active: boolean;
  count?: number;
  chevron?: React.ReactNode;
  onChevronClick?: () => void;
  onClick: () => void;
  isLibrary?: boolean;
}) {
  return (
    <div
      onClick={onClick}
      className={cn(
        "group flex cursor-pointer items-center gap-1 px-1.5 py-[3px] transition",
        active
          ? "bg-[var(--accent)]/15 text-white"
          : "text-[var(--text-dim)] hover:bg-white/[0.04] hover:text-white",
        isLibrary && "font-medium",
      )}
      style={{ paddingLeft: 6 + indent * 12 }}
    >
      {chevron ? (
        <button
          onClick={(e) => {
            e.stopPropagation();
            onChevronClick?.();
          }}
          className="grid size-4 shrink-0 place-items-center rounded text-[var(--text-muted)] hover:bg-white/10 hover:text-white"
        >
          {chevron}
        </button>
      ) : (
        <span className="size-4 shrink-0" />
      )}
      <span className="flex h-4 w-4 shrink-0 items-center justify-center">
        {icon}
      </span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count != null && count > 0 && (
        <span className="shrink-0 text-[9.5px] tabular-nums text-[var(--text-muted)]">
          {count}
        </span>
      )}
    </div>
  );
}
