'use client';

import React, { useEffect, useCallback, useRef, useState } from 'react';
import { useEditor, EditorContent, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Underline } from '@tiptap/extension-underline';
import { TextAlign } from '@tiptap/extension-text-align';
import { TextStyle } from '@tiptap/extension-text-style';
import { Color } from '@tiptap/extension-color';
import { FontFamily } from '@tiptap/extension-font-family';
import { Highlight } from '@tiptap/extension-highlight';
import { Image } from '@tiptap/extension-image';
import { Table } from '@tiptap/extension-table';
import { TableRow } from '@tiptap/extension-table-row';
import { TableCell } from '@tiptap/extension-table-cell';
import { TableHeader } from '@tiptap/extension-table-header';
import { Placeholder } from '@tiptap/extension-placeholder';
import { Indent } from '../extensions/indent';
import EditorToolbar from './EditorToolbar';
import ReviewPanel from './ReviewPanel';
import SelectionCommentBubble from './SelectionCommentBubble';
import InlineCommentPopover from './InlineCommentPopover';
import type { ReviewTab } from './ReviewPanel';
import AIChatPanelAgent from './AIChatPanelAgent';
import { SuggestionMode, SuggestionInsertMark, SuggestionDeleteMark, SuggestionModificationMark, LegacySuggestionInsertMark, LegacySuggestionDeleteMark } from '../extensions/suggestionMode';
import { isSuggestChangesEnabled } from '@blocknote/prosemirror-suggest-changes';
import { InlineCommentMark, InlineComments } from '../extensions/inlineComment';
import { NodeId } from '../extensions/nodeId';
import { SectionId } from '../extensions/sectionId';
import { useTrackChanges } from '../hooks/useTrackChanges';
import { useComments } from '../hooks/useComments';
import { useEditorAgent } from '../hooks/useEditorAgent';
import type { Comment } from '../types';
import '../styles/tracked-changes.css';
import '../styles/comments.css';
import '../styles/ai-drafting.css';

interface TiptapEditorProps {
  content: string | Record<string, unknown>;
  onChange?: (html: string) => void;
  onJsonChange?: (json: Record<string, unknown>) => void;
  onCommentsChange?: (comments: Comment[]) => void;
  onEditorReady?: (editor: Editor) => void;
  editable?: boolean;
  /** Reviewer mode: editable but locked to suggestion mode + comments only */
  reviewerMode?: boolean;
  placeholder?: string;
  username?: string;
  draftId?: string;
  documentId?: string;
  /** Enable persistent node-id extension (needed for AI edit operations) */
  enableNodeIds?: boolean;
  /** Enable AI drafting panel + section indexing hooks */
  enableAIDrafting?: boolean;
  /** Override the prose content area class (e.g. to center/constrain width) */
  contentClassName?: string;
  /** Force show comment bubble even when not editable (e.g. locked canvas) */
  forceShowCommentBubble?: boolean;
  /** When viewing a historical version, comment actions are read-only */
  isHistoricalVersion?: boolean;
  /** Show toolbar even when editor is not editable (e.g. locked canvas still needs AI/comment tools) */
  showToolbar?: boolean;
}

const TiptapEditor: React.FC<TiptapEditorProps> = ({
  content,
  onChange,
  onJsonChange,
  onCommentsChange,
  onEditorReady,
  editable = true,
  reviewerMode = false,
  placeholder = 'Start typing your document...',
  username = 'Anonymous',
  draftId = 'default',
  documentId = 'default',
  enableNodeIds = true,
  enableAIDrafting = true,
  contentClassName,
  forceShowCommentBubble = false,
  isHistoricalVersion = false,
  showToolbar,
}) => {
  // Refs for debounced onUpdate to avoid stale closures
  const onChangeRef = useRef(onChange);
  const onJsonChangeRef = useRef(onJsonChange);
  const onCommentsChangeRef = useRef(onCommentsChange);
  const updateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  onChangeRef.current = onChange;
  onJsonChangeRef.current = onJsonChange;
  onCommentsChangeRef.current = onCommentsChange;

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: {
          levels: [1, 2, 3, 4, 5, 6],
        },
        underline: false,
      }),
      Underline,
      TextStyle,
      Color,
      FontFamily,
      Highlight.configure({ multicolor: true }),
      TextAlign.configure({
        types: ['heading', 'paragraph'],
      }),
      Image.configure({
        inline: false,
        allowBase64: true,
      }),
      Table.configure({
        resizable: true,
      }),
      TableRow,
      TableCell,
      TableHeader,
      Indent.configure({
        types: ['paragraph', 'heading'],
      }),
      Placeholder.configure({
        placeholder,
      }),
      // Track changes marks and plugin (new library)
      SuggestionInsertMark,
      SuggestionDeleteMark,
      SuggestionModificationMark,
      // Legacy marks for backward compatibility with existing saved documents
      LegacySuggestionInsertMark,
      LegacySuggestionDeleteMark,
      SuggestionMode.configure({
        enabled: false,
        username,
      }),
      // Inline comments
      InlineCommentMark,
      InlineComments,
      // Preserves business-identifier sectionId attrs as data-section on the DOM.
      SectionId,
      ...(enableNodeIds
        ? [
            NodeId.configure({
              types: ['paragraph', 'heading', 'listItem', 'table', 'tableCell', 'tableHeader'],
            }),
          ]
        : []),
    ],
    content,
    editable,
    immediatelyRender: false,
    onUpdate: ({ editor }) => {
      // Debounce expensive serialization to avoid OOM on rapid typing
      if (updateTimerRef.current) clearTimeout(updateTimerRef.current);
      updateTimerRef.current = setTimeout(() => {
        if (onChangeRef.current) {
          onChangeRef.current(editor.getHTML());
        }
        if (onJsonChangeRef.current) {
          onJsonChangeRef.current(editor.getJSON());
        }
      }, 300);
    },
    editorProps: {
      attributes: {
        class: contentClassName ?? 'prose prose-stone dark:prose-invert max-w-none focus:outline-none min-h-[500px] p-8',
      },
    },
  });

  // Cleanup debounce timer on unmount
  useEffect(() => {
    return () => {
      if (updateTimerRef.current) clearTimeout(updateTimerRef.current);
    };
  }, []);

  const initialComments = React.useMemo(() => {
    if (content && typeof content === 'object' && 'comments' in content && Array.isArray(content.comments)) {
      return content.comments as Comment[];
    }
    return [];
  }, [content]);

  const trackChanges = useTrackChanges(editor);
  const commentsState = useComments(editor, draftId, username, initialComments);
  const agent = useEditorAgent(
    enableAIDrafting ? editor : null,
    documentId,
    {
      onAICommentsCreated: commentsState.addBatchComments,
      comments: commentsState.comments,
      suggestions: trackChanges.suggestions,
      onCommentsResolved: commentsState.resolveCommentsByIds,
    },
  );

  // Merged review panel state
  const [showReviewPanel, setShowReviewPanel] = useState(false);
  const [reviewTab, setReviewTab] = useState<ReviewTab>('suggestions');

  // Inline comment popover state (Confluence-style)
  const [popoverComment, setPopoverComment] = useState<{ comment: import('../types').Comment; position: { top: number; left: number } } | null>(null);

  // When any comment highlight or dot is clicked, show the inline popover
  // (both AI and human comments use the same inline popover)
  useEffect(() => {
    const info = commentsState.clickedCommentInfo;
    if (!info || !editor) return;

    const comment = commentsState.comments.find((c) => c.id === info.commentId);
    if (!comment) return;

    try {
      const coords = editor.view.coordsAtPos(comment.from);
      setPopoverComment({
        comment,
        position: { top: coords.bottom, left: coords.left },
      });
    } catch {
      // Ignore if coords fail — popover just won't show
    }

    commentsState.setClickedCommentInfo(null);
  }, [commentsState.clickedCommentInfo, editor]);

  // When comments hook signals panel open (e.g. from SelectionCommentBubble),
  // open the review panel on the comments tab.
  useEffect(() => {
    if (commentsState.showPanel) {
      setShowReviewPanel(true);
      setReviewTab('comments');
      commentsState.setShowPanel(false);
    }
  }, [commentsState.showPanel]);

  // Keep inline popover comment in sync with comment state (e.g. after reply/resolve)
  useEffect(() => {
    if (!popoverComment) return;
    const updated = commentsState.comments.find((c) => c.id === popoverComment.comment.id);
    if (!updated) {
      setPopoverComment(null);
    } else if (updated !== popoverComment.comment) {
      setPopoverComment((prev) => prev ? { ...prev, comment: updated } : null);
    }
  }, [commentsState.comments, popoverComment?.comment.id]);

  useEffect(() => {
    if (onCommentsChangeRef.current) {
      onCommentsChangeRef.current(commentsState.comments);
    }
  }, [commentsState.comments]);

  // In reviewer mode, force suggestion mode on and prevent toggling off
  useEffect(() => {
    if (reviewerMode && editor && !trackChanges.enabled) {
      editor.commands.enableSuggestionMode();
    }
  }, [reviewerMode, editor, trackChanges.enabled]);

  // Notify parent when editor is ready
  useEffect(() => {
    if (editor && onEditorReady) {
      onEditorReady(editor);
    }
  }, [editor, onEditorReady]);

  // Sync content prop into the editor on mount only.
  // After the initial set, the editor is the source of truth — external prop
  // changes (e.g. from a query refetch) must NOT overwrite user edits.
  const initialContentSet = useRef(false);
  useEffect(() => {
    if (!editor) return;
    if (!content) return; // Skip empty content — editor already has a default empty doc

    if (!initialContentSet.current) {
      // Check actual plugin state (React state may lag behind).
      // Temporarily disable suggestion mode while loading content so the
      // plugin doesn't intercept setContent and mark everything as a suggestion.
      const wasSuggestionMode = isSuggestChangesEnabled(editor.state);
      if (wasSuggestionMode) {
        editor.commands.disableSuggestionMode();
      }

      editor.commands.setContent(content);
      initialContentSet.current = true;

      if (wasSuggestionMode) {
        editor.commands.enableSuggestionMode();
      }
    }
  }, [content, editor]);

  // Update editable state
  useEffect(() => {
    if (editor) {
      editor.setEditable(editable);
    }
  }, [editable, editor]);

  // Scroll to a position range in the editor
  const scrollToRange = useCallback(
    (range: { from: number; to: number }) => {
      if (!editor) return;
      editor.chain().setTextSelection({ from: range.from, to: range.to }).focus().run();

      const { view } = editor;
      const coords = view.coordsAtPos(range.from);
      const editorDom = view.dom.closest('.overflow-auto');
      if (editorDom && coords) {
        const containerRect = editorDom.getBoundingClientRect();
        const scrollTop = editorDom.scrollTop + coords.top - containerRect.top - containerRect.height / 3;
        editorDom.scrollTo({ top: scrollTop, behavior: 'smooth' });
      }
    },
    [editor]
  );

  const handleScrollToSuggestion = useCallback(
    (suggestion: { from: number; to: number }) => scrollToRange(suggestion),
    [scrollToRange]
  );

  const handleScrollToComment = useCallback(
    (comment: { from: number; to: number; id?: string }) => {
      scrollToRange(comment);
      if (comment.id) {
        commentsState.setActiveCommentId(comment.id);
      }
    },
    [scrollToRange, commentsState]
  );

  return (
    <div className="flex flex-col h-full bg-white dark:bg-stone-900 rounded-lg overflow-hidden border border-stone-200 dark:border-stone-700">
      {(showToolbar ?? editable) && (
        <EditorToolbar
          editor={editor}
          trackChanges={trackChanges}
          comments={commentsState}
          aiDrafting={reviewerMode || !enableAIDrafting ? undefined : agent}
          reviewerMode={reviewerMode}
          reviewPanelOpen={showReviewPanel}
          onToggleReviewPanel={() => setShowReviewPanel((prev) => !prev)}
        />
      )}
      <div className="flex flex-1 min-h-0">
        <div className="flex-1 overflow-auto">
          <EditorContent editor={editor} />
          {/* Floating comment bubble — appears on text selection (never on historical versions) */}
          {!isHistoricalVersion && (forceShowCommentBubble || editable) && editor && (
            <SelectionCommentBubble editor={editor} comments={commentsState} />
          )}
          {/* Inline comment popover — Confluence-style, appears near highlighted text on click */}
          {popoverComment && (
            <InlineCommentPopover
              comment={popoverComment.comment}
              position={popoverComment.position}
              comments={commentsState}
              onClose={() => setPopoverComment(null)}
              readOnly={reviewerMode}
              isHistoricalVersion={isHistoricalVersion}
            />
          )}
        </div>
        {showReviewPanel && (
          <ReviewPanel
            activeTab={reviewTab}
            onTabChange={setReviewTab}
            onClose={() => setShowReviewPanel(false)}
            trackChanges={trackChanges}
            commentsState={commentsState}
            editor={editor}
            onScrollToSuggestion={handleScrollToSuggestion}
            onScrollToComment={handleScrollToComment}
            readOnly={reviewerMode}
            isHistoricalVersion={isHistoricalVersion}
          />
        )}
        {enableAIDrafting && agent.isPanelOpen && (
          <div className="w-[380px] flex-shrink-0 ai-panel-enter">
            <AIChatPanelAgent agent={agent} editor={editor} />
          </div>
        )}
      </div>
    </div>
  );
};

export default TiptapEditor;
