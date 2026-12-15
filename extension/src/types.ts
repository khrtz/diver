export type NativeRequest =
  | { action: "ping" }
  | { action: "getDestinations" }
  | {
      action: "saveImage";
      url: string;
      filename?: string;
      pageUrl?: string;
      pageTitle?: string;
      libraryId?: number;
      folderId?: number;
      boardId?: number;
    };

export interface NativeEnvelope<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
}

export interface Library {
  id: number;
  name: string;
  root_path?: string;
  rootPath?: string;
}

export interface Folder {
  id: number;
  name: string;
  parent_id?: number | null;
  parentId?: number | null;
  library_id?: number | null;
  libraryId?: number | null;
}

export interface Board {
  id: number;
  name: string;
  parent_id?: number | null;
  parentId?: number | null;
  library_id?: number | null;
  libraryId?: number | null;
}

export interface DestinationsData {
  type: "destinations";
  data: {
    activeLibraryId?: number | null;
    libraries: Library[];
    folders: Folder[];
    boards: Board[];
  };
}

export interface SavedData {
  type: "saved";
  data: {
    itemId: number;
    libraryId: number;
    deduped: boolean;
    folderId?: number | null;
    boardId?: number | null;
  };
}

export type Destination =
  | { kind: "library"; libraryId: number; label: string }
  | { kind: "folder"; libraryId: number; folderId: number; label: string }
  | { kind: "board"; libraryId: number; boardId: number; label: string };

export type ExtensionMessage =
  | { type: "getDestinations" }
  | {
      type: "saveImage";
      image: {
        url: string;
        filename?: string;
        pageUrl: string;
        pageTitle: string;
      };
      destination: Destination;
    };
