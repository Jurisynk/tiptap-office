'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Check, Trash2, User, Send, RotateCcw, X, Sparkles, Lock } from 'lucide-react';
import type { Comment, CommentSeverity } from '../types';
import type { UseCommentsReturn } from '../hooks/useComments';

const SEVERITY_COLORS: Record<CommentSeverity, string> = {
  high: 'bg-red-500',
  moderate: 'bg-amber-500',
  low: 'bg-blue-500',
};

const SEVERITY_LABELS: Record<CommentSeverity, string> = {
  high: 'High',
  moderate: 'Moderate',
  low: 'Low',
};

interface InlineCommentPopoverProps {
  comment: Comment;
  position: { top: number; left: number };
  comments: UseCommentsReturn;
  onClose: () => void;
  readOnly?: boolean;
  isHistoricalVersion?: boolean;
}

function timeAgo(dateStr: string): string {
  const now = Date.now();
  const then = new Date(dateStr).getTime();
  const diff = Math.floor((now - then) / 1000);
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

const InlineCommentPopover: React.FC<InlineCommentPopoverProps> = ({
  comment,
  position,
  comments,
  onClose,
  readOnly = false,
  isHistoricalVersion = false,
}) => {
  const [replyText, setReplyText] = useState('');
  const [showReplyInput, setShowReplyInput] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const isAI = comment.author.isAI;
  const isFullyReadOnly = readOnly || isHistoricalVersion;
  const severity = comment.severity || 'moderate';

  // Close on click outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        // Don't close if clicking on another comment highlight — let the new click handler take over
        const target = e.target as HTMLElement;
        if (target.closest('.comment-highlight') || target.classList.contains('comment-dot')) return;
        onClose();
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [onClose]);

  // Focus reply input when shown
  useEffect(() => {
    if (showReplyInput && inputRef.current) {
      inputRef.current.focus();
    }
  }, [showReplyInput]);

  const handleSubmitReply = useCallback(() => {
    if (!replyText.trim()) return;
    comments.addReply(comment.id, replyText.trim());
    setReplyText('');
    setShowReplyInput(false);
  }, [replyText, comments, comment.id]);

  const cycleSeverity = () => {
    const order: CommentSeverity[] = ['low', 'moderate', 'high'];
    const idx = order.indexOf(severity);
    const next = order[(idx + 1) % order.length];
    comments.setSeverity(comment.id, next);
  };

  return (
    <div
      ref={popoverRef}
      style={{
        position: 'fixed',
        top: position.top + 8,
        left: position.left,
        zIndex: 9999,
        maxWidth: 360,
        minWidth: 300,
      }}
      className="animate-in fade-in slide-in-from-top-1 duration-150"
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="rounded-xl overflow-hidden bg-white dark:bg-[#1e1e1e] border border-stone-200 dark:border-stone-700 shadow-xl shadow-black/10 dark:shadow-black/40">
        {/* Header */}
        <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-stone-100 dark:border-stone-800">
          <div className="flex items-center gap-2">
            {isAI ? (
              <Sparkles size={13} className="text-amber-500" />
            ) : (
              <div className="w-6 h-6 rounded-full bg-stone-200 dark:bg-stone-700 flex items-center justify-center">
                <span className="text-[10px] font-semibold text-stone-600 dark:text-stone-300">
                  {comment.author.username.charAt(0).toUpperCase()}
                </span>
              </div>
            )}
            <div>
              <span className={`text-[12px] font-semibold ${isAI ? 'text-amber-700 dark:text-amber-400' : 'text-stone-700 dark:text-stone-200'}`}>
                {isAI ? 'AI Review' : comment.author.username}
              </span>
              <span className="text-[10px] text-stone-400 dark:text-stone-500 ml-2">
                {timeAgo(comment.createdAt)}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {!isFullyReadOnly && !comment.resolved && (
              <button
                onClick={cycleSeverity}
                title={`Severity: ${SEVERITY_LABELS[severity]}`}
                className="flex items-center gap-1"
              >
                <span className={`w-2 h-2 rounded-full ${SEVERITY_COLORS[severity]}`} />
                <span className="text-[10px] text-stone-400">{SEVERITY_LABELS[severity]}</span>
              </button>
            )}
            {isHistoricalVersion && (
              <Lock size={11} className="text-stone-300 dark:text-stone-600" />
            )}
            <button
              onClick={onClose}
              className="p-0.5 rounded text-stone-300 hover:text-stone-500 dark:text-stone-600 dark:hover:text-stone-400 transition-colors"
            >
              <X size={13} />
            </button>
          </div>
        </div>

        {/* Quoted text */}
        {comment.selectedText && (
          <div className="mx-3.5 mt-2.5 px-2.5 py-1.5 rounded-md bg-stone-50 dark:bg-stone-800/50 border-l-2 border-stone-300 dark:border-stone-600">
            <p className="text-[11px] text-stone-500 dark:text-stone-400 line-clamp-2 italic leading-relaxed">
              &ldquo;{comment.selectedText}&rdquo;
            </p>
          </div>
        )}

        {/* Comment body */}
        <div className="px-3.5 py-2.5">
          <p className="text-[13px] text-stone-700 dark:text-stone-300 leading-relaxed">
            {comment.text}
          </p>
        </div>

        {/* Resolved badge */}
        {comment.resolved && (
          <div className="px-3.5 pb-2">
            <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400">
              Resolved
            </span>
          </div>
        )}

        {/* Replies */}
        {comment.replies.length > 0 && (
          <div className="mx-3.5 mb-2 border-t border-stone-100 dark:border-stone-800 pt-2 space-y-2">
            {comment.replies.map((reply) => (
              <div key={reply.id} className="flex gap-2 group">
                <div className="w-5 h-5 rounded-full bg-stone-100 dark:bg-stone-800 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <span className="text-[9px] font-semibold text-stone-500 dark:text-stone-400">
                    {reply.author.username.charAt(0).toUpperCase()}
                  </span>
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-medium text-stone-600 dark:text-stone-400">
                      {reply.author.username}
                    </span>
                    <span className="text-[9px] text-stone-400 dark:text-stone-500">
                      {timeAgo(reply.createdAt)}
                    </span>
                    {!isFullyReadOnly && (
                      <button
                        onClick={() => comments.deleteReply(comment.id, reply.id)}
                        className="ml-auto opacity-0 group-hover:opacity-100 p-0.5 rounded text-stone-400 hover:text-red-500 transition-all"
                      >
                        <Trash2 size={9} />
                      </button>
                    )}
                  </div>
                  <p className="text-[12px] text-stone-600 dark:text-stone-400 leading-relaxed">
                    {reply.text}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Reply input */}
        {!isHistoricalVersion && showReplyInput && (
          <div className="px-3.5 pb-2.5">
            <div className="flex items-center gap-1.5">
              <input
                ref={inputRef}
                type="text"
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSubmitReply();
                  if (e.key === 'Escape') {
                    setShowReplyInput(false);
                    setReplyText('');
                  }
                }}
                placeholder="Write a reply..."
                className="flex-1 px-2.5 py-1.5 text-[12px] rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 text-stone-700 dark:text-stone-300 outline-none focus:ring-1 focus:ring-stone-400 dark:focus:ring-stone-600 placeholder:text-stone-300 dark:placeholder:text-stone-600"
              />
              <button
                onClick={handleSubmitReply}
                disabled={!replyText.trim()}
                className="p-1.5 rounded-lg bg-[#111111] dark:bg-white text-white dark:text-[#111111] disabled:opacity-30 hover:bg-[#333] dark:hover:bg-stone-200 transition-colors"
              >
                <Send size={12} />
              </button>
            </div>
          </div>
        )}

        {/* Actions footer */}
        {!isHistoricalVersion && (
          <div className="flex items-center gap-1 px-3 py-2 bg-stone-50/80 dark:bg-white/[0.02] border-t border-stone-100 dark:border-stone-800/60">
            {!isFullyReadOnly && !comment.resolved && (
              <button
                onClick={() => { comments.resolveComment(comment.id); onClose(); }}
                className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md text-green-600 hover:bg-green-50 dark:hover:bg-green-900/20 transition-colors"
              >
                <Check size={11} />
                Resolve
              </button>
            )}
            {!isFullyReadOnly && comment.resolved && (
              <button
                onClick={() => comments.unresolveComment(comment.id)}
                className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-900/20 transition-colors"
              >
                <RotateCcw size={11} />
                Reopen
              </button>
            )}
            <button
              onClick={() => setShowReplyInput(!showReplyInput)}
              className="px-2 py-1 text-[11px] font-medium rounded-md text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
            >
              Reply
            </button>
            {!isFullyReadOnly && (
              <button
                onClick={() => { comments.deleteComment(comment.id); onClose(); }}
                className="ml-auto p-1 rounded-md text-stone-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                title="Delete comment"
              >
                <Trash2 size={11} />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default InlineCommentPopover;
