'use client';

import React from 'react';
import type { Editor } from '@tiptap/react';
import {
  Replace,
  Plus,
  Trash2,
  ArrowDown,
  ArrowUp,
  Table,
  Columns,
  RowsIcon,
  Eye,
  EyeOff,
  Check,
  CircleAlert,
} from 'lucide-react';
import type { EditOperationWithStatus } from '../types/editOperations';
import { getNodeTextBySynkId } from '../utils/editApplicator';
import { useI18n } from '../i18n';

interface EditOperationCardProps {
  operation: EditOperationWithStatus;
  index: number;
  editor: Editor | null;
  onToggle: (index: number) => void;
  onApplySingle: (index: number) => void;
}

const OP_ICONS: Record<string, React.ReactNode> = {
  replace_text: <Replace size={14} />,
  replace_paragraph: <Replace size={14} />,
  insert_after: <ArrowDown size={14} />,
  insert_before: <ArrowUp size={14} />,
  delete: <Trash2 size={14} />,
  replace_section: <Replace size={14} />,
  replace_cell: <Replace size={14} />,
  insert_row: <RowsIcon size={14} />,
  delete_row: <Trash2 size={14} />,
  insert_column: <Columns size={14} />,
  delete_column: <Trash2 size={14} />,
  insert_table: <Table size={14} />,
  replace_table: <Table size={14} />,
};

const STATUS_STYLES: Record<string, string> = {
  pending: 'border-stone-200 dark:border-stone-700',
  applied: 'border-green-300 dark:border-green-700 bg-green-50/50 dark:bg-green-950/20',
  failed: 'border-red-300 dark:border-red-700 bg-red-50/50 dark:bg-red-950/20',
  skipped: 'border-stone-200 dark:border-stone-700 opacity-50',
  conflicted: 'border-amber-300 dark:border-amber-700 bg-amber-50/50 dark:bg-amber-950/20',
};

function formatOpType(type: string): string {
  return type.replace(/_/g, ' ');
}

function getTargetId(op: EditOperationWithStatus): string {
  if ('target' in op) return op.target;
  if ('table' in op) return (op as { table: string }).table;
  if ('after' in op) return (op as { after: string }).after;
  return '';
}

/** Get the current text of a node, used for diffing */
function getCurrentContent(editor: Editor | null, synkId: string): string {
  if (!editor) return '';
  return getNodeTextBySynkId(editor, synkId);
}

/** Renders a git-style diff block */
function DiffBlock({
  oldLines,
  newLines,
}: {
  oldLines?: string[];
  newLines?: string[];
}) {
  return (
    <div className="mt-2 rounded-md border border-stone-200 dark:border-stone-700 overflow-hidden text-xs font-mono">
      {oldLines &&
        oldLines.map((line, i) => (
          <div
            key={`old-${i}`}
            className="flex items-start bg-red-50 dark:bg-red-950/30 border-b border-stone-100 dark:border-stone-800 last:border-b-0"
          >
            <span className="flex-shrink-0 w-6 text-center text-red-400 dark:text-red-500 select-none py-0.5">
              -
            </span>
            <span className="text-red-700 dark:text-red-300 py-0.5 pr-2 break-all whitespace-pre-wrap">
              {line}
            </span>
          </div>
        ))}
      {newLines &&
        newLines.map((line, i) => (
          <div
            key={`new-${i}`}
            className="flex items-start bg-green-50 dark:bg-green-950/30 border-b border-stone-100 dark:border-stone-800 last:border-b-0"
          >
            <span className="flex-shrink-0 w-6 text-center text-green-400 dark:text-green-500 select-none py-0.5">
              +
            </span>
            <span className="text-green-700 dark:text-green-300 py-0.5 pr-2 break-all whitespace-pre-wrap">
              {line}
            </span>
          </div>
        ))}
    </div>
  );
}

/** Split text into displayable lines, trimming but preserving structure */
function toLines(text: string): string[] {
  if (!text) return [];
  const lines = text.split('\n');
  // Filter empty trailing lines but keep meaningful content
  while (lines.length > 0 && lines[lines.length - 1].trim() === '') {
    lines.pop();
  }
  return lines.length > 0 ? lines : [text];
}

const EditOperationCard: React.FC<EditOperationCardProps> = ({
  operation,
  index,
  editor,
  onToggle,
  onApplySingle,
}) => {
  const { t } = useI18n();
  const isPending = operation.status === 'pending';
  const isSkipped = operation.status === 'skipped';
  const isApplied = operation.status === 'applied';
  const isFailed = operation.status === 'failed';
  const statusStyle = STATUS_STYLES[operation.status || 'pending'] || STATUS_STYLES.pending;

  // Build diff data based on operation type
  const renderDiff = () => {
    switch (operation.type) {
      case 'replace_text': {
        return (
          <DiffBlock
            oldLines={toLines(operation.find)}
            newLines={toLines(operation.replace)}
          />
        );
      }
      case 'replace_paragraph': {
        const current = getCurrentContent(editor, operation.target);
        return (
          <DiffBlock
            oldLines={current ? toLines(current) : undefined}
            newLines={toLines(operation.content)}
          />
        );
      }
      case 'insert_after':
      case 'insert_before': {
        return <DiffBlock newLines={toLines(operation.content)} />;
      }
      case 'delete': {
        const current = getCurrentContent(editor, operation.target);
        return (
          <DiffBlock
            oldLines={current ? toLines(current) : [t('editor.ai.nodeWillBeDeleted')]}
          />
        );
      }
      case 'replace_cell': {
        const current = getCurrentContent(editor, operation.target);
        const newContent = operation.paragraphs
          ? operation.paragraphs.map((p) => p.content).join('\n')
          : operation.content || '';
        return (
          <DiffBlock
            oldLines={current ? toLines(current) : undefined}
            newLines={toLines(newContent)}
          />
        );
      }
      case 'replace_section': {
        return <DiffBlock newLines={toLines(operation.content)} />;
      }
      case 'insert_row': {
        const cells = operation.cells.map((c) => c.content).join(' | ');
        return <DiffBlock newLines={[`| ${cells} |`]} />;
      }
      case 'delete_row': {
        return (
          <DiffBlock
            oldLines={[`Row ${operation.row + 1} in table ${operation.table}`]}
          />
        );
      }
      case 'insert_column': {
        const header = operation.header.content;
        return <DiffBlock newLines={[`Column: ${header}`]} />;
      }
      case 'delete_column': {
        return (
          <DiffBlock
            oldLines={[`Column ${operation.column + 1} in table ${operation.table}`]}
          />
        );
      }
      case 'insert_table': {
        const headerRow = operation.headers.map((h) => h.content).join(' | ');
        const lines = [`| ${headerRow} |`];
        for (const row of operation.rows) {
          lines.push(`| ${row.map((c) => c.content).join(' | ')} |`);
        }
        return <DiffBlock newLines={lines} />;
      }
      case 'replace_table': {
        const headerRow = operation.headers.map((h) => h.content).join(' | ');
        const lines = [`| ${headerRow} |`];
        for (const row of operation.rows) {
          lines.push(`| ${row.map((c) => c.content).join(' | ')} |`);
        }
        return (
          <DiffBlock
            oldLines={[`[table ${operation.target}]`]}
            newLines={lines}
          />
        );
      }
      default:
        return null;
    }
  };

  return (
    <div className={`border rounded-lg p-3 transition-all ${statusStyle}`}>
      {/* Header row */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-stone-500 dark:text-stone-400 flex-shrink-0">
            {OP_ICONS[operation.type] || <Replace size={14} />}
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-medium uppercase tracking-wide text-stone-500 dark:text-stone-400">
                {formatOpType(operation.type)}
              </span>
              <code className="text-xs px-1.5 py-0.5 bg-stone-100 dark:bg-stone-800 rounded text-stone-600 dark:text-stone-300 font-mono">
                {getTargetId(operation)}
              </code>
              {isApplied && (
                <span className="inline-flex items-center gap-1 text-xs text-green-600 dark:text-green-400 font-medium">
                  <Check size={12} />
                  {t('editor.ai.applied')}
                </span>
              )}
              {isFailed && (
                <span className="inline-flex items-center gap-1 text-xs text-red-600 dark:text-red-400 font-medium">
                  <CircleAlert size={12} />
                  {t('editor.ai.failed')}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Actions for pending/skipped operations */}
        {(isPending || isSkipped) && (
          <div className="flex items-center gap-1 flex-shrink-0">
            {isPending && (
              <button
                onClick={() => onApplySingle(index)}
                className="px-2 py-0.5 text-xs font-medium rounded bg-[#111111] text-white hover:bg-[#222222] transition-colors"
                title={t('editor.ai.applySingle')}
              >
                {t('editor.ai.applySingle')}
              </button>
            )}
            <button
              onClick={() => onToggle(index)}
              className="p-1 rounded hover:bg-stone-100 dark:hover:bg-stone-700 transition-colors"
              title={isSkipped ? t('editor.ai.include') : t('editor.ai.skip')}
            >
              {isSkipped ? (
                <EyeOff size={16} className="text-stone-400" />
              ) : (
                <Eye size={16} className="text-stone-600 dark:text-stone-300" />
              )}
            </button>
          </div>
        )}
      </div>

      {/* Reasoning */}
      <p className="text-sm text-stone-600 dark:text-stone-300 mt-1.5 line-clamp-2">
        {operation.reasoning}
      </p>

      {/* Error message */}
      {operation.error && (
        <p className="text-xs text-red-500 mt-1">{operation.error}</p>
      )}

      {/* Git-like diff */}
      {!isSkipped && renderDiff()}
    </div>
  );
};

export default EditOperationCard;
