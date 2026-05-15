'use client';

import React, { useState } from 'react';
import { X, CheckCheck, XCircle, GitCompare } from 'lucide-react';
import type { Suggestion } from '../types';
import type { UseTrackChangesReturn } from '../hooks/useTrackChanges';
import SuggestionItem from './SuggestionItem';

type FilterMode = 'all' | 'human' | 'ai';

interface SuggestionsPanelProps {
  trackChanges: UseTrackChangesReturn;
  onScrollToSuggestion?: (s: Suggestion) => void;
  /** Hide accept/reject actions (e.g. for reviewers) */
  readOnly?: boolean;
}

const SuggestionsPanel: React.FC<SuggestionsPanelProps> = ({
  trackChanges,
  onScrollToSuggestion,
  readOnly = false,
}) => {
  const [filter, setFilter] = useState<FilterMode>('all');

  const { suggestions, acceptSuggestion, rejectSuggestion, acceptAll, rejectAll, setShowPanel } =
    trackChanges;

  const filtered = suggestions.filter((s) => {
    if (filter === 'human') return !s.author.isAI;
    if (filter === 'ai') return s.author.isAI;
    return true;
  });

  return (
    <div className="w-80 border-l border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-stone-200 dark:border-stone-700">
        <div className="flex items-center gap-2">
          <GitCompare size={16} className="text-stone-500" />
          <span className="text-sm font-semibold text-stone-800 dark:text-stone-200">
            Suggestions
          </span>
          {suggestions.length > 0 && (
            <span className="px-1.5 py-0.5 text-xs font-medium rounded-full bg-stone-200 dark:bg-stone-700 text-stone-600 dark:text-stone-300">
              {suggestions.length}
            </span>
          )}
        </div>
        <button
          onClick={() => setShowPanel(false)}
          className="p-1 rounded-md text-stone-400 hover:text-stone-600 dark:hover:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
        >
          <X size={16} />
        </button>
      </div>

      {/* Filter tabs */}
      <div className="flex gap-1 px-4 py-2 border-b border-stone-100 dark:border-stone-800">
        {(['all', 'human', 'ai'] as FilterMode[]).map((mode) => (
          <button
            key={mode}
            onClick={() => setFilter(mode)}
            className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
              filter === mode
                ? 'bg-[#111111] text-white'
                : 'text-stone-500 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800'
            }`}
          >
            {mode === 'all' ? 'All' : mode === 'human' ? 'Human' : 'AI'}
          </button>
        ))}
      </div>

      {/* Suggestion list */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-32 text-stone-400 dark:text-stone-500">
            <GitCompare size={24} className="mb-2 opacity-50" />
            <p className="text-sm">No pending suggestions</p>
          </div>
        ) : (
          filtered.map((suggestion) => (
            <SuggestionItem
              key={suggestion.id}
              suggestion={suggestion}
              onAccept={acceptSuggestion}
              onReject={rejectSuggestion}
              onScrollTo={onScrollToSuggestion}
              readOnly={readOnly}
            />
          ))
        )}
      </div>

      {/* Footer: Accept All / Reject All — hidden for reviewers */}
      {!readOnly && suggestions.length > 0 && (
        <div className="flex gap-2 px-4 py-3 border-t border-stone-200 dark:border-stone-700">
          <button
            onClick={acceptAll}
            className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-green-600 text-white hover:bg-green-700 transition-colors"
          >
            <CheckCheck size={14} />
            Accept All
          </button>
          <button
            onClick={rejectAll}
            className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-red-600 text-white hover:bg-red-700 transition-colors"
          >
            <XCircle size={14} />
            Reject All
          </button>
        </div>
      )}
    </div>
  );
};

export default SuggestionsPanel;
