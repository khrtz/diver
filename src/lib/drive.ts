/**
 * Cloud-sync detection. We don't try to recognize Drive Desktop's path layout
 * (that would be a hardcoded heuristic); instead the Rust side asks the Win32
 * Cloud Files API (`CfGetSyncRootInfoByPath`) — the same OS-level mechanism
 * Windows Explorer uses to draw the cloud overlay icon. The result is cached
 * here per session.
 */
import { invoke } from "@tauri-apps/api/core";

export interface CloudInfo {
  synced: boolean;
  provider: string | null;
}

export interface LibraryCloudInfo extends CloudInfo {
  libraryId: number;
}

const cache = new Map<number, CloudInfo>();

export async function refreshCloudInfo(): Promise<Map<number, CloudInfo>> {
  try {
    const list = await invoke<any[]>("cloud_info_for_libraries");
    cache.clear();
    for (const r of list) {
      cache.set(r.libraryId, {
        synced: !!r.synced,
        provider: r.provider ?? null,
      });
    }
  } catch {
    cache.clear();
  }
  return cache;
}

export function cloudInfoFor(libraryId: number): CloudInfo | undefined {
  return cache.get(libraryId);
}
