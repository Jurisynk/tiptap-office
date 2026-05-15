'use client';

import React, { useState } from 'react';
import { Check, Trash2, User, Send, RotateCcw, Sparkles, Lock, MessageSquare } from 'lucide-react';
import type { Comment, CommentSeverity } from '../types';

const SEVERITY_CONFIG: Record<CommentSeverity, { label: string; bg: string; text: string; dot: string; border: string }> = {
  high: {
    label: 'High',
    bg: 'bg-red-50 dark:bg-red-950/20',
    text: 'text-red-700 dark:text-red-400',
    dot: 'bg-red-500',
    border: 'border-l-red-500',
  },
  moderate: {
    label: 'Moderate',
    bg: 'bg-amber-50 dark:bg-amber-950/20',
    text: 'text-amber-700 dark:text-amber-400',
    dot: 'bg-amber-500',
    border: 'border-l-amber-500',
  },
  low: {
    label: 'Low',
    bg: 'bg-blue-50 dark:bg-blue-950/20',
    text: 'text-blue-700 dark:text-blue-400',
    dot: 'bg-blue-500',
    border: 'border-l-blue-500',
  },
};

interface CommentItemProps {
  comment: Comment;
  isActive: boolean;
  onResolve: (commentId: string) => void;
  onUnresolve: (commentId: string) => void;
  onDelete: (commentId: string) => void;
  onSetSeverity: (commentId: string, severity: CommentSeverity) => void;
  onAddReply: (commentId: string, text: string) => void;
  onDeleteReply: (commentId: string, replyId: string) => void;
  onScrollTo?: (comment: Comment) => void;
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

/**
 * Render comment body text with basic markdown-like formatting.
 * Handles **bold**, *italic*, and `code` inline markers.
 */
function renderFormattedText(text: string): React.ReactNode {
  // Split by **bold**, *italic*, `code` patterns
  const parts: React.ReactNode[] = [];
  const regex = /(\*\*(.+?)\*\*|\*(.+?)\*|`(.+?)`)/g;
  let lastIndex = 0;
  let match;
  let key = 0;

  while ((match = regex.exec(text)) !== null) {
    // Text before the match
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    if (match[2]) {
      // **bold**
      parts.push(<strong key={key++} className="font-semibold text-stone-800 dark:text-stone-200">{match[2]}</strong>);
    } else if (match[3]) {
      // *italic*
      parts.push(<em key={key++}>{match[3]}</em>);
    } else if (match[4]) {
      // `code`
      parts.push(<code key={key++} className="px-1 py-0.5 rounded bg-stone-100 dark:bg-stone-800 text-[11px] font-mono">{match[4]}</code>);
    }
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts.length > 0 ? parts : text;
}

/**
 * Split comment body into main text and recommendation block.
 * Looks for "Recommendation:" or "**Recommendation:**" pattern.
 */
function splitRecommendation(text: string): { body: string; recommendation: string | null } {
  const match = text.match(/\*{0,2}Recommendation:\*{0,2}\s*([\s\S]*)/i);
  if (match) {
    const body = text.slice(0, match.index).trim();
    const recommendation = match[1].trim();
    return { body, recommendation };
  }
  return { body: text, recommendation: null };
}

const CommentItem: React.FC<CommentItemProps> = ({
  comment,
  isActive,
  onResolve,
  onUnresolve,
  onDelete,
  onSetSeverity,
  onAddReply,
  onDeleteReply,
  onScrollTo,
  readOnly = false,
  isHistoricalVersion = false,
}) => {
  const [replyText, setReplyText] = useState('');
  const [showReplyInput, setShowReplyInput] = useState(false);
  const severity = comment.severity || 'moderate';
  const sev = SEVERITY_CONFIG[severity];
  const isAI = comment.author.isAI;
  const isFullyReadOnly = readOnly || isHistoricalVersion;
  const { body, recommendation } = splitRecommendation(comment.text);

  const handleSubmitReply = () => {
    if (!replyText.trim()) return;
    onAddReply(comment.id, replyText.trim());
    setReplyText('');
    setShowReplyInput(false);
  };

  const cycleSeverity = () => {
    const order: CommentSeverity[] = ['low', 'moderate', 'high'];
    const idx = order.indexOf(severity);
    const next = order[(idx + 1) % order.length];
    onSetSeverity(comment.id, next);
  };

  return (
    <div
      data-testid={isAI ? 'ai-comment' : 'human-comment'}
      className={`
        rounded-lg border-l-[3px] ${sev.border} transition-all duration-150 cursor-pointer
        ${isActive
          ? 'bg-white dark:bg-stone-800/70 shadow-md ring-1 ring-stone-200 dark:ring-stone-700'
          : 'bg-white dark:bg-stone-900 shadow-sm hover:shadow-md hover:ring-1 hover:ring-stone-200 dark:hover:ring-stone-700'
        }
        ${comment.resolved ? 'opacity-50' : ''}
        ${isAI ? 'border-l-indigo-500' : ''}
      `}
      onClick={() => onScrollTo?.(comment)}
    >
      {/* ── Header ── */}
      <div className="flex items-center justify-between px-3.5 pt-3 pb-2">
        <div className="flex items-center gap-2 min-w-0">
          {isAI ? (
            <div className="w-6 h-6 rounded-full bg-indigo-100 dark:bg-indigo-900/30 flex items-center justify-center flex-shrink-0">
              <Sparkles size={12} className="text-indigo-600 dark:text-indigo-400" />
            </div>
          ) : (
            <div className="w-6 h-6 rounded-full bg-stone-100 dark:bg-stone-800 flex items-center justify-center flex-shrink-0">
              <span className="text-[10px] font-bold text-stone-500 dark:text-stone-400">
                {comment.author.username.charAt(0).toUpperCase()}
              </span>
            </div>
          )}
          <div className="min-w-0">
            <span className={`text-[12px] font-semibold truncate block ${isAI ? 'text-indigo-700 dark:text-indigo-400' : 'text-stone-700 dark:text-stone-300'}`}>
              {isAI ? 'AI Review' : comment.author.username}
            </span>
          </div>
          <span className="text-[10px] text-stone-400 dark:text-stone-500 flex-shrink-0">
            {timeAgo(comment.createdAt)}
          </span>
          {isHistoricalVersion && (
            <Lock size={10} className="text-stone-300 dark:text-stone-600 flex-shrink-0" />
          )}
        </div>
        <div className="flex items-center gap-1.5 flex-shrink-0">
          {/* Severity pill */}
          {!comment.resolved && (
            <button
              onClick={(e) => { e.stopPropagation(); if (!isFullyReadOnly) cycleSeverity(); }}
              disabled={isFullyReadOnly}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold transition-colors ${sev.bg} ${sev.text} ${!isFullyReadOnly ? 'hover:opacity-80 cursor-pointer' : 'cursor-default'}`}
              title={isFullyReadOnly ? sev.label : `Severity: ${sev.label} (click to change)`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${sev.dot}`} />
              {sev.label}
            </button>
          )}
          {comment.resolved && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-400">
              <Check size={10} />
              Resolved
            </span>
          )}
        </div>
      </div>

      {/* ── Quoted clause ── */}
      {comment.selectedText && (
        <div className="mx-3.5 mb-2.5 px-3 py-2 rounded-md bg-stone-50 dark:bg-stone-800/50 border-l-2 border-stone-300 dark:border-stone-600">
          <p className="text-[11px] text-stone-500 dark:text-stone-400 leading-relaxed italic line-clamp-3">
            &ldquo;{comment.selectedText}&rdquo;
          </p>
        </div>
      )}

      {/* ── Comment body ── */}
      <div className="px-3.5 pb-2">
        <div className="text-[13px] text-stone-700 dark:text-stone-300 leading-relaxed">
          {renderFormattedText(body)}
        </div>
      </div>

      {/* ── Recommendation block ── */}
      {recommendation && (
        <div className="mx-3.5 mb-2.5 px-3 py-2 rounded-md bg-amber-50/70 dark:bg-amber-950/15 border border-amber-200/50 dark:border-amber-800/30">
          <p className="text-[10px] font-semibold text-amber-700 dark:text-amber-400 uppercase tracking-wider mb-0.5">
            Recommendation
          </p>
          <p className="text-[12px] text-amber-900 dark:text-amber-200 leading-relaxed">
            {renderFormattedText(recommendation)}
          </p>
        </div>
      )}

      {/* ── Replies ── */}
      {comment.replies.length > 0 && (
        <div className="mx-3.5 mb-2 pt-2 border-t border-stone-100 dark:border-stone-800 space-y-2">
          {comment.replies.map((reply) => (
            <div key={reply.id} className="flex gap-2 group">
              <div className="w-5 h-5 rounded-full bg-stone-100 dark:bg-stone-800 flex items-center justify-center flex-shrink-0 mt-0.5">
                <span className="text-[8px] font-bold text-stone-500 dark:text-stone-400">
                  {reply.author.username.charAt(0).toUpperCase()}
                </span>
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 mb-0.5">
                  <span className="text-[11px] font-medium text-stone-600 dark:text-stone-400">
                    {reply.author.username}
                  </span>
                  <span className="text-[9px] text-stone-400 dark:text-stone-500">
                    {timeAgo(reply.createdAt)}
                  </span>
                  {!isFullyReadOnly && (
                    <button
                      onClick={(e) => { e.stopPropagation(); onDeleteReply(comment.id, reply.id); }}
                      className="ml-auto opacity-0 group-hover:opacity-100 p-0.5 rounded text-stone-400 hover:text-red-500 transition-all"
                      title="Delete reply"
                    >
                      <Trash2 size={9} />
                    </button>
                  )}
                </div>
                <p className="text-[12px] text-stone-600 dark:text-stone-400 leading-relaxed">
                  {renderFormattedText(reply.text)}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ── Reply input ── */}
      {showReplyInput && !isHistoricalVersion && (
        <div className="mx-3.5 mb-2 flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
          <input
            type="text"
            value={replyText}
            onChange={(e) => setReplyText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSubmitReply();
              if (e.key === 'Escape') { setShowReplyInput(false); setReplyText(''); }
            }}
            placeholder="Write a reply..."
            className="flex-1 px-2.5 py-1.5 text-[12px] rounded-md border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800 text-stone-700 dark:text-stone-300 outline-none focus:ring-1 focus:ring-stone-400 dark:focus:ring-stone-600 placeholder:text-stone-400"
            autoFocus
          />
          <button
            onClick={handleSubmitReply}
            disabled={!replyText.trim()}
            className="p-1.5 rounded-md bg-stone-800 dark:bg-white text-white dark:text-stone-800 hover:bg-stone-700 dark:hover:bg-stone-200 disabled:opacity-30 transition-colors"
          >
            <Send size={12} />
          </button>
        </div>
      )}

      {/* ── Actions ── */}
      {!isHistoricalVersion && (
        <div className="flex items-center gap-0.5 px-2 pb-2">
          {!isFullyReadOnly && !comment.resolved && (
            <button
              onClick={(e) => { e.stopPropagation(); onResolve(comment.id); }}
              className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 transition-colors"
            >
              <Check size={11} />
              Resolve
            </button>
          )}
          {!isFullyReadOnly && comment.resolved && (
            <button
              onClick={(e) => { e.stopPropagation(); onUnresolve(comment.id); }}
              className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-900/20 transition-colors"
            >
              <RotateCcw size={11} />
              Reopen
            </button>
          )}
          <button
            onClick={(e) => { e.stopPropagation(); setShowReplyInput(!showReplyInput); }}
            className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
          >
            <MessageSquare size={10} />
            Reply
          </button>
          {!isFullyReadOnly && (
            <button
              onClick={(e) => { e.stopPropagation(); onDelete(comment.id); }}
              className="ml-auto p-1 rounded-md text-stone-300 dark:text-stone-600 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
              title="Delete"
            >
              <Trash2 size={11} />
            </button>
          )}
        </div>
      )}
    </div>
  );
};

export default React.memo(CommentItem);
