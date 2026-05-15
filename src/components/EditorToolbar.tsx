'use client';

import React, { useState, useEffect, useRef } from 'react';
import { Editor } from '@tiptap/react';
import {
  Bold,
  Italic,
  Underline,
  Strikethrough,
  List,
  ListOrdered,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignJustify,
  Heading1,
  Heading2,
  Heading3,
  Quote,
  Minus,
  Undo,
  Redo,
  Table,
  RemoveFormatting,
  Plus,
  Trash2,
  RowsIcon,
  Columns,
  Palette,
  IndentIncrease,
  IndentDecrease,
  Highlighter,
  ChevronDown,
  Sparkles,
  PanelRight,
} from 'lucide-react';
import TrackChangesToolbar from './TrackChangesToolbar';
import CommentsToolbar from './CommentsToolbar';
import type { UseTrackChangesReturn } from '../hooks/useTrackChanges';
import type { UseCommentsReturn } from '../hooks/useComments';

/** Subset of the agent hook the toolbar actually uses — keeps the toolbar
 * decoupled from the full UseEditorAgentReturn surface. */
interface PanelController {
  isPanelOpen: boolean;
  openPanel: () => void;
  closePanel: () => void;
}

interface EditorToolbarProps {
  editor: Editor | null;
  trackChanges?: UseTrackChangesReturn;
  comments?: UseCommentsReturn;
  aiDrafting?: PanelController;
  /** Reviewer mode: only show track changes + comments toolbar */
  reviewerMode?: boolean;
  /** Whether the review panel is currently open */
  reviewPanelOpen?: boolean;
  /** Toggle the review panel */
  onToggleReviewPanel?: () => void;
}

interface ToolbarButtonProps {
  onClick: () => void;
  isActive?: boolean;
  disabled?: boolean;
  children: React.ReactNode;
  title?: string;
}

const ToolbarButton: React.FC<ToolbarButtonProps> = ({
  onClick,
  isActive = false,
  disabled = false,
  children,
  title,
}) => (
  <button
    onClick={onClick}
    disabled={disabled}
    title={title}
    className={`
      w-7 h-7 flex items-center justify-center rounded flex-shrink-0 transition-colors
      ${isActive
        ? 'bg-[#111111] text-white dark:bg-white dark:text-[#111111]'
        : 'text-stone-500 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-700'
      }
      ${disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}
    `}
  >
    {children}
  </button>
);

const AIToolbarButton: React.FC<Omit<ToolbarButtonProps, 'isActive'> & { isActive?: boolean }> = ({
  onClick,
  isActive = false,
  disabled = false,
  children,
  title,
}) => (
  <button
    onClick={onClick}
    disabled={disabled}
    title={title}
    className={`
      w-7 h-7 flex items-center justify-center rounded flex-shrink-0 transition-colors
      ${isActive
        ? 'bg-violet-200 text-violet-700 dark:bg-violet-800/50 dark:text-violet-300'
        : 'bg-violet-50 text-violet-500 dark:bg-violet-900/20 dark:text-violet-400 hover:bg-violet-100 hover:text-violet-600 dark:hover:bg-violet-900/30 dark:hover:text-violet-300'
      }
      ${disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}
    `}
  >
    {children}
  </button>
);

const ToolbarDivider: React.FC = () => (
  <div className="w-px h-4 bg-stone-200 dark:bg-stone-600 mx-1 flex-shrink-0" />
);

const TEXT_COLORS = [
  { label: 'Default', value: '' },
  { label: 'Black', value: '#000000' },
  { label: 'Dark Gray', value: '#444444' },
  { label: 'Gray', value: '#888888' },
  { label: 'Red', value: '#ef4444' },
  { label: 'Orange', value: '#f97316' },
  { label: 'Yellow', value: '#eab308' },
  { label: 'Green', value: '#22c55e' },
  { label: 'Blue', value: '#3b82f6' },
  { label: 'Purple', value: '#a855f7' },
  { label: 'Pink', value: '#ec4899' },
  { label: 'Teal', value: '#14b8a6' },
];

const HIGHLIGHT_COLORS = [
  { label: 'None', value: '' },
  { label: 'Yellow', value: '#fef08a' },
  { label: 'Green', value: '#bbf7d0' },
  { label: 'Blue', value: '#bfdbfe' },
  { label: 'Pink', value: '#fbcfe8' },
  { label: 'Orange', value: '#fed7aa' },
  { label: 'Purple', value: '#e9d5ff' },
  { label: 'Red', value: '#fecaca' },
  { label: 'Teal', value: '#ccfbf1' },
];

const FONT_FAMILIES = [
  { label: 'Default', value: '' },
  { label: 'Serif', value: 'Georgia, serif' },
  { label: 'Sans Serif', value: 'Arial, sans-serif' },
  { label: 'Monospace', value: 'Courier New, monospace' },
  { label: 'Cursive', value: 'cursive' },
  { label: 'Times New Roman', value: 'Times New Roman, serif' },
  { label: 'Verdana', value: 'Verdana, sans-serif' },
  { label: 'Trebuchet MS', value: 'Trebuchet MS, sans-serif' },
];

const ColorPickerDropdown: React.FC<{
  colors: { label: string; value: string }[];
  activeColor: string;
  onSelect: (color: string) => void;
  onClose: () => void;
}> = ({ colors, activeColor, onSelect, onClose }) => {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose();
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [onClose]);

  return (
    <div
      ref={ref}
      className="absolute top-full left-0 mt-1 p-2 bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-600 rounded-lg shadow-lg z-50 grid grid-cols-4 gap-1 min-w-[160px]"
    >
      {colors.map((color) => (
        <button
          key={color.label}
          title={color.label}
          onClick={() => {
            onSelect(color.value);
            onClose();
          }}
          className={`w-7 h-7 rounded border transition-transform hover:scale-110 ${
            activeColor === color.value
              ? 'ring-2 ring-[#111111] dark:ring-white ring-offset-1'
              : 'border-stone-300 dark:border-stone-600'
          }`}
          style={{
            backgroundColor: color.value || 'transparent',
            backgroundImage: !color.value
              ? 'linear-gradient(135deg, transparent 45%, #ef4444 45%, #ef4444 55%, transparent 55%)'
              : undefined,
          }}
        />
      ))}
    </div>
  );
};

const EditorToolbar: React.FC<EditorToolbarProps> = ({ editor, trackChanges, comments, aiDrafting, reviewerMode = false, reviewPanelOpen = false, onToggleReviewPanel }) => {
  // Force re-render on selection/transaction changes so toolbar updates
  const [, setForceUpdate] = useState(0);
  const toolbarUpdateRafRef = useRef<number | null>(null);
  const [showTextColor, setShowTextColor] = useState(false);
  const [showHighlight, setShowHighlight] = useState(false);

  useEffect(() => {
    if (!editor || reviewerMode) return; // Skip for reviewer — no formatting buttons to update

    const handleUpdate = () => {
      if (toolbarUpdateRafRef.current !== null) return;
      toolbarUpdateRafRef.current = requestAnimationFrame(() => {
        toolbarUpdateRafRef.current = null;
        setForceUpdate((prev) => prev + 1);
      });
    };

    editor.on('selectionUpdate', handleUpdate);
    editor.on('transaction', handleUpdate);

    return () => {
      editor.off('selectionUpdate', handleUpdate);
      editor.off('transaction', handleUpdate);
      if (toolbarUpdateRafRef.current !== null) {
        cancelAnimationFrame(toolbarUpdateRafRef.current);
        toolbarUpdateRafRef.current = null;
      }
    };
  }, [editor, reviewerMode]);

  if (!editor) {
    return null;
  }


  const addTable = () => {
    if (editor.can().insertTable?.({ rows: 3, cols: 3, withHeaderRow: true })) {
      editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
    }
  };

  return (
    <div className="flex flex-nowrap items-center gap-0.5 px-2 py-1.5 border-b border-stone-200 dark:border-stone-700 bg-white dark:bg-[#111111]/10 overflow-x-auto">
      {/* Reviewer mode: only show track changes + comments */}
      {reviewerMode && (
        <>
          <span className="text-xs text-amber-600 dark:text-amber-400 font-medium px-2 py-1 bg-amber-50 dark:bg-amber-900/20 rounded">
            Review Mode
          </span>
          {trackChanges && (
            <>
              <ToolbarDivider />
              <TrackChangesToolbar trackChanges={trackChanges} locked />
            </>
          )}
          {comments && editor && (
            <>
              <ToolbarDivider />
              <CommentsToolbar comments={comments} editor={editor} />
            </>
          )}
          {(trackChanges || comments) && (
            <>
              <ToolbarDivider />
              <ToolbarButton
                onClick={() => onToggleReviewPanel?.()}
                isActive={reviewPanelOpen}
                title="Review Panel"
              >
                <PanelRight size={18} />
              </ToolbarButton>
            </>
          )}
        </>
      )}

      {/* Full toolbar for non-reviewer mode */}
      {!reviewerMode && (
        <>
          {/* Undo/Redo */}
          <ToolbarButton
            onClick={() => editor.chain().focus().undo().run()}
            disabled={!editor.can().undo()}
            title="Undo"
          >
            <Undo size={15} />
          </ToolbarButton>
          <ToolbarButton
            onClick={() => editor.chain().focus().redo().run()}
            disabled={!editor.can().redo()}
            title="Redo"
          >
            <Redo size={15} />
          </ToolbarButton>

          <ToolbarDivider />

          {/* Headings */}
          <ToolbarButton
            onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
            isActive={editor.isActive('heading', { level: 1 })}
            title="Heading 1"
          >
            <Heading1 size={18} />
          </ToolbarButton>
          <ToolbarButton
            onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
            isActive={editor.isActive('heading', { level: 2 })}
            title="Heading 2"
          >
            <Heading2 size={18} />
          </ToolbarButton>
          <ToolbarButton
            onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
            isActive={editor.isActive('heading', { level: 3 })}
            title="Heading 3"
          >
            <Heading3 size={18} />
          </ToolbarButton>

          <ToolbarDivider />

          {/* Text Formatting */}
          <ToolbarButton
            onClick={() => editor.chain().focus().toggleBold().run()}
            isActive={editor.isActive('bold')}
            title="Bold"
          >
            <Bold size={18} />
          </ToolbarButton>
          <ToolbarButton
            onClick={() => editor.chain().focus().toggleItalic().run()}
            isActive={editor.isActive('italic')}
            title="Italic"
          >
            <Italic size={18} />
          </ToolbarButton>
          {editor.can().toggleUnderline?.() && (
            <ToolbarButton
              onClick={() => editor.chain().focus().toggleUnderline().run()}
              isActive={editor.isActive('underline')}
              title="Underline"
            >
              <Underline size={18} />
            </ToolbarButton>
          )}
          <ToolbarButton
            onClick={() => editor.chain().focus().toggleStrike().run()}
            isActive={editor.isActive('strike')}
            title="Strikethrough"
          >
            <Strikethrough size={18} />
          </ToolbarButton>

          <ToolbarDivider />

          {/* Text Color */}
          <div className="relative">
            <ToolbarButton
              onClick={() => { setShowTextColor(!showTextColor); setShowHighlight(false); }}
              isActive={!!editor.getAttributes('textStyle').color}
              title="Text Color"
            >
              <div className="flex flex-col items-center gap-0.5">
                <Palette size={16} />
                <div
                  className="w-4 h-1 rounded-sm"
                  style={{ backgroundColor: editor.getAttributes('textStyle').color || '#444444' }}
                />
              </div>
            </ToolbarButton>
            {showTextColor && (
              <ColorPickerDropdown
                colors={TEXT_COLORS}
                activeColor={editor.getAttributes('textStyle').color || ''}
                onSelect={(color) => {
                  if (color) {
                    editor.chain().focus().setColor(color).run();
                  } else {
                    editor.chain().focus().unsetColor().run();
                  }
                }}
                onClose={() => setShowTextColor(false)}
              />
            )}
          </div>

          {/* Highlight Color */}
          <div className="relative">
            <ToolbarButton
              onClick={() => { setShowHighlight(!showHighlight); setShowTextColor(false); }}
              isActive={editor.isActive('highlight')}
              title="Highlight"
            >
              <div className="flex flex-col items-center gap-0.5">
                <Highlighter size={16} />
                <div
                  className="w-4 h-1 rounded-sm"
                  style={{ backgroundColor: editor.getAttributes('highlight').color || '#fef08a' }}
                />
              </div>
            </ToolbarButton>
            {showHighlight && (
              <ColorPickerDropdown
                colors={HIGHLIGHT_COLORS}
                activeColor={editor.getAttributes('highlight').color || ''}
                onSelect={(color) => {
                  if (color) {
                    editor.chain().focus().toggleHighlight({ color }).run();
                  } else {
                    editor.chain().focus().unsetHighlight().run();
                  }
                }}
                onClose={() => setShowHighlight(false)}
              />
            )}
          </div>

          {/* Font Family */}
          <select
            value={editor.getAttributes('textStyle').fontFamily || ''}
            onChange={(e) => {
              if (e.target.value) {
                editor.chain().focus().setFontFamily(e.target.value).run();
              } else {
                editor.chain().focus().unsetFontFamily().run();
              }
            }}
            title="Font Family"
            className="h-8 px-2 text-xs rounded-md border border-stone-300 dark:border-stone-600 bg-white dark:bg-stone-800 text-stone-700 dark:text-stone-300 cursor-pointer hover:bg-stone-100 dark:hover:bg-stone-700 focus:outline-none focus:ring-1 focus:ring-[#111111]"
          >
            {FONT_FAMILIES.map((font) => (
              <option key={font.label} value={font.value}>
                {font.label}
              </option>
            ))}
          </select>

          <ToolbarDivider />

          {/* Alignment - only show if text align extension is loaded */}
          {editor.can().setTextAlign?.('left') && (
            <>
              <ToolbarButton
                onClick={() => editor.chain().focus().setTextAlign('left').run()}
                isActive={editor.isActive({ textAlign: 'left' })}
                title="Align Left"
              >
                <AlignLeft size={18} />
              </ToolbarButton>
              <ToolbarButton
                onClick={() => editor.chain().focus().setTextAlign('center').run()}
                isActive={editor.isActive({ textAlign: 'center' })}
                title="Align Center"
              >
                <AlignCenter size={18} />
              </ToolbarButton>
              <ToolbarButton
                onClick={() => editor.chain().focus().setTextAlign('right').run()}
                isActive={editor.isActive({ textAlign: 'right' })}
                title="Align Right"
              >
                <AlignRight size={18} />
              </ToolbarButton>
              <ToolbarButton
                onClick={() => editor.chain().focus().setTextAlign('justify').run()}
                isActive={editor.isActive({ textAlign: 'justify' })}
                title="Justify"
              >
                <AlignJustify size={18} />
              </ToolbarButton>
              <ToolbarDivider />
            </>
          )}

          {/* Lists */}
          <ToolbarButton
            onClick={() => editor.chain().focus().toggleBulletList().run()}
            isActive={editor.isActive('bulletList')}
            title="Bullet List"
          >
            <List size={18} />
          </ToolbarButton>
          <ToolbarButton
            onClick={() => editor.chain().focus().toggleOrderedList().run()}
            isActive={editor.isActive('orderedList')}
            title="Numbered List"
          >
            <ListOrdered size={18} />
          </ToolbarButton>

          <ToolbarDivider />

          {/* Indent */}
          <ToolbarButton
            onClick={() => editor.chain().focus().indent().run()}
            title="Increase Indent"
          >
            <IndentIncrease size={18} />
          </ToolbarButton>
          <ToolbarButton
            onClick={() => editor.chain().focus().outdent().run()}
            title="Decrease Indent"
          >
            <IndentDecrease size={18} />
          </ToolbarButton>

          <ToolbarDivider />

          {/* Block Elements */}
          <ToolbarButton
            onClick={() => editor.chain().focus().toggleBlockquote().run()}
            isActive={editor.isActive('blockquote')}
            title="Block Quote"
          >
            <Quote size={18} />
          </ToolbarButton>
          <ToolbarButton
            onClick={() => editor.chain().focus().setHorizontalRule().run()}
            title="Horizontal Rule"
          >
            <Minus size={18} />
          </ToolbarButton>

          <ToolbarDivider />

          {/* Table */}
          {editor.can().insertTable?.({ rows: 3, cols: 3, withHeaderRow: true }) && (
            <ToolbarButton onClick={addTable} title="Insert Table">
              <Table size={18} />
            </ToolbarButton>
          )}

          {/* Table Controls - only show when inside a table */}
          {editor.isActive('table') && (
            <>
              <ToolbarDivider />
              <ToolbarButton
                onClick={() => editor.chain().focus().addRowBefore().run()}
                title="Add Row Above"
              >
                <div className="flex items-center">
                  <RowsIcon size={14} />
                  <Plus size={10} className="-ml-1" />
                </div>
              </ToolbarButton>
              <ToolbarButton
                onClick={() => editor.chain().focus().addRowAfter().run()}
                title="Add Row Below"
              >
                <div className="flex items-center">
                  <Plus size={10} />
                  <RowsIcon size={14} className="-ml-1" />
                </div>
              </ToolbarButton>
              <ToolbarButton
                onClick={() => editor.chain().focus().addColumnBefore().run()}
                title="Add Column Left"
              >
                <div className="flex items-center">
                  <Columns size={14} />
                  <Plus size={10} className="-ml-1" />
                </div>
              </ToolbarButton>
              <ToolbarButton
                onClick={() => editor.chain().focus().addColumnAfter().run()}
                title="Add Column Right"
              >
                <div className="flex items-center">
                  <Plus size={10} />
                  <Columns size={14} className="-ml-1" />
                </div>
              </ToolbarButton>
              <ToolbarButton
                onClick={() => editor.chain().focus().deleteRow().run()}
                title="Delete Row"
              >
                <div className="flex items-center text-red-500">
                  <RowsIcon size={14} />
                  <Trash2 size={10} className="-ml-1" />
                </div>
              </ToolbarButton>
              <ToolbarButton
                onClick={() => editor.chain().focus().deleteColumn().run()}
                title="Delete Column"
              >
                <div className="flex items-center text-red-500">
                  <Columns size={14} />
                  <Trash2 size={10} className="-ml-1" />
                </div>
              </ToolbarButton>
              <ToolbarButton
                onClick={() => editor.chain().focus().deleteTable().run()}
                title="Delete Table"
              >
                <div className="flex items-center text-red-500">
                  <Table size={14} />
                  <Trash2 size={10} className="-ml-1" />
                </div>
              </ToolbarButton>
            </>
          )}

          <ToolbarDivider />

          {/* Clear Formatting */}
          <ToolbarButton
            onClick={() => editor.chain().focus().clearNodes().unsetAllMarks().run()}
            title="Clear Formatting"
          >
            <RemoveFormatting size={18} />
          </ToolbarButton>

          {/* Track Changes */}
          {trackChanges && (
            <>
              <ToolbarDivider />
              <TrackChangesToolbar trackChanges={trackChanges} />
            </>
          )}

          {/* Review Panel toggle */}
          {(trackChanges || comments) && (
            <>
              <ToolbarDivider />
              <ToolbarButton
                onClick={() => onToggleReviewPanel?.()}
                isActive={reviewPanelOpen}
                title="Review Panel"
              >
                <PanelRight size={18} />
              </ToolbarButton>
            </>
          )}

          {/* AI Editing */}
          {aiDrafting && (
            <>
              <ToolbarDivider />
              <AIToolbarButton
                onClick={() => aiDrafting.isPanelOpen ? aiDrafting.closePanel() : aiDrafting.openPanel()}
                isActive={aiDrafting.isPanelOpen}
                title="AI Edit"
              >
                <Sparkles size={15} />
              </AIToolbarButton>
            </>
          )}
        </>
      )}
    </div>
  );
};

export default EditorToolbar;
