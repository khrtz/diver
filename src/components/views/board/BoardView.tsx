import { useState } from "react";
import { Plus, Layers } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useStore } from "../../../store";
import { api } from "../../../api";
import BoardCanvas from "./BoardCanvas";
import BoardItemPicker from "../../dialogs/BoardItemPicker";
import type { BoardItem } from "../../../types";

interface Props {
  boardId: number;
}

export default function BoardView({ boardId }: Props) {
  const { t } = useTranslation();
  const items = useStore((s) => s.items);
  const placements = useStore((s) => s.boardItems);
  const refreshItems = useStore((s) => s.refreshItems);
  const refreshSidebar = useStore((s) => s.refreshSidebar);
  const boards = useStore((s) => s.boards);

  const [pickerOpen, setPickerOpen] = useState(false);

  const board = boards.find((b) => b.id === boardId);

  const onPlacementsChange = (next: BoardItem[]) => {
    // Optimistic local update — store gets refreshed when persistence acks.
    useStore.setState({ boardItems: next });
  };

  const onRemoveSelected = async (ids: number[]) => {
    for (const id of ids) {
      try {
        await api.removeItemFromBoard(boardId, id);
      } catch (e) {
        console.error("removeItemFromBoard failed", e);
      }
    }
    await refreshItems();
    await refreshSidebar();
  };

  const onBringForward = async () => {
    if (placements.length === 0) return;
    const max = placements.reduce((m, p) => Math.max(m, p.zOrder), 0);
    // Move all selected to z = max + 1 (they keep their relative order)
    // For now this is a no-op stub since selection lives in canvas state.
    // TODO: lift selection to store if we want toolbar z-order control.
    void max;
  };
  void onBringForward;

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b border-[var(--border)] bg-[var(--panel)] px-3 py-2">
        <Layers size={14} className="text-[var(--text-dim)]" />
        <div className="text-[13px] font-medium text-[var(--text)]">
          {board?.name ?? t("sidebar.boards", { defaultValue: "ボード" })}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <button
            onClick={() => setPickerOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent)] px-2.5 py-1 text-[12px] font-medium text-white hover:bg-[var(--accent-hover)]"
          >
            <Plus size={12} />
            {t("board.addImages", { defaultValue: "画像を追加" })}
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-hidden">
        <BoardCanvas
          boardId={boardId}
          items={items}
          placements={placements}
          onPlacementsChange={onPlacementsChange}
          onRemoveSelected={onRemoveSelected}
        />
      </div>

      <BoardItemPicker
        open={pickerOpen}
        boardId={boardId}
        onClose={() => setPickerOpen(false)}
        onAdded={async () => {
          await refreshItems();
          await refreshSidebar();
        }}
      />
    </div>
  );
}
