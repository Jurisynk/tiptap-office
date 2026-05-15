import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Editor } from '@tiptap/react';
import { inlineCommentPluginKey, pendingHighlightPluginKey } from '../extensions/inlineComment';
import { suggestChangesKey } from '../extensions/suggestionMode';
import type { Comment, CommentReply, CommentSeverity } from '../types';

function extractCommentPositions(editor: Editor): Record<string, { from: number; to: number }> {
  const { doc } = editor.state;
  const posMap: Record<string, { from: number; to: number }> = {};

  doc.descendants((node, pos) => {
    if (!node.isText) return;
    // A text node can carry multiple inlineComment marks (overlapping comments)
    const commentMarks = node.marks.filter((m) => m.type.name === 'inlineComment' && m.attrs.commentId);

    for (const mark of commentMarks) {
      const id = mark.attrs.commentId;
      const from = pos;
      const to = pos + node.nodeSize;

      if (posMap[id]) {
        posMap[id] = {
          from: Math.min(posMap[id].from, from),
          to: Math.max(posMap[id].to, to),
        };
      } else {
        posMap[id] = { from, to };
      }
    }
  });

  return posMap;
}

export function useComments(editor: Editor | null, draftId: string, username: string, initialComments: Comment[] = []) {
  const [comments, setComments] = useState<Comment[]>(initialComments);
  const [showPanel, setShowPanel] = useState(false);
  const [activeCommentId, setActiveCommentId] = useState<string | null>(null);
  const [pendingSelectionText, setPendingSelectionText] = useState<string | null>(null);

  // Store the pending selection so it survives focus loss when the composer textarea steals focus
  const pendingSelectionRef = useRef<{ from: number; to: number; text: string } | null>(null);

  // Load comments from localStorage on mount, or use initialComments
  useEffect(() => {
    if (!draftId) return;
    try {
      const stored = localStorage.getItem(`comments-${draftId}`);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed.length > 0) {
          setComments(parsed);
          return;
        }
      }

      // If we made it here, there were no stored comments. Use initialComments if available
      if (initialComments.length > 0) {
        setComments(initialComments);
        localStorage.setItem(`comments-${draftId}`, JSON.stringify(initialComments));
      }
    } catch {
      // ignore parse errors
    }
  }, [draftId]);

  // Persist comments to localStorage on change
  useEffect(() => {
    if (!draftId) return;
    if (comments.length > 0) {
      localStorage.setItem(`comments-${draftId}`, JSON.stringify(comments));
    } else if (localStorage.getItem(`comments-${draftId}`)) {
      localStorage.removeItem(`comments-${draftId}`);
    }
  }, [comments, draftId]);

  // Sync comment positions from ProseMirror marks (debounced to avoid
  // expensive full-doc scans on every keystroke).
  const positionTimerRef = useRef<NodeJS.Timeout | null>(null);
  useEffect(() => {
    if (!editor) return;

    const updatePositions = () => {
      const posMap = extractCommentPositions(editor);
      setComments((prev) => {
        // Keep all comments that still have marks in the doc OR are resolved
        const updated = prev
          .filter((c) => c.resolved || posMap[c.id])
          .map((c) =>
            posMap[c.id]
              ? { ...c, from: posMap[c.id].from, to: posMap[c.id].to }
              : c
          );
        const changed = updated.length !== prev.length || updated.some((c, i) => c.from !== prev[i]?.from || c.to !== prev[i]?.to);
        return changed ? updated : prev;
      });
    };

    const debouncedUpdate = () => {
      if (positionTimerRef.current) clearTimeout(positionTimerRef.current);
      positionTimerRef.current = setTimeout(updatePositions, 300);
    };

    editor.on('transaction', debouncedUpdate);
    return () => {
      editor.off('transaction', debouncedUpdate);
      if (positionTimerRef.current) clearTimeout(positionTimerRef.current);
    };
  }, [editor]);

  // Track the last clicked comment info for the inline popover
  const [clickedCommentInfo, setClickedCommentInfo] = useState<{
    commentId: string;
    source: 'dot' | 'highlight';
  } | null>(null);

  // Listen for comment clicks from ProseMirror plugin — all clicks route
  // to the inline popover (no right panel auto-open for comments)
  useEffect(() => {
    if (!editor) return;

    const handleTransaction = ({ transaction }: any) => {
      const meta = transaction.getMeta(inlineCommentPluginKey);
      if (meta) {
        if (typeof meta === 'object' && meta.commentId) {
          setActiveCommentId(meta.commentId);
          setClickedCommentInfo({ commentId: meta.commentId, source: meta.source });
        } else if (typeof meta === 'string') {
          // Legacy format
          setActiveCommentId(meta);
          setClickedCommentInfo({ commentId: meta, source: 'highlight' });
        }
      }
    };

    editor.on('transaction', handleTransaction);
    return () => {
      editor.off('transaction', handleTransaction);
    };
  }, [editor]);

  // Apply a temporary decoration highlight on the pending selection range
  const applyPendingHighlight = useCallback((from: number, to: number) => {
    if (!editor) return;
    editor.view.dispatch(
      editor.state.tr.setMeta(pendingHighlightPluginKey, { from, to })
    );
  }, [editor]);

  // Remove the temporary decoration highlight
  const clearPendingHighlight = useCallback(() => {
    if (!editor) return;
    editor.view.dispatch(
      editor.state.tr.setMeta(pendingHighlightPluginKey, null)
    );
    pendingSelectionRef.current = null;
    setPendingSelectionText(null);
  }, [editor]);

  // Capture the current editor selection so the composer can use it even after focus moves to the textarea
  const captureSelection = useCallback(() => {
    if (!editor) return;
    const { from, to } = editor.state.selection;
    if (from === to) {
      clearPendingHighlight();
      return;
    }
    const text = editor.state.doc.textBetween(from, to);
    pendingSelectionRef.current = { from, to, text };
    setPendingSelectionText(text);
    applyPendingHighlight(from, to);
  }, [editor, clearPendingHighlight, applyPendingHighlight]);

  // Track selection changes to keep pendingSelectionRef fresh
  useEffect(() => {
    if (!editor) return;
    const onSelectionUpdate = () => {
      const { from, to } = editor.state.selection;
      if (from !== to) {
        const text = editor.state.doc.textBetween(from, to);
        pendingSelectionRef.current = { from, to, text };
        setPendingSelectionText(text);
      }
    };
    editor.on('selectionUpdate', onSelectionUpdate);
    return () => { editor.off('selectionUpdate', onSelectionUpdate); };
  }, [editor]);

  const addComment = useCallback(
    (text: string, severity: CommentSeverity = 'moderate') => {
      if (!editor) return;

      // Use the stored pending selection (survives focus loss to textarea)
      const sel = pendingSelectionRef.current;
      if (!sel) return;
      const { from, to, text: selectedText } = sel;

      const id = crypto.randomUUID();

      editor
        .chain()
        .setTextSelection({ from, to })
        .command(({ tr }) => {
          tr.setMeta(suggestChangesKey, { skip: true });
          return true;
        })
        .setMark('inlineComment', { commentId: id, severity })
        .run();

      const newComment: Comment = {
        id,
        author: { username, isAI: false },
        text,
        replies: [],
        resolved: false,
        severity,
        createdAt: new Date().toISOString(),
        from,
        to,
        selectedText,
      };

      setComments((prev) => [...prev, newComment]);
      setActiveCommentId(id);
      // Clear the pending highlight — the real comment mark now takes over
      clearPendingHighlight();
    },
    [editor, username]
  );

  const deleteComment = useCallback(
    (commentId: string) => {
      if (!editor) return;
      (editor.commands as any).removeCommentMark(commentId);
      setComments((prev) => prev.filter((c) => c.id !== commentId));
      if (activeCommentId === commentId) setActiveCommentId(null);
    },
    [editor, activeCommentId]
  );

  const resolveComment = useCallback((commentId: string) => {
    if (editor) {
      (editor.commands as any).setCommentResolved(commentId, true);
    }
    setComments((prev) =>
      prev.map((c) => (c.id === commentId ? { ...c, resolved: true } : c))
    );
  }, [editor]);

  const unresolveComment = useCallback((commentId: string) => {
    if (editor) {
      (editor.commands as any).setCommentResolved(commentId, false);
    }
    setComments((prev) =>
      prev.map((c) => (c.id === commentId ? { ...c, resolved: false } : c))
    );
  }, [editor]);

  const setSeverity = useCallback((commentId: string, severity: CommentSeverity) => {
    if (editor) {
      (editor.commands as any).setCommentSeverity(commentId, severity);
    }
    setComments((prev) =>
      prev.map((c) => (c.id === commentId ? { ...c, severity } : c))
    );
  }, [editor]);

  const addReply = useCallback(
    (commentId: string, text: string) => {
      const reply: CommentReply = {
        id: crypto.randomUUID(),
        author: { username, isAI: false },
        text,
        createdAt: new Date().toISOString(),
      };
      setComments((prev) =>
        prev.map((c) =>
          c.id === commentId ? { ...c, replies: [...c.replies, reply] } : c
        )
      );
    },
    [username]
  );

  const deleteReply = useCallback((commentId: string, replyId: string) => {
    setComments((prev) =>
      prev.map((c) =>
        c.id === commentId
          ? { ...c, replies: c.replies.filter((r) => r.id !== replyId) }
          : c
      )
    );
  }, []);

  const resolveAll = useCallback(() => {
    if (editor) {
      comments.forEach((c) => {
        if (!c.resolved) {
          (editor.commands as any).setCommentResolved(c.id, true);
        }
      });
    }
    setComments((prev) => prev.map((c) => ({ ...c, resolved: true })));
  }, [editor, comments]);

  /** Merge externally-created comments (e.g. AI reasoning) into state. */
  const addBatchComments = useCallback((newComments: Comment[]) => {
    setComments((prev) => [...prev, ...newComments]);
  }, []);

  /** Mark multiple comments as resolved by their IDs. */
  const resolveCommentsByIds = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    if (editor) {
      ids.forEach((id) => (editor.commands as any).setCommentResolved(id, true));
    }
    setComments((prev) =>
      prev.map((c) => (idSet.has(c.id) ? { ...c, resolved: true } : c))
    );
  }, [editor]);

  const commentsReturn = useMemo(
    () => ({
      comments,
      showPanel,
      commentCount: comments.length,
      activeCommentId,
      pendingSelectionText,
      clickedCommentInfo,
      setActiveCommentId,
      setShowPanel,
      setClickedCommentInfo,
      captureSelection,
      clearPendingHighlight,
      addComment,
      addBatchComments,
      deleteComment,
      resolveComment,
      resolveCommentsByIds,
      unresolveComment,
      setSeverity,
      addReply,
      deleteReply,
      resolveAll,
    }),
    [
      comments,
      showPanel,
      activeCommentId,
      pendingSelectionText,
      clickedCommentInfo,
      captureSelection,
      clearPendingHighlight,
      addComment,
      addBatchComments,
      deleteComment,
      resolveComment,
      resolveCommentsByIds,
      unresolveComment,
      setSeverity,
      addReply,
      deleteReply,
      resolveAll,
    ]
  );

  return commentsReturn;
}

export type UseCommentsReturn = ReturnType<typeof useComments>;
