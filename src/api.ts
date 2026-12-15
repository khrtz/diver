import { invoke } from "@tauri-apps/api/core";
import { convertFileSrc } from "@tauri-apps/api/core";
import type {
  AiTaggerStatus,
  AppInfo,
  Board,
  BoardItem,
  ClipSearchHit,
  ClipStatus,
  Collection,
  DuplicateGroup,
  Folder,
  ImportSummary,
  Item,
  ItemQuery,
  Library,
  SourceFacet,
  Tag,
} from "./types";

// Convert raw rusqlite snake_case rows -> camelCase TS types.
// We rely on serde renaming where applied; for plain models without renaming,
// the keys arrive snake_case. Translate a known set.
function camelize<T = any>(o: any): T {
  if (Array.isArray(o)) return o.map(camelize) as any;
  if (o && typeof o === "object") {
    const out: any = {};
    for (const [k, v] of Object.entries(o)) {
      const ck = k.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
      out[ck] = camelize(v);
    }
    return out as T;
  }
  return o as T;
}

export const api = {
  async appInfo(): Promise<AppInfo> {
    return camelize(await invoke("app_info"));
  },

  async listLibraries(): Promise<Library[]> {
    return camelize(await invoke("list_libraries"));
  },
  async addLibrary(name: string, path: string): Promise<number> {
    return invoke<number>("add_library", { name, path });
  },
  async renameLibrary(id: number, name: string): Promise<void> {
    await invoke("rename_library", { id, name });
  },
  async deleteLibrary(id: number): Promise<void> {
    await invoke("delete_library", { id });
  },
  async setActiveLibrary(id: number): Promise<void> {
    await invoke("set_active_library", { id });
  },
  async openLibraryDir(libraryId: number): Promise<void> {
    await invoke("open_library_dir", { libraryId });
  },
  async scanLibrary(
    sessionId: string,
    libraryId: number,
  ): Promise<{ added: number; deduped: number; failed: number; total: number }> {
    return camelize(
      await invoke("scan_library", { sessionId, libraryId }),
    );
  },
  async captureScreenshot(
    sessionId: string,
    libraryId?: number,
  ): Promise<ImportSummary> {
    return camelize(
      await invoke("capture_screenshot", {
        sessionId,
        libraryId: libraryId ?? null,
      }),
    );
  },

  async listFolders(libraryId?: number | null): Promise<Folder[]> {
    return camelize(
      await invoke("list_folders", { libraryId: libraryId ?? null }),
    );
  },
  async listSubfolders(
    libraryId: number | null,
    parentId: number | null,
  ): Promise<Folder[]> {
    return camelize(
      await invoke("list_subfolders", {
        libraryId: libraryId ?? null,
        parentId: parentId ?? null,
      }),
    );
  },
  async folderCollageItems(
    folderId: number,
    limit?: number,
  ): Promise<number[]> {
    return invoke<number[]>("folder_collage_items", {
      folderId,
      limit: limit ?? 4,
    });
  },
  async createFolder(
    name: string,
    parentId: number | null = null,
    libraryId: number | null = null,
  ): Promise<number> {
    return invoke<number>("create_folder", { name, parentId, libraryId });
  },
  async renameFolder(id: number, name: string): Promise<void> {
    await invoke("rename_folder", { id, name });
  },
  async deleteFolder(id: number): Promise<void> {
    await invoke("delete_folder", { id });
  },

  async listCollections(): Promise<Collection[]> {
    return camelize(await invoke("list_collections"));
  },
  async createCollection(
    name: string,
    parentId: number | null = null,
  ): Promise<number> {
    return invoke<number>("create_collection", { name, parentId });
  },
  async deleteCollection(id: number): Promise<void> {
    await invoke("delete_collection", { id });
  },
  async renameCollection(id: number, name: string): Promise<void> {
    await invoke("rename_collection", { id, name });
  },
  async setCollectionParent(id: number, parentId: number | null): Promise<void> {
    await invoke("set_collection_parent", { id, parentId });
  },
  async setFolderParent(id: number, parentId: number | null): Promise<void> {
    await invoke("set_folder_parent", { id, parentId });
  },
  async addItemToCollection(itemId: number, collectionId: number): Promise<void> {
    await invoke("add_item_to_collection", { itemId, collectionId });
  },
  async removeItemFromCollection(itemId: number, collectionId: number): Promise<void> {
    await invoke("remove_item_from_collection", { itemId, collectionId });
  },

  async listTags(): Promise<Tag[]> {
    return camelize(await invoke("list_tags"));
  },
  async addTagToItem(itemId: number, name: string): Promise<void> {
    await invoke("add_tag_to_item", { itemId, name });
  },
  async removeTagFromItem(itemId: number, name: string): Promise<void> {
    await invoke("remove_tag_from_item", { itemId, name });
  },
  async deleteTag(id: number): Promise<void> {
    await invoke("delete_tag", { id });
  },

  async listSourceSites(libraryId?: number | null): Promise<SourceFacet[]> {
    return camelize(
      await invoke("list_source_sites", { libraryId: libraryId ?? null }),
    );
  },
  async listAuthors(libraryId?: number | null): Promise<SourceFacet[]> {
    return camelize(
      await invoke("list_authors", { libraryId: libraryId ?? null }),
    );
  },

  async listBoards(libraryId?: number | null): Promise<Board[]> {
    return camelize(
      await invoke("list_boards", { libraryId: libraryId ?? null }),
    );
  },
  async createBoard(
    name: string,
    libraryId: number | null = null,
    parentId: number | null = null,
  ): Promise<number> {
    return invoke<number>("create_board", { name, libraryId, parentId });
  },
  async renameBoard(id: number, name: string): Promise<void> {
    await invoke("rename_board", { id, name });
  },
  async setBoardParent(id: number, parentId: number | null): Promise<void> {
    await invoke("set_board_parent", { id, parentId });
  },
  async deleteBoard(id: number): Promise<void> {
    await invoke("delete_board", { id });
  },
  async getBoardItems(boardId: number): Promise<BoardItem[]> {
    return camelize(await invoke("get_board_items", { boardId }));
  },
  async getBoardView(
    boardId: number,
  ): Promise<{ placements: BoardItem[]; items: Item[] }> {
    const r = (await invoke("get_board_view", { boardId })) as [
      unknown,
      unknown,
    ];
    return {
      placements: camelize<BoardItem[]>(r[0]),
      items: camelize<Item[]>(r[1]),
    };
  },
  async addItemToBoard(opts: {
    boardId: number;
    itemId: number;
    x: number;
    y: number;
    width: number;
    height: number;
    zOrder: number;
  }): Promise<void> {
    await invoke("add_item_to_board", { req: opts });
  },
  async updateBoardItem(opts: {
    boardId: number;
    itemId: number;
    x: number;
    y: number;
    width: number;
    height: number;
    rotation: number;
    zOrder: number;
  }): Promise<void> {
    await invoke("update_board_item", { req: opts });
  },
  async removeItemFromBoard(boardId: number, itemId: number): Promise<void> {
    await invoke("remove_item_from_board", { boardId, itemId });
  },

  // ---------- Board meta (collab phase 1/2) ----------

  async getBoardMeta(boardId: number): Promise<{
    settings: {
      boardId: number;
      bgColor: string | null;
      showGrid: boolean;
      gridSize: number;
      snapToGrid: boolean;
      updatedAt: string;
      version: number;
    };
    annotations: Array<{
      boardId: number;
      annId: string;
      kind: string;
      parentId: string | null;
      zOrder: number;
      payload: string;
      updatedAt: string;
      version: number;
    }>;
    imageMeta: Array<{
      boardId: number;
      itemId: number;
      parentId: string | null;
      locked: boolean;
      hidden: boolean;
      label: string | null;
      borderColor: string | null;
      crop: string | null;
      updatedAt: string;
      version: number;
    }>;
  }> {
    return camelize(await invoke("get_board_meta", { boardId }));
  },
  async upsertBoardSettings(opts: {
    boardId: number;
    bgColor: string | null;
    showGrid: boolean;
    gridSize: number;
    snapToGrid: boolean;
    updatedAt: string;
    version: number;
    actorId?: string;
  }): Promise<void> {
    await invoke("upsert_board_settings", {
      settings: {
        boardId: opts.boardId,
        bgColor: opts.bgColor,
        showGrid: opts.showGrid,
        gridSize: opts.gridSize,
        snapToGrid: opts.snapToGrid,
        updatedAt: opts.updatedAt,
        version: opts.version,
      },
      actorId: opts.actorId ?? null,
    });
  },
  async upsertBoardAnnotation(opts: {
    annotation: {
      boardId: number;
      annId: string;
      kind: string;
      parentId: string | null;
      zOrder: number;
      payload: string;
      updatedAt: string;
      version: number;
    };
    actorId?: string;
  }): Promise<void> {
    await invoke("upsert_board_annotation", {
      annotation: opts.annotation,
      actorId: opts.actorId ?? null,
    });
  },
  async upsertBoardAnnotationsBulk(opts: {
    annotations: Array<{
      boardId: number;
      annId: string;
      kind: string;
      parentId: string | null;
      zOrder: number;
      payload: string;
      updatedAt: string;
      version: number;
    }>;
    actorId?: string;
  }): Promise<void> {
    await invoke("upsert_board_annotations_bulk", {
      annotations: opts.annotations,
      actorId: opts.actorId ?? null,
    });
  },
  async deleteBoardAnnotation(boardId: number, annId: string): Promise<void> {
    await invoke("delete_board_annotation", { boardId, annId });
  },
  async upsertBoardImageMeta(opts: {
    meta: {
      boardId: number;
      itemId: number;
      parentId: string | null;
      locked: boolean;
      hidden: boolean;
      label: string | null;
      borderColor: string | null;
      crop: string | null;
      updatedAt: string;
      version: number;
    };
    actorId?: string;
  }): Promise<void> {
    await invoke("upsert_board_image_meta", {
      meta: opts.meta,
      actorId: opts.actorId ?? null,
    });
  },
  async appendBoardOp(op: {
    opId: string;
    boardId: number;
    actorId: string;
    seq: number;
    lamport: number;
    objectId: string;
    opType: string;
    patch: string;
    createdAt: string;
  }): Promise<void> {
    await invoke("append_board_op", { op });
  },
  async getBoardOpsSince(opts: {
    boardId: number;
    sinceLamport: number;
    limit?: number;
  }): Promise<
    Array<{
      opId: string;
      boardId: number;
      actorId: string;
      seq: number;
      lamport: number;
      objectId: string;
      opType: string;
      patch: string;
      createdAt: string;
    }>
  > {
    return camelize(
      await invoke("get_board_ops_since", {
        boardId: opts.boardId,
        sinceLamport: opts.sinceLamport,
        limit: opts.limit ?? null,
      }),
    );
  },

  async findDuplicates(opts: {
    libraryId?: number | null;
    threshold?: number;
  } = {}): Promise<DuplicateGroup[]> {
    return camelize(
      await invoke("find_duplicates", {
        libraryId: opts.libraryId ?? null,
        threshold: opts.threshold ?? null,
      }),
    );
  },
  async phashBackfill(opts: {
    sessionId: string;
    libraryId?: number | null;
    limit?: number;
  }): Promise<void> {
    await invoke("phash_backfill", {
      sessionId: opts.sessionId,
      libraryId: opts.libraryId ?? null,
      limit: opts.limit ?? null,
    });
  },

  async queryItems(query: ItemQuery): Promise<Item[]> {
    const q = {
      search: query.search ?? null,
      folderId: query.folderId ?? null,
      collectionId: query.collectionId ?? null,
      tagId: query.tagId ?? null,
      libraryId: query.libraryId ?? null,
      isFavorite: query.isFavorite ?? null,
      kind: query.kind ?? null,
      sourceSite: query.sourceSite ?? null,
      sourceAuthor: query.sourceAuthor ?? null,
      orientation: query.orientation ?? null,
      inTrash: query.inTrash ?? null,
      limit: query.limit ?? null,
      offset: query.offset ?? null,
      sort: query.sort ?? null,
    };
    return camelize(await invoke("query_items", { query: q }));
  },
  async getItem(id: number): Promise<Item | null> {
    const r = await invoke<any>("get_item", { id });
    return r ? camelize(r) : null;
  },
  async setItemFolder(itemId: number, folderId: number | null): Promise<void> {
    await invoke("set_item_folder", { itemId, folderId });
  },
  async setItemFavorite(itemId: number, fav: boolean): Promise<void> {
    await invoke("set_item_favorite", { itemId, fav });
  },
  async setItemTitle(itemId: number, title: string | null): Promise<void> {
    await invoke("set_item_title", { itemId, title });
  },
  async setItemNotes(itemId: number, notes: string | null): Promise<void> {
    await invoke("set_item_notes", { itemId, notes });
  },
  async deleteItem(id: number): Promise<void> {
    await invoke("delete_item", { id });
  },
  async restoreItem(id: number): Promise<void> {
    await invoke("restore_item", { id });
  },
  async permanentlyDeleteItem(id: number): Promise<void> {
    await invoke("permanently_delete_item", { id });
  },
  async emptyTrash(libraryId: number | null = null): Promise<number> {
    return invoke<number>("empty_trash", { libraryId });
  },

  async importPaths(
    sessionId: string,
    paths: string[],
    libraryId?: number,
  ): Promise<ImportSummary[]> {
    return camelize(
      await invoke("import_paths", { sessionId, paths, libraryId: libraryId ?? null }),
    );
  },
  async importBytes(
    sessionId: string,
    bytes: number[],
    filename?: string,
    libraryId?: number,
  ): Promise<ImportSummary> {
    return camelize(
      await invoke("import_bytes", {
        sessionId,
        bytes,
        filename: filename ?? null,
        libraryId: libraryId ?? null,
      }),
    );
  },
  async importUrl(
    sessionId: string,
    url: string,
    libraryId?: number,
  ): Promise<ImportSummary[]> {
    return camelize(
      await invoke("import_url", { sessionId, url, libraryId: libraryId ?? null }),
    );
  },
  async resolveItemAsset(
    itemId: number,
    kind: "file" | "thumb" = "file",
  ): Promise<string> {
    return invoke<string>("resolve_item_asset", { itemId, kind });
  },
  async revealItem(itemId: number): Promise<void> {
    await invoke("reveal_item", { itemId });
  },
  async saveVideoThumb(
    itemId: number,
    bytes: number[],
    width?: number,
    height?: number,
  ): Promise<string> {
    return invoke<string>("save_video_thumb", {
      itemId,
      bytes,
      width: width ?? null,
      height: height ?? null,
    });
  },

  async aiStatus(): Promise<AiTaggerStatus> {
    return camelize(await invoke("ai_status"));
  },
  async aiDownloadModel(sessionId: string): Promise<void> {
    await invoke("ai_download_model", { sessionId });
  },
  async aiTagItems(opts: {
    sessionId: string;
    itemIds?: number[];
    libraryId?: number | null;
    limit?: number | null;
  }): Promise<void> {
    await invoke("ai_tag_items", {
      req: {
        sessionId: opts.sessionId,
        itemIds: opts.itemIds ?? null,
        libraryId: opts.libraryId ?? null,
        limit: opts.limit ?? null,
      },
    });
  },

  async clipStatus(): Promise<ClipStatus> {
    return camelize(await invoke("clip_status"));
  },
  async clipDownloadModels(sessionId: string): Promise<void> {
    await invoke("clip_download_models", { sessionId });
  },
  async clipEmbedItems(opts: {
    sessionId: string;
    itemIds?: number[];
    libraryId?: number | null;
    limit?: number | null;
    force?: boolean;
  }): Promise<void> {
    await invoke("clip_embed_items", {
      req: {
        sessionId: opts.sessionId,
        itemIds: opts.itemIds ?? null,
        libraryId: opts.libraryId ?? null,
        limit: opts.limit ?? null,
        force: opts.force ?? false,
      },
    });
  },
  async clipClearEmbeddings(): Promise<number> {
    return invoke<number>("clip_clear_embeddings");
  },
  async clipReload(): Promise<void> {
    await invoke("clip_reload");
  },
  async clipDescribe(opts: {
    itemId: number;
    probes?: string[];
    limit?: number;
  }): Promise<{ probe: string; score: number }[]> {
    return camelize(
      await invoke("clip_describe", {
        req: {
          itemId: opts.itemId,
          probes: opts.probes ?? null,
          limit: opts.limit ?? 20,
        },
      }),
    );
  },
  async clipSearch(opts: {
    query: string;
    libraryId?: number | null;
    limit?: number;
  }): Promise<ClipSearchHit[]> {
    return camelize(
      await invoke("clip_search", {
        req: {
          query: opts.query,
          libraryId: opts.libraryId ?? null,
          limit: opts.limit ?? 200,
        },
      }),
    );
  },
};

/** Tile ids on the stress-test board are synthesized (real_id*100000 + i)
 *  so each placement is unique. The overlay registers the mapping back to
 *  the real id here so asset resolution still hits actual files. */
const _aliasMap: { current: Record<number, number> } = { current: {} };
export function setItemAlias(map: Record<number, number>): void {
  _aliasMap.current = map;
}
export function clearItemAlias(): void {
  _aliasMap.current = {};
}

export async function fileSrcForItem(
  itemId: number,
  kind: "file" | "thumb" = "file",
): Promise<string> {
  const real = _aliasMap.current[itemId] ?? itemId;
  const abs = await api.resolveItemAsset(real, kind);
  return convertFileSrc(abs);
}
