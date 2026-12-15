import {
  Star,
  ExternalLink,
  FolderInput,
  Trash2,
  Pencil,
  Copy,
  Eye,
  AppWindow,
  Link as LinkIcon,
  Image as ImageIcon,
} from "lucide-react";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { openUrl, openPath } from "@tauri-apps/plugin-opener";
import type { Item } from "../types";
import { useStore } from "../store";
import { api } from "../api";
import { type MenuItem } from "../components/common/ContextMenu";
import { showToast } from "../components/common/Toast";

interface Options {
  /** Called when the user picks "Rename" — caller renders inline edit. If
   *  not provided, falls back to a window.prompt. */
  onStartRename?: (item: Item) => void;
}

/** Right-click menu for a multi-selection. Operations apply to every id. */
export function buildBatchMenu(ids: number[]): MenuItem[] {
  const s = useStore.getState();
  return [
    {
      label: `${ids.length} 件をフォルダへ移動…`,
      icon: <FolderInput size={13} />,
      onClick: () => s.openMovePicker(),
    },
    { kind: "separator" },
    {
      label: `${ids.length} 件をお気に入りに追加`,
      icon: <Star size={13} />,
      onClick: async () => {
        await Promise.all(ids.map((id) => api.setItemFavorite(id, true)));
        await Promise.all([s.refreshItems(), s.refreshSidebar()]);
        showToast(`${ids.length} 件をお気に入りに追加しました`, "success");
      },
    },
    {
      label: `${ids.length} 件のお気に入りを解除`,
      icon: <Star size={13} />,
      onClick: async () => {
        await Promise.all(ids.map((id) => api.setItemFavorite(id, false)));
        await Promise.all([s.refreshItems(), s.refreshSidebar()]);
        showToast(`${ids.length} 件のお気に入りを解除しました`, "success");
      },
    },
    { kind: "separator" },
    {
      label: `${ids.length} 件をゴミ箱へ`,
      icon: <Trash2 size={13} />,
      shortcut: "Del",
      danger: true,
      onClick: async () => {
        await Promise.all(ids.map((id) => api.deleteItem(id)));
        await Promise.all([s.refreshItems(), s.refreshSidebar()]);
        showToast(`${ids.length} 件をゴミ箱へ移動しました`, "success");
      },
    },
  ];
}

/** Build a full context-menu definition for a single item. Used by every
 *  view (Masonry / Grid / List / Explorer) so right-click is consistent. */
export function buildItemMenu(item: Item, opts: Options = {}): MenuItem[] {
  const s = useStore.getState();
  const refresh = async () => {
    await Promise.all([s.refreshItems(), s.refreshSidebar()]);
    await s.select(item.id);
  };

  const startRename = async () => {
    if (opts.onStartRename) {
      opts.onStartRename(item);
      return;
    }
    const current =
      item.sourceTitle?.trim() || item.filePath.split(/[\\/]/).pop() || "";
    const { askInput } = await import("../components/common/Dialog");
    const next = await askInput({
      title: "名前を変更",
      initial: current,
      confirmLabel: "保存",
    });
    if (next == null) return;
    const trimmed = next.trim();
    await api.setItemTitle(item.id, trimmed.length > 0 ? trimmed : null);
    await refresh();
  };

  const isImageOrVideo = item.kind === "image" || item.kind === "gif";

  return [
    {
      label: "プレビュー",
      icon: <Eye size={13} />,
      shortcut: "Space",
      onClick: async () => {
        await s.select(item.id);
        s.openLightbox();
      },
    },
    {
      label: "標準アプリで開く",
      icon: <AppWindow size={13} />,
      onClick: async () => {
        try {
          const abs = await api.resolveItemAsset(item.id, "file");
          await openPath(abs);
        } catch {}
      },
    },
    item.sourceUrl
      ? {
          label: "ソースを開く",
          icon: <ExternalLink size={13} />,
          onClick: () => openUrl(item.sourceUrl!),
        }
      : { kind: "separator" as const },
    { kind: "separator" },

    {
      label: "名前を変更",
      icon: <Pencil size={13} />,
      shortcut: "F2",
      onClick: startRename,
    },
    {
      label: "フォルダへ移動…",
      icon: <FolderInput size={13} />,
      shortcut: "M",
      onClick: () => {
        s.select(item.id);
        s.openMovePicker();
      },
    },
    { kind: "separator" },

    {
      label: item.isFavorite ? "お気に入り解除" : "お気に入り",
      icon: <Star size={13} />,
      shortcut: "F",
      onClick: async () => {
        await api.setItemFavorite(item.id, !item.isFavorite);
        await refresh();
      },
    },
    { kind: "separator" },

    {
      label: "ファイルの場所を表示",
      icon: <FolderInput size={13} />,
      onClick: () => api.revealItem(item.id),
    },
    {
      label: "ファイルパスをコピー",
      icon: <Copy size={13} />,
      onClick: async () => {
        try {
          const abs = await api.resolveItemAsset(item.id, "file");
          await writeText(abs);
          showToast("ファイルパスをコピーしました", "success");
        } catch {
          showToast("コピーできませんでした", "error");
        }
      },
    },
    item.sourceUrl
      ? {
          label: "URL をコピー",
          icon: <LinkIcon size={13} />,
          onClick: async () => {
            await writeText(item.sourceUrl!);
            showToast("URL をコピーしました", "success");
          },
        }
      : { kind: "separator" as const },
    isImageOrVideo
      ? {
          label: "ファイル名をコピー",
          icon: <ImageIcon size={13} />,
          onClick: async () => {
            const name =
              item.filePath.split(/[\\/]/).pop() ?? `item-${item.id}`;
            await writeText(name);
            showToast("ファイル名をコピーしました", "success");
          },
        }
      : { kind: "separator" as const },
    { kind: "separator" },

    {
      label: "ゴミ箱へ",
      icon: <Trash2 size={13} />,
      shortcut: "Del",
      danger: true,
      onClick: async () => {
        await api.deleteItem(item.id);
        await Promise.all([s.refreshItems(), s.refreshSidebar()]);
        showToast("ゴミ箱へ移動しました", "success");
      },
    },
  ];
}
