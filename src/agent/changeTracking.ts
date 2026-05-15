/**
 * Suggestion-mode id tracking — see spec §8.2.
 *
 * Each agent edit dispatch is rewritten by `withSuggestChanges` into
 * insertion / deletion / modification marks bearing a stable numeric `id`.
 * We snapshot the set of ids before and after a dispatch, then diff to
 * learn which ids the tool created.
 */

import type { Node as ProseMirrorNode } from '@tiptap/pm/model';

const TRACKED_MARK_NAMES = new Set<string>(['insertion', 'deletion', 'modification']);

export function collectSuggestionIds(doc: ProseMirrorNode): Set<number> {
  const ids = new Set<number>();
  doc.descendants((node) => {
    for (const mark of node.marks) {
      if (TRACKED_MARK_NAMES.has(mark.type.name)) {
        const id = mark.attrs.id;
        if (typeof id === 'number') ids.add(id);
      }
    }
  });
  return ids;
}

export function diffSuggestionIds(before: Set<number>, after: Set<number>): number[] {
  const added: number[] = [];
  for (const id of after) {
    if (!before.has(id)) added.push(id);
  }
  return added;
}
