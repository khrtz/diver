import type { Item } from "../types";

export type Card =
  | { kind: "single"; key: string; item: Item }
  | { kind: "group"; key: string; sourceUrl: string; items: Item[] };

/**
 * Bucket items that share a non-empty `sourceUrl` into group cards.
 * The first occurrence of each group keeps its position; subsequent items in
 * the same group are absorbed into that card. Items without a sourceUrl, or
 * with a sourceUrl that appears only once, become single cards.
 */
export function groupCards(items: Item[], enabled: boolean): Card[] {
  if (!enabled) {
    return items.map((it) => ({ kind: "single", key: `i-${it.id}`, item: it }));
  }

  const counts = new Map<string, number>();
  for (const it of items) {
    if (it.sourceUrl) counts.set(it.sourceUrl, (counts.get(it.sourceUrl) ?? 0) + 1);
  }

  const groups = new Map<string, Item[]>();
  const out: Card[] = [];

  for (const it of items) {
    const url = it.sourceUrl;
    if (url && (counts.get(url) ?? 0) > 1) {
      const existing = groups.get(url);
      if (existing) {
        existing.push(it);
        continue;
      }
      const arr = [it];
      groups.set(url, arr);
      out.push({ kind: "group", key: `g-${url}`, sourceUrl: url, items: arr });
    } else {
      out.push({ kind: "single", key: `i-${it.id}`, item: it });
    }
  }
  return out;
}
