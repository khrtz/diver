export const DND_MIME = "application/x-imagebox-ids";

export function setDragIds(e: React.DragEvent, ids: number[]) {
  e.dataTransfer.setData(DND_MIME, JSON.stringify({ ids }));
  e.dataTransfer.effectAllowed = "copyMove";
}

export function getDragIds(e: React.DragEvent): number[] | null {
  const raw = e.dataTransfer.getData(DND_MIME);
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    if (Array.isArray(v.ids)) return v.ids as number[];
  } catch {}
  return null;
}

export function isDragWithIds(e: React.DragEvent): boolean {
  return e.dataTransfer.types.includes(DND_MIME);
}
