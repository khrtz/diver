import { useEffect, useState } from "react";
import { Folder as FolderIcon } from "lucide-react";
import type { Folder } from "../../../types";
import { api, fileSrcForItem } from "../../../api";
import { cn } from "../../../lib/utils";

interface Props {
  folder: Folder;
  onOpen: () => void;
}

/** Eagle-style folder tile: 4-thumb collage + name + count.
 *  Collage thumbs are fetched lazily so a long folder list doesn't trigger
 *  hundreds of asset resolutions up front. */
export default function FolderCard({ folder, onOpen }: Props) {
  const [thumbs, setThumbs] = useState<string[]>([]);

  useEffect(() => {
    let alive = true;
    if (folder.itemCount === 0) {
      setThumbs([]);
      return;
    }
    void (async () => {
      try {
        const ids = await api.folderCollageItems(folder.id, 4);
        const srcs = await Promise.all(
          ids.map((id) => fileSrcForItem(id, "thumb").catch(() => null)),
        );
        if (alive) setThumbs(srcs.filter((s): s is string => !!s));
      } catch {
        if (alive) setThumbs([]);
      }
    })();
    return () => {
      alive = false;
    };
  }, [folder.id, folder.itemCount]);

  return (
    <button
      onClick={onOpen}
      onDoubleClick={onOpen}
      className={cn(
        "group flex flex-col gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--panel-2)] p-1.5 text-left transition",
        "hover:border-[var(--accent)]/50 hover:bg-[var(--panel-2-solid)]",
      )}
      title={folder.name}
    >
      {/* Collage */}
      <div className="relative aspect-[4/3] w-full overflow-hidden rounded bg-black/40">
        {thumbs.length === 0 ? (
          <div className="grid h-full w-full place-items-center text-[var(--text-muted)]">
            <FolderIcon size={28} className="opacity-60" />
          </div>
        ) : (
          <div className={cn("grid h-full w-full gap-px", layoutFor(thumbs.length))}>
            {thumbs.map((src, i) => (
              <div
                key={i}
                className={cn(
                  "overflow-hidden bg-black/40",
                  thumbs.length === 3 && i === 0 && "row-span-2",
                )}
              >
                <img
                  src={src}
                  alt=""
                  className="h-full w-full object-cover"
                  loading="lazy"
                  decoding="async"
                />
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Name + count */}
      <div className="flex items-center gap-1.5 px-1 pb-0.5">
        <FolderIcon size={11} className="shrink-0 text-[var(--text-muted)] group-hover:text-[var(--accent)]" />
        <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-white">
          {folder.name}
        </span>
        <span className="text-[10px] tabular-nums text-[var(--text-dim)]">
          {folder.itemCount}
        </span>
      </div>
    </button>
  );
}

function layoutFor(n: number): string {
  if (n === 1) return "grid-cols-1 grid-rows-1";
  if (n === 2) return "grid-cols-2 grid-rows-1";
  if (n === 3) return "grid-cols-2 grid-rows-2";
  return "grid-cols-2 grid-rows-2";
}
