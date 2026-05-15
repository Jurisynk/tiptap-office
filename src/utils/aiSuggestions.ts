import { Editor } from '@tiptap/react';
import {
  isSuggestChangesEnabled,
  enableSuggestChanges,
  disableSuggestChanges,
} from '@blocknote/prosemirror-suggest-changes';

/**
 * Apply an AI-generated text suggestion as a tracked change.
 * The suggestion appears as a reviewable change the user can accept/reject.
 *
 * Temporarily enables suggest-changes mode (if not already on), performs the
 * replacement, then restores the original mode. The dispatchTransaction wrapper
 * automatically converts the replacement into insertion/deletion marks.
 */
export function applyAISuggestion(
  editor: Editor,
  suggestion: {
    textToReplace: string;
    textReplacement: string;
    reason?: string;
    textBefore?: string;
    textAfter?: string;
  }
): boolean {
  const { state, view } = editor;
  const { doc, schema } = state;

  // Find the text to replace in the document
  const docText = doc.textContent;
  let searchIndex = -1;

  // Try to locate using context (textBefore + textToReplace + textAfter)
  if (suggestion.textBefore || suggestion.textAfter) {
    const context = (suggestion.textBefore || '') + suggestion.textToReplace + (suggestion.textAfter || '');
    const contextIndex = docText.indexOf(context);
    if (contextIndex >= 0) {
      searchIndex = contextIndex + (suggestion.textBefore?.length || 0);
    }
  }

  // Fallback: direct search
  if (searchIndex < 0) {
    searchIndex = docText.indexOf(suggestion.textToReplace);
  }

  if (searchIndex < 0) return false;

  // Convert text offset to ProseMirror position by walking the doc
  let from = 0;
  let charCount = 0;
  let found = false;
  doc.descendants((node, pos) => {
    if (found) return false;
    if (node.isText) {
      const text = node.text || '';
      if (charCount + text.length > searchIndex) {
        from = pos + (searchIndex - charCount);
        found = true;
        return false;
      }
      charCount += text.length;
    }
    return true;
  });

  if (!found) return false;

  const to = from + suggestion.textToReplace.length;

  // Enable suggest-changes mode temporarily so the dispatch wrapper
  // converts this edit into insertion/deletion marks
  const wasEnabled = isSuggestChangesEnabled(view.state);
  if (!wasEnabled) {
    enableSuggestChanges(view.state, view.dispatch);
  }

  // Perform the replacement — the dispatch wrapper intercepts this
  // and transforms it into a suggestion transaction with marks
  const tr = view.state.tr.replaceWith(
    from,
    to,
    suggestion.textReplacement ? schema.text(suggestion.textReplacement) : []
  );
  view.dispatch(tr);

  // Restore previous mode
  if (!wasEnabled) {
    disableSuggestChanges(view.state, view.dispatch);
  }

  return true;
}

/**
 * Apply multiple AI suggestions to the document.
 * Applies them in order; each suggestion should have enough context
 * (textBefore/textAfter) to locate the correct position.
 */
export function applyAISuggestions(
  editor: Editor,
  suggestions: Array<{
    textToReplace: string;
    textReplacement: string;
    reason?: string;
    textBefore?: string;
    textAfter?: string;
  }>
): { applied: number; failed: number } {
  let applied = 0;
  let failed = 0;

  for (const suggestion of suggestions) {
    const success = applyAISuggestion(editor, suggestion);
    if (success) {
      applied++;
    } else {
      failed++;
    }
  }

  return { applied, failed };
}
