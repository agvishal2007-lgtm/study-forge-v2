import type { CitationPart, CitationStyle } from './citationRules';
import { getDb, notifyChanged } from './db';
import { tidyListName } from './listRules';
import { cleanResearchClaim, researchSourceUrl } from './researchSourceRules';
import type { SyncedValue } from './types';

const LIST = 'citation-list:';
const ENTRY = 'citation-entry:';

export interface ResearchSource {
  assignmentId: string;
  url: string;
  claim: string;
}

export interface SavedCitation {
  id: string;
  style: CitationStyle;
  parts: CitationPart[];
  research?: ResearchSource;
}

export interface CitationList {
  id: string;
  name: string;
  citations: SavedCitation[];
}

interface EntryValue extends Omit<SavedCitation, 'id'> { listId: string }

function savedList({ id, value }: SyncedValue): CitationList[] {
  return id.startsWith(LIST) && typeof value === 'string' ? [{ id, name: value, citations: [] }] : [];
}

function savedEntry({ id, value }: SyncedValue): (SavedCitation & { listId: string })[] {
  if (!id.startsWith(ENTRY) || !value || typeof value !== 'object') return [];
  const entry = value as EntryValue;
  if (typeof entry.listId !== 'string' || !Array.isArray(entry.parts)) return [];
  const { research: candidate, ...rest } = entry;
  const url = typeof candidate?.url === 'string' ? researchSourceUrl(candidate.url) : null;
  const research = url && typeof candidate?.assignmentId === 'string' && typeof candidate.claim === 'string'
    ? { assignmentId: candidate.assignmentId, url, claim: cleanResearchClaim(candidate.claim) } : undefined;
  return [{ ...rest, id, research }];
}

export async function listCitationLists(): Promise<CitationList[]> {
  const records = await (await getDb()).getAll('studyState');
  const lists = new Map(records.flatMap(savedList).map((list) => [list.id, list]));
  for (const { listId, ...entry } of records.flatMap(savedEntry)) lists.get(listId)?.citations.push(entry);
  for (const list of lists.values()) list.citations.sort((a, b) => citationText(a.parts).localeCompare(citationText(b.parts)));
  return [...lists.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export async function saveCitationList(name: string, id?: string): Promise<string> {
  const clean = tidyListName(name);
  if (!clean) throw new Error('Give the list a name.');
  const tx = (await getDb()).transaction('studyState', 'readwrite');
  const records = await tx.store.getAll();
  const current = records.find((entry) => entry.id === id && savedList(entry).length > 0);
  if (id && !current) {
    await tx.done;
    throw new Error('This citation list no longer exists.');
  }
  const lists = records.flatMap(savedList);
  if (lists.some((list) => list.id !== id && list.name.toLowerCase() === clean.toLowerCase())) {
    await tx.done;
    throw new Error('A citation list already has that name.');
  }
  const listId = id ?? LIST + crypto.randomUUID();
  await tx.store.put({ id: listId, value: clean, updatedAt: Math.max(Date.now(), (current?.updatedAt ?? 0) + 1) });
  await tx.done;
  notifyChanged();
  return listId;
}

const citationText = (parts: CitationPart[]) => parts.map((part) => part.text).join('').trim();

export async function addSavedCitation(listId: string, style: CitationStyle, parts: CitationPart[], research?: ResearchSource): Promise<void> {
  const url = research ? researchSourceUrl(research.url) : null;
  if (research && !url) throw new Error('Use a public HTTPS page link without a password or access token.');
  const tx = (await getDb()).transaction(['studyState', 'plannerItems'], 'readwrite');
  const store = tx.objectStore('studyState');
  const [records, assignment] = await Promise.all([
    store.getAll(),
    research ? tx.objectStore('plannerItems').get(research.assignmentId) : Promise.resolve(undefined),
  ]);
  if (research && !assignment) {
    await tx.done;
    throw new Error('Choose an assignment that still exists.');
  }
  const linked = research && url ? { ...research, url, claim: cleanResearchClaim(research.claim) } : undefined;
  if (!records.flatMap(savedList).some((list) => list.id === listId)) {
    await tx.done;
    throw new Error('Choose a citation list that still exists.');
  }
  const text = citationText(parts);
  if (records.flatMap(savedEntry).some((entry) => entry.listId === listId && entry.style === style && entry.research?.assignmentId === linked?.assignmentId && citationText(entry.parts) === text)) {
    await tx.done;
    throw new Error('This citation is already in that list.');
  }
  await store.add({ id: ENTRY + crypto.randomUUID(), value: { listId, style, parts, ...(linked ? { research: linked } : {}) }, updatedAt: Date.now() });
  await tx.done;
  notifyChanged();
}

export async function removeSavedCitation(id: string): Promise<void> {
  if (!id.startsWith(ENTRY)) throw new Error('This saved citation could not be found.');
  await (await getDb()).delete('studyState', id);
  notifyChanged();
}

/** Copy rich text where available, and fall back to a plain bibliography. */
export async function copyCitations(citations: CitationPart[][]): Promise<string> {
  const paragraphs = document.createElement('div');
  for (const parts of citations) {
    const paragraph = document.createElement('p');
    for (const part of parts) {
      if (part.italic) {
        const em = document.createElement('em');
        em.textContent = part.text;
        paragraph.append(em);
      } else paragraph.append(part.text);
    }
    paragraphs.append(paragraph);
  }
  const plain = citations.map(citationText).join('\n\n');
  try {
    await navigator.clipboard.write([new ClipboardItem({
      'text/plain': new Blob([plain], { type: 'text/plain' }),
      'text/html': new Blob([paragraphs.innerHTML], { type: 'text/html' }),
    })]);
    return 'Copied.';
  } catch {
    await navigator.clipboard.writeText(plain);
    return 'Copied as plain text. Apply the italics shown in Study Forge.';
  }
}
