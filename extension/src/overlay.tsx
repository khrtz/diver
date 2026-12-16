import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import type {
  Destination,
  DestinationsData,
  Library,
  SavedData,
} from "./types";
import {
  buildDestinations,
  destinationKey,
  filenameFromUrl,
  filterDestinations,
  groupByLibrary,
  isSameDestination,
  loadRecents,
  pruneRecents,
  pushRecent,
  sendMessage,
} from "./lib";
import {
  BoardIcon,
  CheckIcon,
  ClockIcon,
  CloseIcon,
  FolderIcon,
  LibraryIcon,
  SearchIcon,
} from "./icons";

export interface OverlayImage {
  url: string;
  filename?: string;
  pageUrl?: string;
  pageTitle?: string;
}

interface OverlayProps {
  image: OverlayImage;
  onClose: () => void;
}

type Tone = "neutral" | "success" | "error";
interface Status {
  text: string;
  tone: Tone;
}

export function Overlay({
  image,
  shadow,
  draggedIn,
  setDragging,
  onSaved,
  onClose,
}: OverlayProps) {
  const [destinations, setDestinations] = useState<Destination[]>([]);
  const [libraries, setLibraries] = useState<Library[]>([]);
  const [activeLibraryId, setActiveLibraryId] = useState<number | null>(null);
  const [recents, setRecents] = useState<Destination[]>([]);
  const [recentSaved, setRecentSaved] = useState<Destination | null>(null);
  const [query, setQuery] = useState("");
  const [focusIndex, setFocusIndex] = useState(0);
  const [status, setStatus] = useState<Status>({
    text: "保存先を読み込み中",
    tone: "neutral",
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  // Local mirror so the panel re-renders the data-dragging attr when the
  // gesture ends. (parent prop isn't reactive after construction.)
  const [dragging, setDraggingState] = useState(draggedIn);

  const savingRef = useRef(saving);
  savingRef.current = saving;
  const draggedInRef = useRef(dragging);
  draggedInRef.current = dragging;

  const handleSetDragging = useCallback(
    (v: boolean) => {
      setDraggingState(v);
      setDragging(v);
    },
    [setDragging],
  );

  /* ── load destinations + recents ─────────────────────────── */
  useEffect(() => {
    let alive = true;
    (async () => {
      const [response, savedRecents] = await Promise.all([
        sendMessage<DestinationsData>({ type: "getDestinations" }),
        loadRecents(),
      ]);
      if (!alive) return;
      setLoading(false);
      if (!response.ok || response.data?.type !== "destinations") {
        setStatus({
          text: response.error ?? "Diverの保存先を取得できません",
          tone: "error",
        });
        return;
      }
      const list = buildDestinations(response.data.data);
      setDestinations(list);
      setLibraries(response.data.data.libraries);
      setActiveLibraryId(response.data.data.activeLibraryId ?? null);
      setRecents(pruneRecents(savedRecents, list));
      setStatus(
        list.length > 0
          ? { text: "クリック / ドラッグで保存", tone: "neutral" }
          : { text: "保存先がありません", tone: "error" },
      );
    })();
    return () => {
      alive = false;
    };
  }, []);

  /* ── flat ordered list driving keyboard nav ──────────────── */
  const visibleRecents = filterDestinations(recents, query);
  const filtered = filterDestinations(destinations, query);
  const groups = groupByLibrary(filtered, libraries, activeLibraryId);

  const flat: Destination[] = [
    ...visibleRecents,
    ...groups.flatMap((g) => g.destinations),
  ];

  // Keep focusIndex in range as the list shrinks/grows.
  useEffect(() => {
    if (focusIndex >= flat.length) setFocusIndex(Math.max(0, flat.length - 1));
  }, [flat.length, focusIndex]);

  /* ── save action ─────────────────────────────────────────── */
  const save = useCallback(
    async (dest: Destination) => {
      if (savingRef.current) return;
      savingRef.current = true;
      setSaving(true);
      setStatus({ text: "保存中...", tone: "neutral" });
      const response = await sendMessage<SavedData>({
        type: "saveImage",
        image: {
          url: image.url,
          filename: image.filename,
          pageUrl: image.pageUrl ?? window.location.href,
          pageTitle: image.pageTitle ?? document.title,
        },
        destination: dest,
      });
      setSaving(false);
      savingRef.current = false;
      if (!response.ok || response.data?.type !== "saved") {
        setStatus({
          text: response.error ?? "保存できませんでした",
          tone: "error",
        });
        return;
      }
      void pushRecent(dest);
      setRecentSaved(dest);
      setStatus({
        text: response.data.data.deduped ? "保存済み" : "保存しました",
        tone: "success",
      });
      onSaved(dest, response.data.data.deduped);
      // Close almost immediately — the toast picks up from here.
      window.setTimeout(onClose, 240);
    },
    [image, onClose, onSaved],
  );

  /* ── window listeners ────────────────────────────────────── */
  useEffect(() => {
    const onUp = (event: MouseEvent) => {
      if (!event.isTrusted) return;
      if (!draggedInRef.current) return;
      // Drag gesture is ending now.
      handleSetDragging(false);
      if (savingRef.current) return;
      const dest = destinationFromPoint(shadow, event.clientX, event.clientY, flat);
      if (dest) void save(dest);
    };
    const onKey = (event: KeyboardEvent) => {
      if (!event.isTrusted) return;
      if (savingRef.current) return;
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setFocusIndex((i) => Math.min(flat.length - 1, i + 1));
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        setFocusIndex((i) => Math.max(0, i - 1));
        return;
      }
      if (event.key === "Enter") {
        event.preventDefault();
        const dest = flat[focusIndex];
        if (dest) void save(dest);
      }
    };
    window.addEventListener("mouseup", onUp, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("mouseup", onUp, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [save, onClose, flat, focusIndex, shadow, handleSetDragging]);

  /* ── render ──────────────────────────────────────────────── */
  const focusedDest = flat[focusIndex] ?? null;

  const onBackdropClick = (event: MouseEvent) => {
    if (event.target === event.currentTarget && !saving) onClose();
  };

  const sourceHost = (() => {
    try {
      return image.pageUrl ? new URL(image.pageUrl).host : window.location.host;
    } catch {
      return "";
    }
  })();

  return (
    <div class="backdrop" onClick={onBackdropClick}>
      <div
        class="panel"
        data-dragging={dragging ? "true" : "false"}
        onClick={(e) => e.stopPropagation()}
      >
        <div class="preview">
          <div class="preview__image">
            <img src={image.url} alt="" />
          </div>
          <div class="preview__meta">
            <div class="preview__filename">
              {image.filename ?? filenameFromUrl(image.url) ?? "画像"}
            </div>
            <div class="preview__source">{sourceHost}</div>
          </div>
        </div>

        <div class="header">
          <span class="header__title">Diver Saver</span>
          <button
            class="icon-button"
            onClick={onClose}
            type="button"
            aria-label="閉じる"
          >
            <CloseIcon />
          </button>
        </div>

          <div class="search">
            <span class="search__icon">
              <SearchIcon />
            </span>
            <input
              type="text"
              placeholder="保存先を検索..."
              value={query}
              onInput={(e) => {
                setQuery((e.target as HTMLInputElement).value);
                setFocusIndex(0);
              }}
              autoFocus
              spellcheck={false}
            />
          </div>

          <div class="list">
            {loading && (
              <>
                <div class="shimmer" style="width: 60%" />
                <div class="shimmer" style="width: 80%" />
                <div class="shimmer" style="width: 50%" />
                <div class="shimmer" style="width: 70%" />
              </>
            )}

            {!loading && flat.length === 0 && (
              <div class="list-empty">
                {query ? "該当なし" : "保存先がありません"}
              </div>
            )}

            {!loading && visibleRecents.length > 0 && (
              <div class="section">
                <div class="section__label">
                  <ClockIcon size={12} />
                  最近
                </div>
                {visibleRecents.map((dest, i) => (
                  <Row
                    key={destinationKey(dest)}
                    dest={dest}
                    depth={0}
                    focused={isSameDestination(dest, focusedDest)}
                    saved={isSameDestination(dest, recentSaved)}
                    onHover={() => setFocusIndex(i)}
                    onPick={() => save(dest)}
                  />
                ))}
              </div>
            )}

            {!loading &&
              groups.map((group) => {
                if (group.destinations.length === 0) return null;
                return (
                  <div class="section" key={group.library.id}>
                    <div class="section__label">
                      <LibraryIcon size={12} />
                      {group.library.name}
                      {group.library.id === activeLibraryId && " · active"}
                    </div>
                    {group.destinations.map((dest) => {
                      const indexInFlat = flat.findIndex((d) =>
                        isSameDestination(dest, d),
                      );
                      return (
                        <Row
                          key={destinationKey(dest)}
                          dest={dest}
                          depth={dest.kind === "library" ? 0 : 1}
                          focused={isSameDestination(dest, focusedDest)}
                          saved={isSameDestination(dest, recentSaved)}
                          onHover={() => setFocusIndex(indexInFlat)}
                          onPick={() => save(dest)}
                        />
                      );
                    })}
                  </div>
                );
              })}
          </div>

          <div class="footer">
            <span class="footer__pill">
              {focusedDest?.kind === "board"
                ? "BOARD"
                : focusedDest?.kind === "folder"
                  ? "FOLDER"
                  : "LIBRARY"}
            </span>
            <span class="footer__label">
              {focusedDest?.label ?? "—"}
            </span>
            <span class="footer__status" data-tone={status.tone}>
              {saving ? "保存中..." : status.text}
            </span>
          </div>
      </div>
    </div>
  );
}

/* ─── Row ──────────────────────────────────────────────────── */

interface RowProps {
  dest: Destination;
  depth: 0 | 1;
  focused: boolean;
  saved: boolean;
  onHover: () => void;
  onPick: () => void;
}

function Row({ dest, depth, focused, saved, onHover, onPick }: RowProps) {
  const Icon =
    dest.kind === "library"
      ? LibraryIcon
      : dest.kind === "folder"
        ? FolderIcon
        : BoardIcon;
  return (
    <button
      type="button"
      class={`row${focused ? " is-focused" : ""}${saved ? " is-saved" : ""}`}
      data-depth={depth}
      data-dest-key={destinationKey(dest)}
      onMouseEnter={onHover}
      onClick={onPick}
    >
      <span class="row__icon">
        <Icon size={14} />
      </span>
      <span class="row__name">{dest.label}</span>
      {saved && (
        <span class="row__check">
          <CheckIcon size={14} />
        </span>
      )}
    </button>
  );
}

/* ─── point→destination via shadow elementFromPoint ───────── */

function destinationFromPoint(
  shadow: ShadowRoot,
  clientX: number,
  clientY: number,
  destinations: Destination[],
): Destination | null {
  const target = shadow.elementFromPoint(clientX, clientY);
  if (!(target instanceof Element)) return null;
  const button = target.closest("[data-dest-key]");
  if (!button) return null;
  const key = button.getAttribute("data-dest-key");
  if (!key) return null;
  return destinations.find((d) => destinationKey(d) === key) ?? null;
}
