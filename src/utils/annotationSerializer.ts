/**
 * Serializes comments and suggestions into structured annotation payloads
 * for the AI editing pipeline, mapping ProseMirror positions to synkIds.
 */

import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { Comment, Suggestion } from '../types';
import { NODE_ID_ATTR, resolvePositionToSynkId } from './nodeIdUtils';

export interface CommentAnnotation {
  id: string;
  author: string;
  text: string;
  replies: Array<{ author: string; text: string }>;
  resolved: boolean;
  targetSynkId: string;
  selectedText: string;
}

export interface SuggestionAnnotation {
  id: string;
  type: 'insertion' | 'deletion';
  author: string;
  text: string;
  targetSynkId: string;
  reason?: string;
}

export interface DocumentAnnotations {
  comments: CommentAnnotation[];
  suggestions: SuggestionAnnotation[];
}

/**
 * Build the annotations payload from current comments and suggestions,
 * resolving their ProseMirror positions to paragraph synkIds.
 */
export function buildAnnotationsPayload(
  doc: ProseMirrorNode,
  comments: Comment[],
  suggestions: Suggestion[]
): DocumentAnnotations {
  const commentAnnotations: CommentAnnotation[] = [];
  for (const c of comments) {
    if (c.resolved) continue;
    const targetSynkId = resolvePositionToSynkId(doc, c.from);
    if (!targetSynkId) continue;

    commentAnnotations.push({
      id: c.id,
      author: c.author.username,
      text: c.text,
      replies: c.replies.map((r) => ({
        author: r.author.username,
        text: r.text,
      })),
      resolved: c.resolved,
      targetSynkId,
      selectedText: c.selectedText,
    });
  }

  const suggestionAnnotations: SuggestionAnnotation[] = [];
  for (const s of suggestions) {
    const targetSynkId = resolvePositionToSynkId(doc, s.from);
    if (!targetSynkId) continue;

    suggestionAnnotations.push({
      id: s.id,
      type: s.type,
      author: s.author.username,
      text: s.text,
      targetSynkId,
      reason: s.data?.reason as string | undefined,
    });
  }

  return { comments: commentAnnotations, suggestions: suggestionAnnotations };
}

/**
 * Collect every synkId borne by a node whose position falls within [from, to].
 * Used by the agent's read_section tool to filter the document-wide annotations
 * payload down to just the comments/suggestions anchored inside the requested
 * section's range.
 */
export function collectSynkIdsInRange(
  doc: ProseMirrorNode,
  from: number,
  to: number
): Set<string> {
  const ids = new Set<string>();
  doc.nodesBetween(from, to, (node) => {
    const id = node.attrs?.[NODE_ID_ATTR];
    if (typeof id === 'string') ids.add(id);
  });
  return ids;
}
