import { X } from "lucide-react";
import { useStore } from "../../store";
import { cn } from "../../lib/utils";

const ORIENTATIONS: {
  id: "horizontal" | "vertical" | "square";
  label: string;
}[] = [
  { id: "horizontal", label: "横" },
  { id: "vertical", label: "縦" },
  { id: "square", label: "正方" },
];

const KINDS: { id: string; label: string }[] = [
  { id: "image", label: "画像" },
  { id: "video", label: "動画" },
  { id: "gif", label: "GIF" },
];

/** Horizontal quick-filter bar below the topbar. Filters items in the
 *  current view by kind and orientation. Rating / color label are shown on
 *  individual items but not used as global filters — they're more useful
 *  as visual signal than as navigation gates. */
export default function QuickFilterBar() {
  const kindFilter = useStore((s) => s.kindFilter);
  const setKindFilter = useStore((s) => s.setKindFilter);
  const orientation = useStore((s) => s.orientationFilter);
  const setOrientation = useStore((s) => s.setOrientationFilter);
  const clearQuickFilters = useStore((s) => s.clearQuickFilters);

  const anyActive = kindFilter != null || orientation != null;

  return (
    <div
      className={cn(
        "t-micro relative flex shrink-0 items-center gap-3 overflow-x-auto border-b border-[var(--border)] px-3 transition-[height,background-color]",
        anyActive ? "h-9 bg-[var(--select-bg)]/30" : "h-7 bg-[var(--panel)]",
      )}
    >
      {/* Accent rail on the left edge when any quick-filter is active —
       * a high-signal, low-noise reminder that the view is filtered.
       * Cyan because filtering is a "selection" act, not a brand assertion. */}
      {anyActive && (
        <span
          aria-hidden
          className="absolute left-0 top-0 h-full w-0.5 bg-[var(--select)]"
        />
      )}
      <FilterGroup label="種別">
        {KINDS.map((k) => (
          <Chip
            key={k.id}
            active={kindFilter === k.id}
            onClick={() => setKindFilter(kindFilter === k.id ? null : k.id)}
          >
            {k.label}
          </Chip>
        ))}
      </FilterGroup>

      <Sep />

      <FilterGroup label="向き">
        {ORIENTATIONS.map((o) => (
          <Chip
            key={o.id}
            active={orientation === o.id}
            onClick={() => setOrientation(orientation === o.id ? null : o.id)}
          >
            {o.label}
          </Chip>
        ))}
      </FilterGroup>

      {anyActive && (
        <button
          onClick={clearQuickFilters}
          className="t-micro ml-auto inline-flex shrink-0 items-center gap-1 rounded-md border border-[var(--select-ring)] bg-[var(--select-bg)] px-2 py-[3px] text-[var(--select)] transition hover:bg-[var(--select-bg)]"
        >
          <X size={11} />
          フィルタ解除
        </button>
      )}
    </div>
  );
}

function FilterGroup({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex shrink-0 items-center gap-1">
      <span className="t-micro uppercase tracking-wider text-[var(--text-muted)]">
        {label}
      </span>
      <div className="flex items-center gap-0.5">{children}</div>
    </div>
  );
}

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "t-micro inline-flex items-center gap-1 rounded-md border px-2 py-[3px] transition",
        active
          ? "border-[var(--select-ring)] bg-[var(--select-bg)] text-[var(--text)]"
          : "border-transparent text-[var(--text-dim)] hover:bg-white/5 hover:text-[var(--text)]",
      )}
    >
      {children}
    </button>
  );
}

function Sep() {
  return <span className="h-4 shrink-0 w-px bg-[var(--border)]" />;
}
