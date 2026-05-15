'use client';

import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { Editor } from '@tiptap/react';
import {
  X,
  GitCompare,
  MessageSquare,
  CheckCheck,
  XCircle,
  MessageSquarePlus,
} from 'lucide-react';
import type { Suggestion, Comment, CommentSeverity } from '../types';
import type { UseTrackChangesReturn } from '../hooks/useTrackChanges';
import type { UseCommentsReturn } from '../hooks/useComments';
import SuggestionItem from './SuggestionItem';
import CommentItem from './CommentItem';

export type ReviewTab = 'suggestions' | 'comments';

type SuggestionFilter = 'all' | 'human' | 'ai';
type CommentFilter = 'all' | 'open' | 'resolved';

interface ReviewPanelProps {
  activeTab: ReviewTab;
  onTabChange: (tab: ReviewTab) => void;
  onClose: () => void;
  trackChanges: UseTrackChangesReturn;
  commentsState: UseCommentsReturn;
  editor: Editor | null;
  onScrollToSuggestion?: (s: Suggestion) => void;
  onScrollToComment?: (c: Comment) => void;
  readOnly?: boolean;
  isHistoricalVersion?: boolean;
}

const ReviewPanel: React.FC<ReviewPanelProps> = ({
  activeTab,
  onTabChange,
  onClose,
  trackChanges,
  commentsState,
  editor,
  onScrollToSuggestion,
  onScrollToComment,
  readOnly = false,
  isHistoricalVersion = false,
}) => {
  // Suggestions state
  const [suggestionFilter, setSuggestionFilter] = useState<SuggestionFilter>('all');
  const { suggestions, acceptSuggestion, rejectSuggestion, acceptAll, rejectAll } = trackChanges;

  const filteredSuggestions = suggestions.filter((s) => {
    if (suggestionFilter === 'human') return !s.author.isAI;
    if (suggestionFilter === 'ai') return s.author.isAI;
    return true;
  });

  // Comments state
  const [commentFilter, setCommentFilter] = useState<CommentFilter>('all');
  const [commentText, setCommentText] = useState('');
  const [severity, setSeverity] = useState<CommentSeverity>('moderate');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const commentListRef = useRef<HTMLDivElement>(null);

  const {
    comments,
    activeCommentId,
    pendingSelectionText,
    resolveComment,
    unresolveComment,
    deleteComment,
    setSeverity: setCommentSeverity,
    addReply,
    deleteReply,
    resolveAll,
  } = commentsState;

  const filteredComments = comments.filter((c) => {
    if (commentFilter === 'open' && c.resolved) return false;
    if (commentFilter === 'resolved' && !c.resolved) return false;
    return true;
  });

  const openCount = comments.filter((c) => !c.resolved).length;

  // Auto-scroll to active comment
  useEffect(() => {
    if (!activeCommentId || !commentListRef.current) return;
    const el = commentListRef.current.querySelector(`[data-comment-id="${activeCommentId}"]`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [activeCommentId]);

  useLayoutEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = '0px';
    const nextHeight = Math.min(textarea.scrollHeight, 120);
    textarea.style.height = `${Math.max(nextHeight, 40)}px`;
  }, [commentText, pendingSelectionText]);

  const handleSubmitComment = () => {
    const text = commentText.trim();
    if (!text) return;
    commentsState.addComment(text, severity);
    setCommentText('');
    setSeverity('moderate');
  };

  return (
    <div className="w-80 border-l border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-900 flex flex-col h-full">

      {/* ═══ Tab Header — Segmented Control ═══ */}
      <div className="flex items-center justify-between px-3 py-2.5 bg-white dark:bg-stone-900 border-b border-stone-200 dark:border-stone-700">
        <div className="flex p-0.5 rounded-lg bg-stone-100 dark:bg-stone-800">
          <button
            onClick={() => onTabChange('comments')}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold rounded-md transition-all ${
              activeTab === 'comments'
                ? 'bg-white dark:bg-stone-700 text-stone-800 dark:text-stone-100 shadow-sm'
                : 'text-stone-500 dark:text-stone-400 hover:text-stone-700 dark:hover:text-stone-300'
            }`}
          >
            <MessageSquare size={12} />
            Comments
            {comments.length > 0 && (
              <span className={`ml-0.5 px-1.5 py-0.5 text-[9px] font-bold rounded-full ${
                activeTab === 'comments'
                  ? 'bg-stone-800 dark:bg-white text-white dark:text-stone-800'
                  : 'bg-stone-200 dark:bg-stone-700 text-stone-500 dark:text-stone-400'
              }`}>
                {comments.length}
              </span>
            )}
          </button>
          <button
            onClick={() => onTabChange('suggestions')}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold rounded-md transition-all ${
              activeTab === 'suggestions'
                ? 'bg-white dark:bg-stone-700 text-stone-800 dark:text-stone-100 shadow-sm'
                : 'text-stone-500 dark:text-stone-400 hover:text-stone-700 dark:hover:text-stone-300'
            }`}
          >
            <GitCompare size={12} />
            Suggestions
            {suggestions.length > 0 && (
              <span className={`ml-0.5 px-1.5 py-0.5 text-[9px] font-bold rounded-full ${
                activeTab === 'suggestions'
                  ? 'bg-stone-800 dark:bg-white text-white dark:text-stone-800'
                  : 'bg-stone-200 dark:bg-stone-700 text-stone-500 dark:text-stone-400'
              }`}>
                {suggestions.length}
              </span>
            )}
          </button>
        </div>
        <button
          onClick={onClose}
          className="p-1.5 rounded-md text-stone-400 hover:text-stone-600 dark:hover:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
        >
          <X size={14} />
        </button>
      </div>

      {/* ═══ Suggestions Tab ═══ */}
      {activeTab === 'suggestions' && (
        <>
          {/* Filter pills */}
          <div className="flex gap-1 px-3 py-2 bg-white dark:bg-stone-900 border-b border-stone-100 dark:border-stone-800">
            {(['all', 'human', 'ai'] as SuggestionFilter[]).map((mode) => (
              <button
                key={mode}
                onClick={() => setSuggestionFilter(mode)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-full border transition-colors ${
                  suggestionFilter === mode
                    ? 'bg-stone-800 dark:bg-white text-white dark:text-stone-800 border-transparent'
                    : 'text-stone-500 dark:text-stone-400 border-stone-200 dark:border-stone-700 hover:border-stone-300 dark:hover:border-stone-600'
                }`}
              >
                {mode === 'all' ? 'All' : mode === 'human' ? 'Human' : 'AI'}
              </button>
            ))}
          </div>

          {/* Suggestion list */}
          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {filteredSuggestions.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-32 text-stone-400 dark:text-stone-500">
                <GitCompare size={24} className="mb-2 opacity-40" />
                <p className="text-[12px] font-medium">No pending suggestions</p>
              </div>
            ) : (
              filteredSuggestions.map((suggestion) => (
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

          {/* Footer: Accept All / Reject All */}
          {!readOnly && suggestions.length > 0 && (
            <div className="flex gap-2 px-3 py-3 bg-white dark:bg-stone-900 border-t border-stone-200 dark:border-stone-700">
              <button
                onClick={acceptAll}
                className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 text-[11px] font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 transition-colors"
              >
                <CheckCheck size={13} />
                Accept All
              </button>
              <button
                onClick={rejectAll}
                className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 text-[11px] font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700 transition-colors"
              >
                <XCircle size={13} />
                Reject All
              </button>
            </div>
          )}
        </>
      )}

      {/* ═══ Comments Tab ═══ */}
      {activeTab === 'comments' && (
        <>
          {/* Filter row */}
          <div className="flex gap-1 px-3 py-2 bg-white dark:bg-stone-900 border-b border-stone-100 dark:border-stone-800">
            {(['all', 'open', 'resolved'] as CommentFilter[]).map((mode) => (
              <button
                key={mode}
                onClick={() => setCommentFilter(mode)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-full border transition-colors ${
                  commentFilter === mode
                    ? 'bg-stone-800 dark:bg-white text-white dark:text-stone-800 border-transparent'
                    : 'text-stone-500 dark:text-stone-400 border-stone-200 dark:border-stone-700 hover:border-stone-300 dark:hover:border-stone-600'
                }`}
              >
                {mode === 'all' ? `All (${comments.length})` : mode === 'open' ? `Open (${openCount})` : `Resolved (${comments.length - openCount})`}
              </button>
            ))}
          </div>

          {/* Composer */}
          <div className="px-3 py-3 bg-white dark:bg-stone-900 border-b border-stone-200 dark:border-stone-700">
            {/* Severity selector */}
            <div className="flex items-center gap-1 mb-2">
              <span className="text-[10px] font-semibold text-stone-400 dark:text-stone-500 uppercase tracking-wider mr-1">Severity</span>
              {(['high', 'moderate', 'low'] as CommentSeverity[]).map((sev) => {
                const cfg = {
                  high: { dot: 'bg-red-500', activeBg: 'bg-red-50 dark:bg-red-900/30 border-red-200 dark:border-red-800/40', activeText: 'text-red-700 dark:text-red-400' },
                  moderate: { dot: 'bg-amber-500', activeBg: 'bg-amber-50 dark:bg-amber-900/30 border-amber-200 dark:border-amber-800/40', activeText: 'text-amber-700 dark:text-amber-400' },
                  low: { dot: 'bg-blue-500', activeBg: 'bg-blue-50 dark:bg-blue-900/30 border-blue-200 dark:border-blue-800/40', activeText: 'text-blue-700 dark:text-blue-400' },
                }[sev];
                return (
                  <button
                    key={sev}
                    onClick={() => setSeverity(sev)}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold rounded-full border transition-colors ${
                      severity === sev
                        ? `${cfg.activeBg} ${cfg.activeText}`
                        : 'text-stone-400 dark:text-stone-500 border-stone-200 dark:border-stone-700 hover:border-stone-300'
                    }`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${cfg.dot}`} />
                    {sev.charAt(0).toUpperCase() + sev.slice(1)}
                  </button>
                );
              })}
            </div>

            <div className="flex items-end gap-2">
              <textarea
                ref={textareaRef}
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                onMouseDown={() => commentsState.captureSelection()}
                onBlur={() => { if (!commentText.trim()) commentsState.clearPendingHighlight(); }}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                    e.preventDefault();
                    handleSubmitComment();
                  }
                }}
                placeholder={pendingSelectionText ? 'Write your comment...' : 'Select text to comment'}
                rows={1}
                className="max-h-[120px] min-h-10 flex-1 resize-none overflow-y-auto rounded-lg border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800 px-3 py-2 text-[12px] leading-5 text-stone-700 dark:text-stone-200 outline-none focus:ring-1 focus:ring-stone-400 dark:focus:ring-stone-600 placeholder:text-stone-400 dark:placeholder:text-stone-500"
              />
              <button
                onClick={handleSubmitComment}
                disabled={!pendingSelectionText || !commentText.trim()}
                title="Add comment (Cmd+Enter)"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-stone-800 dark:bg-white text-white dark:text-stone-800 transition-colors hover:bg-stone-700 dark:hover:bg-stone-200 disabled:cursor-not-allowed disabled:opacity-30"
              >
                <MessageSquarePlus size={14} />
              </button>
            </div>
          </div>

          {/* Historical version banner */}
          {isHistoricalVersion && (
            <div className="mx-3 mt-2 px-3 py-2 rounded-lg bg-stone-100 dark:bg-stone-800/60 border border-stone-200 dark:border-stone-700">
              <p className="text-[11px] text-stone-500 dark:text-stone-400 leading-snug">
                Viewing a past version — comments are read-only. Open the latest version to add or reply to comments.
              </p>
            </div>
          )}

          {/* Comment list */}
          <div ref={commentListRef} className="flex-1 overflow-y-auto px-3 py-3 space-y-2.5">
            {filteredComments.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-32 text-stone-400 dark:text-stone-500">
                <MessageSquare size={24} className="mb-2 opacity-40" />
                <p className="text-[12px] font-medium">
                  {comments.length === 0 ? 'No comments yet' : 'No matching comments'}
                </p>
              </div>
            ) : (
              filteredComments.map((comment) => (
                <div key={comment.id} data-comment-id={comment.id}>
                  <CommentItem
                    comment={comment}
                    isActive={activeCommentId === comment.id}
                    onResolve={resolveComment}
                    onUnresolve={unresolveComment}
                    onDelete={deleteComment}
                    onSetSeverity={setCommentSeverity}
                    onAddReply={addReply}
                    onDeleteReply={deleteReply}
                    onScrollTo={onScrollToComment}
                    readOnly={readOnly}
                    isHistoricalVersion={isHistoricalVersion}
                  />
                </div>
              ))
            )}
          </div>

          {/* Footer: Resolve All */}
          {!readOnly && !isHistoricalVersion && openCount > 0 && (
            <div className="px-3 py-3 bg-white dark:bg-stone-900 border-t border-stone-200 dark:border-stone-700">
              <button
                onClick={resolveAll}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-[12px] font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 shadow-sm transition-all hover:shadow-md"
              >
                <CheckCheck size={14} />
                Resolve All ({openCount})
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default ReviewPanel;
