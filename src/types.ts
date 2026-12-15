export interface Item {
  id: number;
  hash: string;
  libraryId: number | null;
  filePath: string;
  thumbPath: string | null;
  mime: string;
  kind: "image" | "video" | "gif" | "other";
  width: number | null;
  height: number | null;
  sizeBytes: number;
  sourceUrl: string | null;
  sourceSite: string | null;
  sourceTitle: string | null;
  sourceAuthor: string | null;
  postedAt: string | null;
  addedAt: string;
  deletedAt: string | null;
  folderId: number | null;
  isFavorite: boolean;
  notes: string | null;
  tags: string[];
  aiTags: string[];
  collections: number[];
  embeddings: string[];
}

export interface Folder {
  id: number;
  name: string;
  parentId: number | null;
  libraryId: number | null;
  sortOrder: number;
  createdAt: string;
  itemCount: number;
}

export interface Collection {
  id: number;
  name: string;
  parentId: number | null;
  createdAt: string;
  itemCount: number;
}

export interface Tag {
  id: number;
  name: string;
  color: string | null;
  source: "manual" | "ai";
  itemCount: number;
}

export interface ItemQuery {
  search?: string;
  folderId?: number | null;
  collectionId?: number | null;
  tagId?: number | null;
  libraryId?: number | null;
  isFavorite?: boolean;
  kind?: string;
  sourceSite?: string;
  sourceAuthor?: string;
  orientation?: "horizontal" | "vertical" | "square";
  inTrash?: boolean;
  limit?: number;
  offset?: number;
  sort?: "added_desc" | "added_asc" | "name";
}

export interface SourceFacet {
  name: string;
  itemCount: number;
}

export interface DuplicateGroup {
  itemIds: number[];
}

export interface Board {
  id: number;
  name: string;
  libraryId: number | null;
  parentId: number | null;
  createdAt: string;
  updatedAt: string;
  canvasWidth: number | null;
  canvasHeight: number | null;
  itemCount: number;
}

export interface BoardItem {
  boardId: number;
  itemId: number;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  zOrder: number;
}

export interface Library {
  id: number;
  name: string;
  rootPath: string;
  sortOrder: number;
  createdAt: string;
  itemCount: number;
}

export interface AppInfo {
  libraries: Library[];
  activeLibraryId: number | null;
  configDir: string;
}

export interface AiTaggerStatus {
  installed: boolean;
  loaded: boolean;
  modelDir: string;
  modelName: string;
}

export interface ClipStatus {
  installed: boolean;
  loaded: boolean;
  modelDir: string;
  modelName: string;
  embeddedCount: number;
  imageCount: number;
  textOutputDim: number;
  textDimOk: boolean;
}

export interface ClipSearchHit {
  item: Item;
  score: number;
}

export interface ImportSummary {
  itemId: number;
  deduped: boolean;
}
