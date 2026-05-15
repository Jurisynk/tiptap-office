'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Editor } from '@tiptap/react';
import { MessageSquarePlus, Send, X } from 'lucide-react';
import type { UseCommentsReturn } from '../hooks/useComments';
import type { CommentSeverity } from '../types';

interface BubblePosition {
  top: number;
  left: number;
}

interface SelectionCommentBubbleProps {
  editor: Editor | null;
  comments: UseCommentsReturn;
}

export const SelectionCommentBubble: React.FC<SelectionCommentBubbleProps> = ({
  editor,
  comments,
}) => {
  const [position, setPosition] = useState<BubblePosition | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [text, setText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [severity, setSeverity] = useState<CommentSeverity>('moderate');
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const bubbleRef = useRef<HTMLDivElement>(null);

  // Calculate bubble position from the current selection
  const updatePosition = useCallback(() => {
    if (!editor) return;
    const { from, to } = editor.state.selection;
    if (from === to) {
      setPosition(null);
      setExpanded(false);
      return;
    }

    try {
      // Use the end of the selection to anchor the bubble
      const startCoords = editor.view.coordsAtPos(from);
      const endCoords = editor.view.coordsAtPos(to);

      // Center horizontally across the selection, place just above the top line
      const midX = (startCoords.left + endCoords.left) / 2;
      const topY = Math.min(startCoords.top, endCoords.top);

      setPosition({
        // 44px above the selection top so the bubble sits above text
        top: topY - 44,
        left: midX,
      });
    } catch {
      // coordsAtPos can throw for out-of-range positions — ignore
    }
  }, [editor]);

  // Listen for selection changes
  useEffect(() => {
    if (!editor) return;
    editor.on('selectionUpdate', updatePosition);
    // Also handle when editor loses focus — hide bubble if no expanded composer
    const handleBlur = () => {
      if (!expanded) {
        setPosition(null);
      }
    };
    editor.on('blur', handleBlur);
    return () => {
      editor.off('selectionUpdate', updatePosition);
      editor.off('blur', handleBlur);
    };
  }, [editor, updatePosition, expanded]);

  // Focus input when composer opens
  useEffect(() => {
    if (expanded && inputRef.current) {
      // Short delay to let the DOM settle
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [expanded]);

  // Close on Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && expanded) {
        handleClose();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [expanded]);

  const handleClose = () => {
    setExpanded(false);
    setText('');
    setSeverity('moderate');
    comments.clearPendingHighlight?.();
    // Restore focus to editor
    editor?.commands.focus();
  };

  const handleOpen = () => {
    if (!editor) return;
    // Capture selection NOW before focus moves to the textarea
    comments.captureSelection();
    setExpanded(true);
  };

  const handleSubmit = async () => {
    const trimmed = text.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    try {
      comments.addComment(trimmed, severity);
      setText('');
      setExpanded(false);
      setPosition(null);
    } finally {
      setSubmitting(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      handleSubmit();
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      handleClose();
    }
  };

  if (!position) return null;

  return (
    <div
      ref={bubbleRef}
      style={{
        position: 'fixed',
        top: position.top,
        left: position.left,
        transform: 'translateX(-50%)',
        zIndex: 9999,
      }}
      // Stop pointer events from propagating to the editor (avoids clearing selection)
      onMouseDown={(e) => e.stopPropagation()}
    >
      {!expanded ? (
        // ── Compact trigger button ──
        <button
          onMouseDown={(e) => {
            e.preventDefault(); // critical: don't steal focus / clear selection
            handleOpen();
          }}
          className="
            flex items-center gap-1.5 px-2.5 py-1.5 rounded-full
            bg-white dark:bg-[#1e1e1e]
            border border-stone-200 dark:border-stone-700
            shadow-md shadow-black/10 dark:shadow-black/30
            text-[12px] font-medium text-stone-600 dark:text-stone-300
            hover:bg-stone-50 dark:hover:bg-stone-800
            hover:border-stone-300 dark:hover:border-stone-600
            transition-all duration-150
            select-none
          "
          title="Add comment (⌘ + Enter to submit)"
        >
          <MessageSquarePlus size={13} className="text-amber-500 flex-shrink-0" />
          <span>Comment</span>
        </button>
      ) : (
        // ── Expanded composer ──
        <div
          className="
            w-72 rounded-xl overflow-hidden
            bg-white dark:bg-[#1e1e1e]
            border border-stone-200 dark:border-stone-700
            shadow-xl shadow-black/10 dark:shadow-black/40
          "
        >
          {/* Header */}
          <div className="flex items-center justify-between px-3 py-2 border-b border-stone-100 dark:border-stone-800">
            <div className="flex items-center gap-1.5">
              <MessageSquarePlus size={12} className="text-amber-500" />
              <span className="text-[11px] font-semibold text-stone-600 dark:text-stone-400 uppercase tracking-wider">
                Add comment
              </span>
            </div>
            <button
              onMouseDown={(e) => { e.preventDefault(); handleClose(); }}
              className="p-0.5 rounded text-stone-300 hover:text-stone-500 dark:text-stone-600 dark:hover:text-stone-400 transition-colors"
            >
              <X size={12} />
            </button>
          </div>

          {/* Input */}
          <div className="px-3 pt-2.5 pb-2">
            <textarea
              ref={inputRef}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Add a comment…"
              rows={3}
              className="
                w-full resize-none text-[13px] leading-relaxed
                text-stone-800 dark:text-stone-200
                placeholder:text-stone-300 dark:placeholder:text-stone-600
                bg-transparent outline-none
              "
            />
          </div>

          {/* Severity selector */}
          <div className="flex items-center gap-1.5 px-3 pb-2.5">
            {([
              { value: 'high', label: 'High', dot: 'bg-red-500', active: 'bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 border-red-200 dark:border-red-800/40', inactive: 'text-stone-400 dark:text-stone-500 border-stone-200 dark:border-stone-700 hover:bg-stone-50 dark:hover:bg-stone-800' },
              { value: 'moderate', label: 'Moderate', dot: 'bg-amber-500', active: 'bg-amber-50 dark:bg-amber-900/20 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-800/40', inactive: 'text-stone-400 dark:text-stone-500 border-stone-200 dark:border-stone-700 hover:bg-stone-50 dark:hover:bg-stone-800' },
              { value: 'low', label: 'Low', dot: 'bg-blue-500', active: 'bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 border-blue-200 dark:border-blue-800/40', inactive: 'text-stone-400 dark:text-stone-500 border-stone-200 dark:border-stone-700 hover:bg-stone-50 dark:hover:bg-stone-800' },
            ] as const).map(({ value, label, dot, active, inactive }) => (
              <button
                key={value}
                onMouseDown={(e) => { e.preventDefault(); setSeverity(value); }}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-medium transition-colors ${severity === value ? active : inactive}`}
              >
                <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${dot}`} />
                {label}
              </button>
            ))}
          </div>

          {/* Footer */}
          <div className="flex items-center justify-between px-3 py-2 bg-stone-50/60 dark:bg-white/[0.02] border-t border-stone-100 dark:border-stone-800/60">
            <span className="text-[10px] text-stone-300 dark:text-stone-600 select-none">
              ⌘↵ to submit
            </span>
            <div className="flex items-center gap-1.5">
              <button
                onMouseDown={(e) => { e.preventDefault(); handleClose(); }}
                className="px-2.5 py-1 rounded-md text-[11px] font-medium text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
              >
                Cancel
              </button>
              <button
                onMouseDown={(e) => { e.preventDefault(); handleSubmit(); }}
                disabled={!text.trim() || submitting}
                className="
                  inline-flex items-center gap-1 px-2.5 py-1 rounded-md
                  text-[11px] font-medium text-white
                  bg-[#111111] dark:bg-white dark:text-[#111111]
                  hover:bg-[#333] dark:hover:bg-stone-200
                  disabled:opacity-40 transition-colors
                "
              >
                <Send size={10} />
                Save
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default SelectionCommentBubble;
