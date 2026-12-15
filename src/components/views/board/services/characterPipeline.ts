import { api } from "../../../../api";
import { useStore } from "../../../../store";
import { imgId } from "../boardModel";
import { syncAnnotationsToDb } from "../boardMetaDb";
import { buildTemplate } from "../boardTemplates";

/**
 * Industry-aligned character design pipeline (Tatiana Naji + Pablander +
 * 3dtotal Tarrant + アトムストーリー). One action that scaffolds the
 * full set of boards a character designer typically maintains, along
 * with a parent folder so item imports tagged for that character live
 * next to their boards.
 *
 * Boards created (under a `キャラ_<name>` parent board so the user can
 * navigate hierarchically):
 *
 *   1. 01_mood        — atmospheric early references, intentionally
 *                       light on specifics (the "don't reference yet"
 *                       phase).
 *   2. 02_silhouette  — silhouette / pose explorations.
 *   3. 03_anatomy     — body structure, fabric folds, accessory shapes.
 *   4. 04_outfit      — outfit + props references, the always-on-top
 *                       board users keep open while painting.
 *   5. 05_color       — palette extraction + 3-color scheme.
 *   6. 06_turnaround  — final 4-view model sheet (uses the
 *                       characterTurnaround template).
 *   7. 00_bible       — single-board comprehensive Character Bible
 *                       (uses characterBible template) — pinned as
 *                       the project's source of truth.
 */
export interface CreateCharacterArgs {
  name: string;
  /** Library to create everything under. Falls back to active library. */
  libraryId?: number | null;
}

export interface CreateCharacterResult {
  folderId: number | null;
  boardIds: { name: string; id: number }[];
  bibleBoardId: number | null;
}

// Each board now ships with its own dedicated template — fully laid out
// frames, color-coded stickies, reference-image zones, palette swatches,
// and workflow guidance. The user opens any board and immediately sees
// a complete, professional starting point rather than an empty canvas.
const BOARDS = [
  { suffix: "00_bible", template: "characterBible" as const },
  { suffix: "01_mood", template: "characterMood" as const },
  { suffix: "02_silhouette", template: "characterSilhouette" as const },
  { suffix: "03_anatomy", template: "characterAnatomy" as const },
  { suffix: "04_outfit", template: "characterOutfit" as const },
  { suffix: "05_color", template: "characterColor" as const },
  { suffix: "06_turnaround", template: "characterTurnaround" as const },
] as const;

export async function createCharacterPipeline(
  args: CreateCharacterArgs,
): Promise<CreateCharacterResult> {
  const name = args.name.trim();
  if (!name) throw new Error("キャラ名が空です");
  const libId = args.libraryId ?? useStore.getState().activeLibraryId ?? null;

  // Parent board container. We model "character pipeline" with a board
  // tree: a top-level placeholder board with the character's name as
  // a navigation anchor, and the actual workflow boards as its
  // children via parentId. Boards already support nesting via
  // setBoardParent.
  let parentId: number | null = null;
  try {
    parentId = await api.createBoard(`キャラ_${name}`, libId, null);
  } catch (e) {
    console.error("createBoard parent failed", e);
  }

  const boardIds: { name: string; id: number }[] = [];
  let bibleBoardId: number | null = null;

  for (const def of BOARDS) {
    const boardName = `${name}_${def.suffix}`;
    let id: number;
    try {
      id = await api.createBoard(boardName, libId, parentId);
    } catch (e) {
      console.error("createBoard child failed", boardName, e);
      continue;
    }
    boardIds.push({ name: boardName, id });

    // Every phase board now has its own dedicated template, so the loop
    // just builds and persists. The user opens any board and immediately
    // sees a complete, professional workspace rather than a blank canvas.
    const anns = buildTemplate(def.template, {
      origin: { x: 100, y: 120 },
      zBase: Math.floor(Date.now() / 1000),
    });
    try {
      await syncAnnotationsToDb(id, anns);
    } catch (e) {
      console.error("syncAnnotationsToDb failed", boardName, e);
    }
    if (def.template === "characterBible") bibleBoardId = id;
  }

  // Refresh sidebar so the new boards show up immediately.
  await useStore.getState().refreshSidebar();

  return { folderId: parentId, boardIds, bibleBoardId };
}

void imgId;
