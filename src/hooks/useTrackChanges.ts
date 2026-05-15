import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Editor } from '@tiptap/react';
import { suggestChangesKey, isSuggestChangesEnabled } from '@blocknote/prosemirror-suggest-changes';
import type { Suggestion, SuggestionType, TrackChangesState } from '../types';

const AI_USERNAME = 'AI';

function extractSuggestions(editor: Editor): Suggestion[] {
  const { doc } = editor.state;
  const suggestions: Suggestion[] = [];

  doc.descendants((node, pos) => {
    if (!node.isText) return;

    // Check new library marks
    const insertMark = node.marks.find((m) => m.type.name === 'insertion');
    const deleteMark = node.marks.find((m) => m.type.name === 'deletion');
    // Check legacy marks from old library
    const legacyInsertMark = node.marks.find((m) => m.type.name === 'suggestion_insert');
    const legacyDeleteMark = node.marks.find((m) => m.type.name === 'suggestion_delete');

    const isInsert = insertMark || legacyInsertMark;
    const isDelete = deleteMark || legacyDeleteMark;
    const mark = isInsert || isDelete;
    if (!mark) return;

    const type: SuggestionType = isInsert ? 'insertion' : 'deletion';
    const suggestionId: number = mark.attrs.id ?? 0;
    const username: string = mark.attrs.username || 'User';
    const from = pos;
    const to = pos + node.nodeSize;

    suggestions.push({
      id: `${type}-${suggestionId}-${from}-${to}`,
      type,
      author: {
        username,
        isAI: username === AI_USERNAME,
      },
      text: node.text || '',
      from,
      to,
      data: { suggestionId, ...mark.attrs.data },
    });
  });

  return suggestions;
}

// Group adjacent suggestions of the same type and suggestion ID
function groupSuggestions(suggestions: Suggestion[]): Suggestion[] {
  if (suggestions.length === 0) return [];

  const grouped: Suggestion[] = [];
  let current = { ...suggestions[0] };

  for (let i = 1; i < suggestions.length; i++) {
    const next = suggestions[i];
    if (
      next.type === current.type &&
      next.data?.suggestionId === current.data?.suggestionId &&
      next.from === current.to
    ) {
      // Merge adjacent with same suggestion ID
      current = {
        ...current,
        to: next.to,
        text: current.text + next.text,
        id: `${current.type}-${current.data?.suggestionId}-${current.from}-${next.to}`,
      };
    } else {
      grouped.push(current);
      current = { ...next };
    }
  }
  grouped.push(current);
  return grouped;
}

export function useTrackChanges(editor: Editor | null) {
  const [enabled, setEnabled] = useState(false);
  const [showPanel, setShowPanel] = useState(false);
  const [rawSuggestions, setRawSuggestions] = useState<Suggestion[]>([]);
  const scheduledExtractRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Extract suggestions with coalescing (avoid full-doc scans for every transaction).
  useEffect(() => {
    if (!editor) return;

    const runExtraction = () => {
      const next = extractSuggestions(editor);

      setRawSuggestions((prev) => {
        if (prev.length !== next.length) return next;
        for (let i = 0; i < prev.length; i++) {
          if (prev[i].from !== next[i].from || prev[i].to !== next[i].to || prev[i].text !== next[i].text || prev[i].type !== next[i].type) {
            return next;
          }
        }
        return prev; // no change, skip re-render
      });
    };

    const scheduleExtraction = () => {
      if (scheduledExtractRef.current) return;
      scheduledExtractRef.current = setTimeout(() => {
        scheduledExtractRef.current = null;
        runExtraction();
      }, 80);
    };

    // Initial extraction
    runExtraction();

    editor.on('transaction', scheduleExtraction);
    return () => {
      editor.off('transaction', scheduleExtraction);
      if (scheduledExtractRef.current) {
        clearTimeout(scheduledExtractRef.current);
        scheduledExtractRef.current = null;
      }
    };
  }, [editor]);

  // Sync enabled state from plugin state
  useEffect(() => {
    if (!editor) return;

    const syncState = () => {
      const isEnabled = isSuggestChangesEnabled(editor.state);
      setEnabled((prev) => (prev === isEnabled ? prev : isEnabled));
    };

    syncState();
    editor.on('transaction', syncState);
    return () => {
      editor.off('transaction', syncState);
    };
  }, [editor]);

  const suggestions = useMemo(() => groupSuggestions(rawSuggestions), [rawSuggestions]);

  const toggleSuggestionMode = useCallback(() => {
    if (!editor) return;
    if (enabled) {
      editor.commands.disableSuggestionMode();
    } else {
      editor.commands.enableSuggestionMode();
    }
  }, [editor, enabled]);

  const acceptSuggestion = useCallback(
    (suggestion: Suggestion) => {
      if (!editor) return;
      const suggestionId = suggestion.data?.suggestionId as number | undefined;
      if (suggestionId != null) {
        editor.commands.acceptSuggestionById(suggestionId);
      }
    },
    [editor]
  );

  const rejectSuggestion = useCallback(
    (suggestion: Suggestion) => {
      if (!editor) return;
      const suggestionId = suggestion.data?.suggestionId as number | undefined;
      if (suggestionId != null) {
        editor.commands.rejectSuggestionById(suggestionId);
      }
    },
    [editor]
  );

  const acceptAll = useCallback(() => {
    if (!editor) return;
    editor.commands.acceptAllSuggestions();
  }, [editor]);

  const rejectAll = useCallback(() => {
    if (!editor) return;
    editor.commands.rejectAllSuggestions();
  }, [editor]);

  const trackChanges: TrackChangesState & {
    toggleSuggestionMode: () => void;
    acceptSuggestion: (s: Suggestion) => void;
    rejectSuggestion: (s: Suggestion) => void;
    acceptAll: () => void;
    rejectAll: () => void;
    setShowPanel: (show: boolean) => void;
  } = useMemo(
    () => ({
      enabled,
      suggestions,
      showPanel,
      suggestionCount: suggestions.length,
      toggleSuggestionMode,
      acceptSuggestion,
      rejectSuggestion,
      acceptAll,
      rejectAll,
      setShowPanel,
    }),
    [enabled, suggestions, showPanel, toggleSuggestionMode, acceptSuggestion, rejectSuggestion, acceptAll, rejectAll]
  );

  return trackChanges;
}

export type UseTrackChangesReturn = ReturnType<typeof useTrackChanges>;
