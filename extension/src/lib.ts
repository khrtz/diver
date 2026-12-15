import type {
  Board,
  Destination,
  DestinationsData,
  ExtensionMessage,
  Folder,
  Library,
  NativeEnvelope,
} from "./types";

/* ─── Messaging ────────────────────────────────────────────────── */

export function sendMessage<T>(
  message: ExtensionMessage,
): Promise<NativeEnvelope<T>> {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(message, (response: unknown) => {
        const error = chrome.runtime.lastError?.message;
        if (error) {
          resolve({ ok: false, error: normalizeError(error) });
          return;
        }
        resolve(
          (response as NativeEnvelope<T> | undefined) ?? {
            ok: false,
            error: "拡張のbackgroundから応答がありません",
          },
        );
      });
    } catch (error) {
      resolve({
        ok: false,
        error:
          error instanceof Error ? normalizeError(error.message) : String(error),
      });
    }
  });
}

export function normalizeError(error: string): string {
  if (/Extension context (was )?invalidated/i.test(error)) {
    return "拡張が再読み込みされました。このページを再読み込みしてください。";
  }
  if (/Receiving end does not exist/i.test(error)) {
    return "拡張のbackgroundに接続できません。このページを再読み込みしてください。";
  }
  if (/Specified native messaging host not found/i.test(error)) {
    return "Diverのネイティブホストが登録されていません。install.ps1 を実行してください。";
  }
  return error;
}

/* ─── Destinations: build / key / equality / grouping ─────────── */

export interface LibraryGroup {
  library: Library;
  destinations: Destination[];
}

/** Flattens raw library/folder/board lists into [Destination] sorted by
 * active library first, then alphabetically. */
export function buildDestinations(data: DestinationsData["data"]): Destination[] {
  const items: Destination[] = [];
  for (const library of data.libraries) {
    items.push({
      kind: "library",
      libraryId: library.id,
      label: library.name,
    });
    for (const folder of data.folders.filter((f) => ownerId(f) === library.id)) {
      items.push({
        kind: "folder",
        libraryId: library.id,
        folderId: folder.id,
        label: folder.name,
      });
    }
    for (const board of data.boards.filter((b) => ownerId(b) === library.id)) {
      items.push({
        kind: "board",
        libraryId: library.id,
        boardId: board.id,
        label: board.name,
      });
    }
  }
  return items;
}

/** Group flat destinations under their library for sectioned rendering. */
export function groupByLibrary(
  destinations: Destination[],
  libraries: Library[],
  activeLibraryId: number | null | undefined,
): LibraryGroup[] {
  const groups: LibraryGroup[] = libraries.map((library) => ({
    library,
    destinations: destinations.filter((d) => d.libraryId === library.id),
  }));
  return groups.sort((a, b) => {
    const aActive = a.library.id === activeLibraryId ? 0 : 1;
    const bActive = b.library.id === activeLibraryId ? 0 : 1;
    return aActive - bActive || a.library.name.localeCompare(b.library.name, "ja");
  });
}

export function ownerId(entry: Folder | Board): number | null | undefined {
  return entry.libraryId ?? entry.library_id;
}

export function destinationKey(d: Destination): string {
  if (d.kind === "library") return `lib:${d.libraryId}`;
  if (d.kind === "folder") return `fol:${d.libraryId}:${d.folderId}`;
  return `brd:${d.libraryId}:${d.boardId}`;
}

export function isSameDestination(a: Destination, b: Destination | null): boolean {
  if (!b) return false;
  return destinationKey(a) === destinationKey(b);
}

export function filterDestinations(
  destinations: Destination[],
  query: string,
): Destination[] {
  const q = query.trim().toLowerCase();
  if (!q) return destinations;
  return destinations.filter((d) => d.label.toLowerCase().includes(q));
}

/* ─── Recents (chrome.storage.local) ─────────────────────────── */

const RECENTS_KEY = "recentDestinations";
const RECENT_MAX = 5;

export async function loadRecents(): Promise<Destination[]> {
  try {
    const result = await chrome.storage.local.get(RECENTS_KEY);
    const raw = result[RECENTS_KEY];
    return Array.isArray(raw) ? (raw as Destination[]) : [];
  } catch {
    return [];
  }
}

export async function pushRecent(dest: Destination): Promise<void> {
  try {
    const current = await loadRecents();
    const filtered = current.filter(
      (d) => destinationKey(d) !== destinationKey(dest),
    );
    const next = [dest, ...filtered].slice(0, RECENT_MAX);
    await chrome.storage.local.set({ [RECENTS_KEY]: next });
  } catch {
    /* no-op */
  }
}

/** Filter recents down to ones still present in the current destinations
 * list (handles deletions / library switches gracefully). */
export function pruneRecents(
  recents: Destination[],
  destinations: Destination[],
): Destination[] {
  const valid = new Set(destinations.map(destinationKey));
  return recents.filter((d) => valid.has(destinationKey(d)));
}

/* ─── Image helpers ──────────────────────────────────────────── */

export function filenameFromUrl(rawUrl: string): string | undefined {
  try {
    const url = new URL(rawUrl);
    const segment = url.pathname.split("/").filter(Boolean).pop();
    return segment ? decodeURIComponent(segment) : undefined;
  } catch {
    return undefined;
  }
}
