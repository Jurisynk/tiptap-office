'use client';

import React from 'react';
import { MessageSquarePlus, Sparkles, User } from 'lucide-react';
import { Editor } from '@tiptap/react';
import type { UseCommentsReturn } from '../hooks/useComments';

export type CommentFilter = 'all' | 'human' | 'ai';

interface CommentsToolbarProps {
  comments: UseCommentsReturn;
  editor: Editor;
  filter?: CommentFilter;
  onFilterChange?: (filter: CommentFilter) => void;
}

const CommentsToolbar: React.FC<CommentsToolbarProps> = ({
  comments,
  editor,
  filter = 'all',
  onFilterChange,
}) => {
  const { from, to } = editor.state.selection;
  const hasSelection = from !== to;

  const humanCount = comments.comments.filter((c) => !c.author.isAI).length;
  const aiCount = comments.comments.filter((c) => c.author.isAI).length;
  const hasMultipleSources = humanCount > 0 && aiCount > 0;

  return (
    <div className="flex items-center gap-1">
      {/* Add Comment */}
      <button
        onMouseDown={(e) => {
          // Prevent this button from stealing focus/selection from the editor
          e.preventDefault();
          if (hasSelection) {
            comments.captureSelection();
            comments.setShowPanel(true);
          }
        }}
        disabled={!hasSelection}
        title={hasSelection ? 'Add Comment' : 'Select text to comment'}
        className={`
          p-2 rounded-md transition-colors
          ${!hasSelection ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}
          text-stone-600 dark:text-stone-400 hover:bg-stone-200 dark:hover:bg-stone-700
        `}
      >
        <MessageSquarePlus size={18} className="text-amber-600 dark:text-amber-400" />
      </button>

      {/* Comment count badge */}
      {comments.commentCount > 0 && (
        <span className="ml-1 px-2 py-0.5 text-xs font-medium rounded-full bg-stone-200 dark:bg-stone-700 text-stone-600 dark:text-stone-300">
          {comments.commentCount}
        </span>
      )}

      {/* Filter toggle — only show when both AI and human comments exist */}
      {hasMultipleSources && onFilterChange && (
        <div className="ml-2 flex items-center rounded-md border border-stone-200 dark:border-stone-700 overflow-hidden">
          <button
            onClick={() => onFilterChange('all')}
            className={`px-2 py-1 text-[10px] font-medium transition-colors ${
              filter === 'all'
                ? 'bg-stone-800 text-white dark:bg-white dark:text-stone-800'
                : 'text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800'
            }`}
          >
            All
          </button>
          <button
            onClick={() => onFilterChange('human')}
            className={`px-2 py-1 text-[10px] font-medium transition-colors flex items-center gap-1 ${
              filter === 'human'
                ? 'bg-stone-800 text-white dark:bg-white dark:text-stone-800'
                : 'text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800'
            }`}
          >
            <User size={9} />
            {humanCount}
          </button>
          <button
            onClick={() => onFilterChange('ai')}
            className={`px-2 py-1 text-[10px] font-medium transition-colors flex items-center gap-1 ${
              filter === 'ai'
                ? 'bg-amber-600 text-white dark:bg-amber-500 dark:text-white'
                : 'text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800'
            }`}
          >
            <Sparkles size={9} />
            {aiCount}
          </button>
        </div>
      )}
    </div>
  );
};

export default CommentsToolbar;
