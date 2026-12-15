import { create } from "zustand";
import { api } from "./api";
import { runImport } from "./activity";
import type { Detected } from "./clipboardWatcher";
import type {
  AppInfo,
  Board,
  BoardItem,
  Collection,
  DuplicateGroup,
  Folder,
  Item,
  ItemQuery,
  Library,
  SourceFacet,
  Tag,
} from "./types";

export type View =
  | { kind: "home" }
  | { kind: "all" }
  | { kind: "favorites" }
  | { kind: "library"; id: number }
  | { kind: "folder"; id: number }
  | { kind: "collection"; id: number }
  | { kind: "tag"; id: number }
  | { kind: "board"; id: number }
  | { kind: "source"; site: string }
  | { kind: "author"; name: string }
  | { kind: "duplicates" }
  | { kind: "trash" }
  | { kind: "untagged" }
  | { kind: "smart"; id: string };

/**
 * Saved search — frontend-only "smart folder". Bundles a base view, a
 * search string, and the active quick-filters into a named entry that
 * lives in the sidebar. Clicking restores the snapshot.
 */
export interface SmartFolder {
  id: string;
  name: string;
  view: Exclude<View, { kind: "smart" }>;
  search: string;
  kindFilter: string | null;
  orientationFilter: "horizontal" | "vertical" | "square" | null;
  /** ISO timestamp — for sorting in the sidebar. */
  createdAt: string;
}

const CB_IGNORE_KEY = "imagebox.cb.ignoredUrls";
const CB_ENABLED_KEY = "imagebox.cb.enabled";
const SMART_FOLDERS_KEY = "imagebox.smartFolders.v1";

function loadSmartFolders(): SmartFolder[] {
  try {
    const raw = localStorage.getItem(SMART_FOLDERS_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw) as SmartFolder[];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}
function saveSmartFolders(list: SmartFolder[]): void {
  try {
    localStorage.setItem(SMART_FOLDERS_KEY, JSON.stringify(list));
  } catch (e) {
    console.error("saveSmartFolders failed", e);
  }
}

function loadIgnoredUrls(): string[] {
  try {
    const raw = localStorage.getItem(CB_IGNORE_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.slice(-500) : [];
  } catch {
    return [];
  }
}

function saveIgnoredUrls(urls: string[]) {
  try {
    localStorage.setItem(CB_IGNORE_KEY, JSON.stringify(urls.slice(-500)));
  } catch {}
}

function loadCbEnabled(): boolean {
  return localStorage.getItem(CB_ENABLED_KEY) !== "false";
}

const CB_AUTO_KEY = "imagebox.cb.autoSites";
function loadCbAutoSites(): Set<string> {
  try {
    const raw = localStorage.getItem(CB_AUTO_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr) : new Set();
  } catch {
    return new Set();
  }
}
function saveCbAutoSites(s: Set<string>) {
  try {
    localStorage.setItem(CB_AUTO_KEY, JSON.stringify(Array.from(s)));
  } catch {}
}

export type ViewMode =
  | "masonry"
  | "grid"
  | "list"
  | "preview"
  | "explorer"
  | "timeline";

const VIEW_MODE_KEY = "imagebox.viewMode";

function loadViewMode(): ViewMode {
  const v = localStorage.getItem(VIEW_MODE_KEY);
  return v === "grid" ||
    v === "list" ||
    v === "masonry" ||
    v === "preview" ||
    v === "explorer" ||
    v === "timeline"
    ? v
    : "masonry";
}

const GROUP_KEY = "imagebox.groupBySource";
function loadGroupBySource(): boolean {
  return localStorage.getItem(GROUP_KEY) !== "false";
}

export type Theme = "dark" | "light";

const THEME_KEY = "imagebox.theme";

function loadTheme(): Theme {
  const v = localStorage.getItem(THEME_KEY);
  return v === "light" ? "light" : "dark";
}

function applyTheme(t: Theme) {
  // Drive the CSS variables via [data-theme="light"] on <html>. Dark is the
  // default with no attribute set so first paint stays dark even before JS.
  if (typeof document === "undefined") return;
  if (t === "light") document.documentElement.dataset.theme = "light";
  else delete document.documentElement.dataset.theme;
}

export type Density = "compact" | "comfortable" | "spacious";
const DENSITY_KEY = "imagebox.density";
function loadDensity(): Density {
  const v = localStorage.getItem(DENSITY_KEY);
  return v === "compact" || v === "spacious" ? v : "comfortable";
}
function applyDensity(d: Density) {
  if (typeof document === "undefined") return;
  if (d === "comfortable") delete document.documentElement.dataset.density;
  else document.documentElement.dataset.density = d;
}

export type Surface = "glass" | "oled" | "sepia";
const SURFACE_KEY = "imagebox.surface";
function loadSurface(): Surface {
  const v = localStorage.getItem(SURFACE_KEY);
  return v === "oled" || v === "sepia" ? v : "glass";
}
function applySurface(s: Surface) {
  if (typeof document === "undefined") return;
  if (s === "glass") delete document.documentElement.dataset.surface;
  else document.documentElement.dataset.surface = s;
}

const ACCENT_KEY = "imagebox.accent";
const ACCENT_DEFAULT = "#10b981";
const HEX_RE = /^#[0-9a-f]{6}$/i;
function loadAccent(): string {
  const v = localStorage.getItem(ACCENT_KEY);
  return v && HEX_RE.test(v) ? v : ACCENT_DEFAULT;
}
function applyAccent(hex: string) {
  if (typeof document === "undefined") return;
  if (hex === ACCENT_DEFAULT) {
    document.documentElement.style.removeProperty("--accent");
    document.documentElement.style.removeProperty("--accent-hover");
    document.documentElement.style.removeProperty("--accent-glow");
  } else {
    document.documentElement.style.setProperty("--accent", hex);
    document.documentElement.style.setProperty(
      "--accent-hover",
      lighten(hex, 0.12),
    );
    document.documentElement.style.setProperty(
      "--accent-glow",
      hexToRgba(hex, 0.18),
    );
  }
}

/* Tiny color helpers — kept inline to avoid a chroma-js dep for one feature. */
function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
}
function hexToRgba(hex: string, a: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}
function lighten(hex: string, amt: number): string {
  const [r, g, b] = hexToRgb(hex);
  const mix = (c: number) => Math.round(c + (255 - c) * amt);
  return (
    "#" +
    [mix(r), mix(g), mix(b)]
      .map((n) => n.toString(16).padStart(2, "0"))
      .join("")
  );
}

// Apply the saved appearance as soon as the store module evaluates so the very
// first render already has the right palette, no flash.
applyTheme(loadTheme());
applyDensity(loadDensity());
applySurface(loadSurface());
applyAccent(loadAccent());

interface AppStore {
  info: AppInfo | null;
  ready: boolean;

  view: View;
  search: string;
  kindFilter: string | null;
  orientationFilter: "horizontal" | "vertical" | "square" | null;
  setOrientationFilter: (o: "horizontal" | "vertical" | "square" | null) => void;
  clearQuickFilters: () => void;

  items: Item[];
  loading: boolean;
  selectedId: number | null;
  selected: Item | null;
  selectedIds: Set<number>;

  folders: Folder[];
  collections: Collection[];
  tags: Tag[];
  sourceSites: SourceFacet[];
  authors: SourceFacet[];

  duplicateGroups: DuplicateGroup[];
  refreshDuplicates: () => Promise<void>;

  boards: Board[];
  refreshBoards: () => Promise<void>;
  /** Placements for the currently-open board (when view.kind === "board"). */
  boardItems: BoardItem[];

  smartFolders: SmartFolder[];
  saveCurrentAsSmartFolder: (name: string) => void;
  applySmartFolder: (id: string) => void;
  deleteSmartFolder: (id: string) => void;
  renameSmartFolder: (id: string, name: string) => void;

  cbEnabled: boolean;
  cbToast: Detected | null;
  cbBusy: boolean;
  cbShownThisSession: Set<string>;
  cbIgnored: Set<string>;
  cbAutoSites: Set<string>;
  setCbAutoSite: (kind: "x" | "pixiv" | "image", on: boolean) => void;

  lightboxOpen: boolean;
  openLightbox: () => void;
  closeLightbox: () => void;
  selectAdjacent: (delta: 1 | -1) => Promise<void>;
  extendAdjacent: (delta: 1 | -1) => void;
  toggleSelect: (id: number) => void;
  extendSelectTo: (id: number) => void;
  selectAll: () => void;
  clearSelection: () => void;
  moveSelectionToFolder: (folderId: number | null) => Promise<void>;
  addSelectionToCollection: (collectionId: number) => Promise<void>;

  movePickerOpen: boolean;
  openMovePicker: () => void;
  closeMovePicker: () => void;

  viewMode: ViewMode;
  setViewMode: (m: ViewMode) => void;

  groupBySource: boolean;
  setGroupBySource: (v: boolean) => void;

  theme: Theme;
  setTheme: (t: Theme) => void;

  density: Density;
  setDensity: (d: Density) => void;

  surface: Surface;
  setSurface: (s: Surface) => void;

  accent: string;
  setAccent: (hex: string) => void;

  searchMode: "text" | "semantic";
  setSearchMode: (m: "text" | "semantic") => void;
  semanticScores: Map<number, number>;

  settingsOpen: boolean;
  urlImportOpen: boolean;
  commandPaletteOpen: boolean;
  shortcutsOpen: boolean;
  openSettings: () => void;
  closeSettings: () => void;
  openUrlImport: () => void;
  closeUrlImport: () => void;
  openCommandPalette: () => void;
  closeCommandPalette: () => void;
  openShortcuts: () => void;
  closeShortcuts: () => void;

  /** Auto-hide chrome — Cmd+\ toggles sidebar, Cmd+Shift+\ toggles
   *  detail panel. Persisted to localStorage so it sticks across launches. */
  sidebarHidden: boolean;
  detailHidden: boolean;
  toggleSidebar: () => void;
  toggleDetail: () => void;

  /** Target column width for masonry / square grids. Slider in TopBar
   *  drives this; 120px = dense thumbnails, 360px = giant tiles. */
  tileSize: number;
  setTileSize: (n: number) => void;

  libraries: Library[];
  activeLibraryId: number | null;
  /** Library ID -> cloud sync info; populated from the OS Cloud Files API. */
  libraryCloud: Record<number, { synced: boolean; provider: string | null }>;
  refreshLibraries: () => Promise<void>;
  addLibrary: (name: string, path: string) => Promise<number>;
  setActiveLibrary: (id: number) => Promise<void>;

  init: () => Promise<void>;
  refreshSidebar: () => Promise<void>;
  refreshItems: () => Promise<void>;
  setView: (v: View) => void;
  setSearch: (s: string) => void;
  setKindFilter: (k: string | null) => void;
  select: (id: number | null) => Promise<void>;

  setCbEnabled: (v: boolean) => void;
  cbDetected: (d: Detected) => void;
  cbAccept: () => Promise<void>;
  cbDismiss: () => void;
  cbIgnoreForever: () => void;
}

export const useStore = create<AppStore>((set, get) => ({
  info: null,
  ready: false,

  view: { kind: "all" },
  search: "",
  kindFilter: null,
  orientationFilter: null,
  setOrientationFilter: (o) => {
    set({ orientationFilter: o });
    void get().refreshItems();
  },
  clearQuickFilters: () => {
    set({ kindFilter: null, orientationFilter: null });
    void get().refreshItems();
  },

  items: [],
  loading: false,
  selectedId: null,
  selected: null,
  selectedIds: new Set<number>(),

  folders: [],
  collections: [],
  tags: [],
  sourceSites: [],
  authors: [],

  boards: [],
  boardItems: [],

  smartFolders: loadSmartFolders(),
  saveCurrentAsSmartFolder: (name) => {
    const s = get();
    if (s.view.kind === "smart") return;
    const folder: SmartFolder = {
      id: `sf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: name.trim() || "新規スマートフォルダ",
      view: s.view,
      search: s.search,
      kindFilter: s.kindFilter,
      orientationFilter: s.orientationFilter,
      createdAt: new Date().toISOString(),
    };
    const next = [...s.smartFolders, folder];
    saveSmartFolders(next);
    set({ smartFolders: next });
  },
  applySmartFolder: (id) => {
    const f = get().smartFolders.find((x) => x.id === id);
    if (!f) return;
    set({
      view: { kind: "smart", id },
      search: f.search,
      kindFilter: f.kindFilter,
      orientationFilter: f.orientationFilter,
    });
    void get().refreshItems();
  },
  deleteSmartFolder: (id) => {
    const next = get().smartFolders.filter((f) => f.id !== id);
    saveSmartFolders(next);
    set({ smartFolders: next });
    if (get().view.kind === "smart" && (get().view as { kind: "smart"; id: string }).id === id) {
      set({ view: { kind: "all" } });
      void get().refreshItems();
    }
  },
  renameSmartFolder: (id, name) => {
    const next = get().smartFolders.map((f) =>
      f.id === id ? { ...f, name } : f,
    );
    saveSmartFolders(next);
    set({ smartFolders: next });
  },

  refreshBoards: async () => {
    const { activeLibraryId } = get();
    try {
      const boards = await api.listBoards(activeLibraryId);
      set({ boards });
    } catch (e) {
      console.error("listBoards failed", e);
      set({ boards: [] });
    }
  },

  duplicateGroups: [],
  refreshDuplicates: async () => {
    const { activeLibraryId } = get();
    try {
      const groups = await api.findDuplicates({
        libraryId: activeLibraryId,
      });
      set({ duplicateGroups: groups });
    } catch (e) {
      console.error("findDuplicates failed", e);
      set({ duplicateGroups: [] });
    }
  },

  libraries: [],
  activeLibraryId: null,
  libraryCloud: {},

  cbEnabled: loadCbEnabled(),
  cbToast: null,
  cbBusy: false,
  cbShownThisSession: new Set<string>(),
  cbIgnored: new Set<string>(loadIgnoredUrls()),
  cbAutoSites: loadCbAutoSites(),
  setCbAutoSite: (kind, on) => {
    const next = new Set(get().cbAutoSites);
    if (on) next.add(kind);
    else next.delete(kind);
    saveCbAutoSites(next);
    set({ cbAutoSites: next });
  },

  viewMode: loadViewMode(),
  setViewMode: (m) => {
    localStorage.setItem(VIEW_MODE_KEY, m);
    set({ viewMode: m });
  },

  groupBySource: loadGroupBySource(),
  setGroupBySource: (v) => {
    localStorage.setItem(GROUP_KEY, v ? "true" : "false");
    set({ groupBySource: v });
  },

  theme: loadTheme(),
  setTheme: (t) => {
    localStorage.setItem(THEME_KEY, t);
    applyTheme(t);
    set({ theme: t });
  },

  density: loadDensity(),
  setDensity: (d) => {
    localStorage.setItem(DENSITY_KEY, d);
    applyDensity(d);
    set({ density: d });
  },

  surface: loadSurface(),
  setSurface: (s) => {
    localStorage.setItem(SURFACE_KEY, s);
    applySurface(s);
    set({ surface: s });
  },

  accent: loadAccent(),
  setAccent: (hex) => {
    if (!HEX_RE.test(hex)) return;
    localStorage.setItem(ACCENT_KEY, hex);
    applyAccent(hex);
    set({ accent: hex });
  },

  searchMode: "text",
  setSearchMode: (m) => {
    set({ searchMode: m });
    void get().refreshItems();
  },
  semanticScores: new Map(),

  settingsOpen: false,
  urlImportOpen: false,
  commandPaletteOpen: false,
  shortcutsOpen: false,
  openSettings: () => set({ settingsOpen: true }),
  closeSettings: () => set({ settingsOpen: false }),
  openUrlImport: () => set({ urlImportOpen: true }),
  closeUrlImport: () => set({ urlImportOpen: false }),
  openCommandPalette: () => set({ commandPaletteOpen: true }),
  closeCommandPalette: () => set({ commandPaletteOpen: false }),
  openShortcuts: () => set({ shortcutsOpen: true }),
  closeShortcuts: () => set({ shortcutsOpen: false }),

  sidebarHidden: localStorage.getItem("imagebox.sidebarHidden") === "1",
  detailHidden: localStorage.getItem("imagebox.detailHidden") === "1",
  toggleSidebar: () => {
    const next = !get().sidebarHidden;
    localStorage.setItem("imagebox.sidebarHidden", next ? "1" : "0");
    set({ sidebarHidden: next });
  },
  toggleDetail: () => {
    const next = !get().detailHidden;
    localStorage.setItem("imagebox.detailHidden", next ? "1" : "0");
    set({ detailHidden: next });
  },

  tileSize: (() => {
    const v = parseInt(localStorage.getItem("imagebox.tileSize") ?? "", 10);
    return Number.isFinite(v) && v >= 120 && v <= 360 ? v : 240;
  })(),
  setTileSize: (n) => {
    const v = Math.max(120, Math.min(360, Math.round(n)));
    localStorage.setItem("imagebox.tileSize", String(v));
    set({ tileSize: v });
  },

  lightboxOpen: false,
  openLightbox: () => {
    if (!get().selectedId) return;
    set({ lightboxOpen: true });
  },
  closeLightbox: () => set({ lightboxOpen: false }),
  selectAdjacent: async (delta) => {
    const { items, selectedId, select } = get();
    if (items.length === 0) return;
    let idx = items.findIndex((it) => it.id === selectedId);
    if (idx < 0) idx = 0;
    else idx = (idx + delta + items.length) % items.length;
    await select(items[idx].id);
  },

  extendAdjacent: (delta) => {
    const { items, selectedId, extendSelectTo } = get();
    if (items.length === 0) return;
    let idx = items.findIndex((it) => it.id === selectedId);
    if (idx < 0) idx = 0;
    else idx = (idx + delta + items.length) % items.length;
    extendSelectTo(items[idx].id);
  },

  init: async () => {
    const info = await api.appInfo();
    set({
      info,
      libraries: info.libraries,
      activeLibraryId: info.activeLibraryId,
      ready: info.libraries.length > 0,
    });
    try {
      const { refreshCloudInfo } = await import("./lib/drive");
      const m = await refreshCloudInfo();
      const obj: Record<number, { synced: boolean; provider: string | null }> = {};
      m.forEach((v, k) => (obj[k] = v));
      set({ libraryCloud: obj });
    } catch {}
    if (info.libraries.length > 0) {
      await get().refreshSidebar();
      await get().refreshItems();
    }
  },

  refreshLibraries: async () => {
    const info = await api.appInfo();
    set({
      info,
      libraries: info.libraries,
      activeLibraryId: info.activeLibraryId,
      ready: info.libraries.length > 0,
    });
    // Ask the OS which libraries are inside a cloud sync root.
    try {
      const { refreshCloudInfo } = await import("./lib/drive");
      const m = await refreshCloudInfo();
      const obj: Record<number, { synced: boolean; provider: string | null }> = {};
      m.forEach((v, k) => (obj[k] = v));
      set({ libraryCloud: obj });
    } catch {}
  },

  addLibrary: async (name, path) => {
    const id = await api.addLibrary(name, path);
    await get().refreshLibraries();
    await get().refreshSidebar();
    await get().refreshItems();
    return id;
  },

  setActiveLibrary: async (id) => {
    await api.setActiveLibrary(id);
    await get().refreshLibraries();
    await get().refreshSidebar();
    await get().refreshItems();
  },

  refreshSidebar: async () => {
    // Folders are scoped per library: if the user is browsing a specific
    // library, show only its folders; otherwise fall back to the active
    // library's folders.
    const { view, activeLibraryId } = get();
    const folderLibraryId =
      view.kind === "library" ? view.id : activeLibraryId;
    const [folders, collections, tags, boards, sourceSites, authors] =
      await Promise.all([
        api.listFolders(folderLibraryId),
        api.listCollections(),
        api.listTags(),
        api.listBoards(folderLibraryId),
        api.listSourceSites(folderLibraryId),
        api.listAuthors(folderLibraryId),
      ]);
    set({ folders, collections, tags, boards, sourceSites, authors });
  },

  refreshItems: async () => {
    const state = get();
    let view: View = state.view;
    const { search, kindFilter, searchMode } = state;
    // Smart folders are wrappers — resolve to the underlying view at query
    // time so the rest of this function doesn't need to know they exist.
    if (view.kind === "smart") {
      const sid = view.id;
      const f = get().smartFolders.find((x) => x.id === sid);
      view = f ? f.view : { kind: "all" };
    }
    set({ loading: true });

    if (searchMode === "semantic" && search.trim()) {
      try {
        const libraryId =
          view.kind === "library" ? view.id : null;
        const hits = await api.clipSearch({
          query: search.trim(),
          libraryId,
          limit: 200,
        });
        const items = hits.map((h) => h.item);
        const scores = new Map<number, number>();
        for (const h of hits) scores.set(h.item.id, h.score);
        set({ items, semanticScores: scores, loading: false });
        return;
      } catch (e) {
        console.error("clip search failed", e);
        set({ items: [], semanticScores: new Map(), loading: false });
        return;
      }
    }

    if (view.kind === "board") {
      try {
        const { placements, items } = await api.getBoardView(view.id);
        set({
          items,
          boardItems: placements,
          semanticScores: new Map(),
          loading: false,
        });
      } catch (e) {
        console.error("getBoardView failed", e);
        set({ items: [], boardItems: [], loading: false });
      }
      return;
    }

    if (view.kind === "duplicates") {
      // Duplicates view: load all items in any duplicate group, plus refresh
      // the group list so UI can render them clustered.
      try {
        await get().refreshDuplicates();
        const groups = get().duplicateGroups;
        const ids = new Set<number>();
        for (const g of groups) for (const id of g.itemIds) ids.add(id);
        if (ids.size === 0) {
          set({ items: [], loading: false });
          return;
        }
        const all = await api.queryItems({
          libraryId: get().activeLibraryId ?? undefined,
          limit: 100000,
        });
        const items = all.filter((i) => ids.has(i.id));
        set({ items, semanticScores: new Map(), loading: false });
      } catch (e) {
        console.error("duplicates load failed", e);
        set({ items: [], loading: false });
      }
      return;
    }

    const { orientationFilter } = get();
    const q: ItemQuery = {
      search: search || undefined,
      kind: kindFilter ?? undefined,
      orientation: orientationFilter ?? undefined,
      sort: "added_desc",
      limit: 1000,
      inTrash: view.kind === "trash" ? true : undefined,
    };
    // The active library defines the workspace context. All non-library views
    // (all / favorites / folder / collection / tag) are scoped to it; switching
    // libraries from the sidebar is the way to cross between workspaces.
    const { activeLibraryId } = get();
    if (view.kind === "library") {
      q.libraryId = view.id;
    } else if (activeLibraryId != null) {
      q.libraryId = activeLibraryId;
    }
    if (view.kind === "folder") q.folderId = view.id;
    else if (view.kind === "collection") q.collectionId = view.id;
    else if (view.kind === "tag") q.tagId = view.id;
    else if (view.kind === "favorites") q.isFavorite = true;
    else if (view.kind === "source") q.sourceSite = view.site;
    else if (view.kind === "author") q.sourceAuthor = view.name;

    try {
      const items = await api.queryItems(q);
      set({ items, semanticScores: new Map(), loading: false });
      const sid = get().selectedId;
      if (sid && !items.find((i) => i.id === sid)) {
        set({ selectedId: null, selected: null });
      }
    } catch (e) {
      console.error(e);
      set({ loading: false });
    }
  },

  setView: (v) => {
    set({ view: v });
    void get().refreshItems();
    void get().refreshSidebar();
  },

  setSearch: (s) => {
    set({ search: s });
    void get().refreshItems();
  },

  setKindFilter: (k) => {
    set({ kindFilter: k });
    void get().refreshItems();
  },

  select: async (id) => {
    if (id == null) {
      set({ selectedId: null, selected: null, selectedIds: new Set() });
      return;
    }
    // Single select: replace any existing multi-selection
    set({ selectedId: id, selectedIds: new Set([id]) });
    const it = await api.getItem(id);
    set({ selected: it });
  },

  toggleSelect: (id) => {
    const next = new Set(get().selectedIds);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    set({ selectedIds: next, selectedId: id });
    void api.getItem(id).then((it) => set({ selected: it }));
  },

  extendSelectTo: (id) => {
    const { items, selectedId, selectedIds } = get();
    const anchor = selectedId;
    if (anchor == null || items.length === 0) {
      const next = new Set(selectedIds);
      next.add(id);
      set({ selectedIds: next, selectedId: id });
      void api.getItem(id).then((it) => set({ selected: it }));
      return;
    }
    const ai = items.findIndex((x) => x.id === anchor);
    const bi = items.findIndex((x) => x.id === id);
    if (ai < 0 || bi < 0) return;
    const [lo, hi] = ai < bi ? [ai, bi] : [bi, ai];
    const next = new Set(selectedIds);
    for (let i = lo; i <= hi; i++) next.add(items[i].id);
    set({ selectedIds: next, selectedId: id });
    void api.getItem(id).then((it) => set({ selected: it }));
  },

  selectAll: () => {
    const { items } = get();
    set({ selectedIds: new Set(items.map((x) => x.id)) });
  },

  clearSelection: () => {
    set({ selectedIds: new Set(), selectedId: null, selected: null });
  },

  moveSelectionToFolder: async (folderId) => {
    const ids = Array.from(get().selectedIds);
    if (ids.length === 0) return;
    await Promise.all(ids.map((id) => api.setItemFolder(id, folderId)));
    await get().refreshSidebar();
    await get().refreshItems();
  },

  addSelectionToCollection: async (collectionId) => {
    const ids = Array.from(get().selectedIds);
    if (ids.length === 0) return;
    await Promise.all(
      ids.map((id) => api.addItemToCollection(id, collectionId)),
    );
    await get().refreshSidebar();
    await get().refreshItems();
  },

  movePickerOpen: false,
  openMovePicker: () => {
    if (get().selectedIds.size === 0) return;
    set({ movePickerOpen: true });
  },
  closeMovePicker: () => set({ movePickerOpen: false }),

  setCbEnabled: (v) => {
    localStorage.setItem(CB_ENABLED_KEY, v ? "true" : "false");
    set({ cbEnabled: v });
    if (!v) set({ cbToast: null });
  },

  cbDetected: (d) => {
    const {
      cbEnabled,
      cbIgnored,
      cbShownThisSession,
      cbToast,
      cbAutoSites,
      refreshSidebar,
      refreshItems,
    } = get();
    if (!cbEnabled) {
      console.log("[clipboard] skip — cbEnabled is false");
      return;
    }
    if (cbIgnored.has(d.url)) {
      console.log("[clipboard] skip — url is in cbIgnored");
      return;
    }
    if (cbShownThisSession.has(d.url)) {
      console.log("[clipboard] skip — already shown this session");
      return;
    }
    if (cbToast?.url === d.url) {
      console.log("[clipboard] skip — toast already showing this url");
      return;
    }
    cbShownThisSession.add(d.url);
    if (cbAutoSites.has(d.kind)) {
      console.log("[clipboard] auto-import:", d.kind, d.url);
      const url = d.url;
      void runImport(url, (sid) => api.importUrl(sid, url))
        .then(() => Promise.all([refreshSidebar(), refreshItems()]))
        .catch((err) => console.error("[clipboard] auto-import failed:", err));
      return;
    }
    console.log("[clipboard] showing toast:", d.kind, d.url);
    set({ cbToast: d });
  },

  cbAccept: async () => {
    const { cbToast, refreshSidebar, refreshItems } = get();
    if (!cbToast) return;
    const url = cbToast.url;
    set({ cbToast: null, cbBusy: false });
    void runImport(url, (sessionId) => api.importUrl(sessionId, url))
      .then(() => Promise.all([refreshSidebar(), refreshItems()]))
      .catch(() => {});
  },

  cbDismiss: () => set({ cbToast: null }),

  cbIgnoreForever: () => {
    const { cbToast, cbIgnored } = get();
    if (!cbToast) return;
    cbIgnored.add(cbToast.url);
    saveIgnoredUrls(Array.from(cbIgnored));
    set({ cbToast: null });
  },
}));
