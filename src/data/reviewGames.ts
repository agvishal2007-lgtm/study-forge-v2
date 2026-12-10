export type SortItem = { item: string; category: string };

export function readSortItems(text: string): { items: SortItem[]; error?: string } {
  const items: SortItem[] = [];
  const labels = new Map<string, string>();
  const assigned = new Map<string, string>();
  const lines = text.split(/\r?\n/);
  const key = (s: string) => s.normalize('NFKC').replace(/\s+/g, ' ').toLowerCase();
  for (const [index, line] of lines.entries()) {
    if (!line.trim()) continue;
    const parts = line.split('|').map(part => part.trim());
    if (parts.length !== 2 || !parts[0] || !parts[1]) return { items: [], error: 'Line ' + (index + 1) + ' needs one category, a |, and one item.' };
    const [category, item] = parts, categoryKey = key(category), itemKey = key(item);
    if (category.length > 70 || item.length > 240) return { items: [], error: 'Line ' + (index + 1) + ' is too long. Use up to 70 characters for a category and 240 for an item.' };
    if (assigned.has(itemKey)) {
      if (assigned.get(itemKey) !== categoryKey) return { items: [], error: 'Line ' + (index + 1) + ' assigns an item to two categories. Give each item one category.' };
      continue;
    }
    if (!labels.has(categoryKey)) labels.set(categoryKey, category);
    assigned.set(itemKey, categoryKey);
    items.push({ category: labels.get(categoryKey)!, item });
    if (items.length > 40 || labels.size > 10) return { items: [], error: 'Use up to 40 items and 10 categories in a round.' };
  }
  if (items.length < 2 || labels.size < 2) return { items: [], error: 'Add at least two items in two different categories.' };
  return { items };
}

export function shuffleReviewItems<T>(items: readonly T[], random = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
