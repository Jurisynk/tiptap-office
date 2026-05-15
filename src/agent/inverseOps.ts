/**
 * Inverse-op capture for structural table ops that bypass suggestion mode.
 * See spec §8.8.
 *
 * Content ops (replace_text, insert_after, etc.) are revertible via
 * suggestion-mode rejection and do not need an inverse — only the six ops
 * below need one.
 */

import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type {
  EditOperation,
  InsertRowOp,
  DeleteRowOp,
  InsertColumnOp,
  DeleteColumnOp,
  InsertTableOp,
  ReplaceTableOp,
} from '../types/editOperations';
import { findNodeBySynkId, NODE_ID_ATTR } from '../utils/nodeIdUtils';
import { serializeInlineHtml } from './htmlSerializer';

const REVERT_REASONING = 'agent revert';

/**
 * Compute the inverse of a structural op, evaluated against `docBefore`
 * (the doc state immediately prior to applying `op`). Returns null when
 * the inverse cannot be derived — callers fall back to recording the
 * change without revert capability.
 */
export function computeInverse(
  op: EditOperation,
  docBefore: ProseMirrorNode,
): EditOperation | null {
  switch (op.type) {
    case 'insert_row':
      return inverseInsertRow(op);
    case 'delete_row':
      return inverseDeleteRow(op, docBefore);
    case 'insert_column':
      return inverseInsertColumn(op);
    case 'delete_column':
      return inverseDeleteColumn(op, docBefore);
    case 'insert_table':
      return inverseInsertTable(op);
    case 'replace_table':
      return inverseReplaceTable(op, docBefore);
    default:
      return null;
  }
}

function inverseInsertRow(op: InsertRowOp): EditOperation {
  return {
    type: 'delete_row',
    table: op.table,
    row: op.after_row + 1,
    reasoning: REVERT_REASONING,
  };
}

function inverseDeleteRow(op: DeleteRowOp, docBefore: ProseMirrorNode): EditOperation | null {
  const tableFound = findNodeBySynkId(docBefore, op.table);
  if (!tableFound) return null;

  const rowNode = nthTableRow(tableFound.node, op.row);
  if (!rowNode) return null;

  const cells: { id: string; content: string }[] = [];
  rowNode.forEach((cell) => {
    const id = (cell.attrs[NODE_ID_ATTR] as string | undefined) ?? '';
    cells.push({ id, content: serializeCellInline(cell) });
  });

  return {
    type: 'insert_row',
    table: op.table,
    after_row: op.row - 1,
    cells,
    reasoning: REVERT_REASONING,
  };
}

function inverseInsertColumn(op: InsertColumnOp): EditOperation {
  return {
    type: 'delete_column',
    table: op.table,
    column: op.after_column + 1,
    reasoning: REVERT_REASONING,
  };
}

function inverseDeleteColumn(op: DeleteColumnOp, docBefore: ProseMirrorNode): EditOperation | null {
  const tableFound = findNodeBySynkId(docBefore, op.table);
  if (!tableFound) return null;

  let header: { id: string; content: string } | null = null;
  const cells: { id: string; content: string }[] = [];

  tableFound.node.forEach((row) => {
    if (row.type.name !== 'tableRow') return;
    const cell = nthCell(row, op.column);
    if (!cell) return;
    const id = (cell.attrs[NODE_ID_ATTR] as string | undefined) ?? '';
    const entry = { id, content: serializeCellInline(cell) };
    if (cell.type.name === 'tableHeader') {
      header = entry;
    } else {
      cells.push(entry);
    }
  });

  // insert_column requires a header even for header-less tables; synthesize one if needed
  const safeHeader = header ?? { id: '', content: '' };

  return {
    type: 'insert_column',
    table: op.table,
    after_column: op.column - 1,
    header: safeHeader,
    cells,
    reasoning: REVERT_REASONING,
  };
}

function inverseInsertTable(op: InsertTableOp): EditOperation {
  return {
    type: 'delete',
    target: op.table_id,
    reasoning: REVERT_REASONING,
  };
}

function inverseReplaceTable(
  op: ReplaceTableOp,
  docBefore: ProseMirrorNode,
): EditOperation | null {
  const tableFound = findNodeBySynkId(docBefore, op.target);
  if (!tableFound) return null;

  const headers: { id: string; content: string }[] = [];
  const rows: { id: string; content: string }[][] = [];

  tableFound.node.forEach((row) => {
    if (row.type.name !== 'tableRow') return;
    const isHeaderRow = row.firstChild?.type.name === 'tableHeader';
    const cells: { id: string; content: string }[] = [];
    row.forEach((cell) => {
      const id = (cell.attrs[NODE_ID_ATTR] as string | undefined) ?? '';
      cells.push({ id, content: serializeCellInline(cell) });
    });
    if (isHeaderRow && headers.length === 0) {
      headers.push(...cells);
    } else {
      rows.push(cells);
    }
  });

  return {
    type: 'replace_table',
    target: op.target,
    headers,
    rows,
    reasoning: REVERT_REASONING,
  };
}

/** Find the Nth `tableRow` child of a table node (0-based). */
function nthTableRow(tableNode: ProseMirrorNode, n: number): ProseMirrorNode | null {
  let idx = 0;
  let result: ProseMirrorNode | null = null;
  tableNode.forEach((child) => {
    if (child.type.name !== 'tableRow') return;
    if (idx === n) result = child;
    idx++;
  });
  return result;
}

/** Find the Nth cell child of a tableRow node (0-based). */
function nthCell(rowNode: ProseMirrorNode, n: number): ProseMirrorNode | null {
  let idx = 0;
  let result: ProseMirrorNode | null = null;
  rowNode.forEach((child) => {
    if (idx === n) result = child;
    idx++;
  });
  return result;
}

/**
 * Capture a cell's content as an HTML fragment so the inverse op can feed it
 * back through the same parser used for forward ops. For multi-paragraph
 * cells this loses the per-paragraph synkIds — acceptable since revert
 * recreates the cell wholesale.
 */
function serializeCellInline(cell: ProseMirrorNode): string {
  const parts: string[] = [];
  cell.forEach((child) => {
    if (child.type.name === 'paragraph') {
      parts.push(serializeInlineHtml(child));
    } else {
      parts.push(child.textContent);
    }
  });
  return parts.join(' ');
}
