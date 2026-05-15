'use client';

import React from 'react';
import { Check, X, Sparkles, User } from 'lucide-react';
import type { Suggestion } from '../types';

interface SuggestionItemProps {
  suggestion: Suggestion;
  onAccept: (s: Suggestion) => void;
  onReject: (s: Suggestion) => void;
  onScrollTo?: (s: Suggestion) => void;
  /** Hide accept/reject buttons (e.g. for reviewers) */
  readOnly?: boolean;
}

const SuggestionItem: React.FC<SuggestionItemProps> = ({
  suggestion,
  onAccept,
  onReject,
  onScrollTo,
  readOnly = false,
}) => {
  const isInsertion = suggestion.type === 'insertion';

  return (
    <div
      className="p-3 border border-stone-200 dark:border-stone-700 rounded-lg hover:bg-stone-50 dark:hover:bg-stone-800/50 transition-colors cursor-pointer"
      onClick={() => onScrollTo?.(suggestion)}
    >
      {/* Header: author + type badge */}
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          {suggestion.author.isAI ? (
            <Sparkles size={14} className="text-violet-500" />
          ) : (
            <User size={14} className="text-stone-400" />
          )}
          <span className="text-xs font-medium text-stone-600 dark:text-stone-400">
            {suggestion.author.username}
          </span>
        </div>
        <span
          className={`text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded ${
            isInsertion
              ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400'
              : 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400'
          }`}
        >
          {isInsertion ? 'Insert' : 'Delete'}
        </span>
      </div>

      {/* Text preview */}
      <p
        className={`text-sm mb-3 line-clamp-2 ${
          isInsertion
            ? 'text-green-700 dark:text-green-400'
            : 'text-red-700 dark:text-red-400 line-through'
        }`}
      >
        {suggestion.text}
      </p>

      {/* Reason (from AI data) */}
      {suggestion.data?.reason && (
        <p className="text-xs text-stone-500 dark:text-stone-400 mb-2 italic">
          {suggestion.data.reason}
        </p>
      )}

      {/* Accept / Reject buttons — hidden for reviewers */}
      {!readOnly && (
        <div className="flex items-center gap-2">
          <button
            onClick={(e) => {
              e.stopPropagation();
              onAccept(suggestion);
            }}
            className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md bg-green-600 text-white hover:bg-green-700 transition-colors"
          >
            <Check size={12} />
            Accept
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              onReject(suggestion);
            }}
            className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md bg-red-600 text-white hover:bg-red-700 transition-colors"
          >
            <X size={12} />
            Reject
          </button>
        </div>
      )}
    </div>
  );
};

export default SuggestionItem;
