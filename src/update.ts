import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { create } from "zustand";

export interface UpdateInfo {
  current: string;
  latest: string;
  available: boolean;
  notes: string;
  pageUrl: string;
  assetUrl: string | null;
  assetSize: number | null;
  assetDigest: string | null;
}

type Phase = "idle" | "downloading" | "error";

interface UpdateState {
  info: UpdateInfo | null;
  /** The bar is hidden until the next launch or the next manual check. */
  dismissed: boolean;
  phase: Phase;
  progress: number;
  error: string | null;
  check: () => Promise<UpdateInfo | null>;
  install: () => Promise<void>;
  dismiss: () => void;
}

export const useUpdate = create<UpdateState>((set) => ({
  info: null,
  dismissed: false,
  phase: "idle",
  progress: 0,
  error: null,
  async check() {
    try {
      const info = await invoke<UpdateInfo>("check_update");
      set({ info, dismissed: false });
      return info;
    } catch (e) {
      console.warn("update check failed", e);
      return null;
    }
  },
  async install() {
    set({ phase: "downloading", progress: 0, error: null });
    const unlisten = await listen<{ done: number; total: number | null }>(
      "update-progress",
      (ev) => {
        const { done, total } = ev.payload;
        if (total) set({ progress: Math.min(100, Math.round((done / total) * 100)) });
      },
    );
    try {
      // On success the app exits and the installer takes over.
      await invoke("install_update");
    } catch (e) {
      set({ phase: "error", error: String(e) });
    } finally {
      unlisten();
    }
  },
  dismiss() {
    set({ dismissed: true });
  },
}));
