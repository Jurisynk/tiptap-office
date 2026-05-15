/**
 * Edit applicator — converts AI edit operations into a single ProseMirror transaction.
 * Implements all 13 operation types from ADR-014.
 */

import type { Editor } from '@tiptap/react';
import type { Node as ProseMirrorNode, Schema } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';
import type {
  EditOperationWithStatus,
  ReplaceTextOp,
  ReplaceParagraphOp,
  InsertAfterOp,
  InsertBeforeOp,
  DeleteOp,
  ReplaceSectionOp,
  AddCommentOp,
  ReplaceCellOp,
  InsertRowOp,
  DeleteRowOp,
  InsertColumnOp,
  DeleteColumnOp,
  InsertTableOp,
  ReplaceTableOp,
} from '../types/editOperations';
import type { Comment } from '../types';
import { findNodeBySynkId, NODE_ID_ATTR } from './nodeIdUtils';
import {
  parseInlineHtml,
  parseBlockHtml,
  injectSynkId,
} from '../agent/htmlParser';

/**
 * Content fields on edit ops carry HTML fragments (see
 * `docs/superpowers/specs/2026-05-15-editor-html-representation.md`).
 * These thin aliases keep call sites readable.
 */
function parseInline(text: string, schema: Schema): ProseMirrorNode[] {
  return text ? parseInlineHtml(text, schema) : [];
}

function parseBlock(text: string, schema: Schema): ProseMirrorNode[] {
  return text ? parseBlockHtml(text, schema) : [];
}

interface NodeResult {
  node: ProseMirrorNode;
  pos: number;
}

/**
 * Find a node by synkId, falling back to the first paragraph in the document
 * when the operation targets a backend-generated placeholder for an empty section.
 */
function findTargetNode(
  doc: ProseMirrorNode,
  synkId: string,
  op: EditOperationWithStatus
): NodeResult | null {
  const found = findNodeBySynkId(doc, synkId);
  if (found) return found;

  // If the backend signals this was an empty-section placeholder,
  // resolve to the first paragraph in the doc as a fallback.
  if (op.empty_section_placeholder) {
    let fallback: NodeResult | null = null;
    doc.descendants((node, pos) => {
      if (fallback) return false;
      if (node.type.name === 'paragraph') {
        fallback = { node, pos };
        return false;
      }
    });
    return fallback;
  }

  return null;
}

/**
 * Apply a list of edit operations as a single ProseMirror transaction.
 * One Ctrl+Z undoes the entire edit plan atomically.
 * Returns the list of operations with updated status.
 */
export function applyEditPlan(
  editor: Editor,
  operations: EditOperationWithStatus[]
): EditOperationWithStatus[] {
  const { state } = editor;
  const tr = state.tr;

  for (const op of operations) {
    if (op.status === 'skipped') continue;

    try {
      switch (op.type) {
        case 'replace_text':
          applyReplaceText(tr, state.doc, state.schema, op);
          break;
        case 'replace_paragraph':
          applyReplaceParagraph(tr, state.doc, state.schema, op);
          break;
        case 'insert_after':
          applyInsertAfter(tr, state.doc, state.schema, op);
          break;
        case 'insert_before':
          applyInsertBefore(tr, state.doc, state.schema, op);
          break;
        case 'delete':
          applyDelete(tr, state.doc, op);
          break;
        case 'replace_section':
          applyReplaceSection(tr, state.doc, state.schema, op);
          break;
        case 'add_comment':
          // Validate target exists; actual mark handling happens in applyAddCommentMarks
          applyAddCommentValidate(state.doc, op);
          break;
        case 'replace_cell':
          applyReplaceCell(tr, state.doc, state.schema, op);
          break;
        case 'insert_row':
          applyInsertRow(tr, state.doc, state.schema, op);
          break;
        case 'delete_row':
          applyDeleteRow(tr, state.doc, op);
          break;
        case 'insert_column':
          applyInsertColumn(tr, state.doc, state.schema, op);
          break;
        case 'delete_column':
          applyDeleteColumn(tr, state.doc, op);
          break;
        case 'insert_table':
          applyInsertTable(tr, state.doc, state.schema, op);
          break;
        case 'replace_table':
          applyReplaceTable(tr, state.doc, state.schema, op);
          break;
        default:
          // All 13 operation types covered; this handles any future additions
          (op as unknown as { status: string; error: string }).status = 'failed';
          (op as unknown as { status: string; error: string }).error = 'Unknown operation type';
      }
      if (op.status !== 'failed') {
        op.status = 'applied';
      }
    } catch (err) {
      op.status = 'failed';
      op.error = err instanceof Error ? err.message : String(err);
    }
  }

  editor.view.dispatch(tr);
  return operations;
}

// --- Paragraph Operations ---

function applyReplaceText(
  tr: Transaction,
  doc: ProseMirrorNode,
  schema: Schema,
  op: ReplaceTextOp
): void {
  const found = findTargetNode(doc, op.target, op as EditOperationWithStatus);
  if (!found) {
    (op as EditOperationWithStatus).status = 'failed';
    (op as EditOperationWithStatus).error = 'Node not found';
    return;
  }

  const { node, pos } = found;
  const textContent = node.textContent;
  const findIndex = textContent.indexOf(op.find);

  if (findIndex === -1) {
    (op as EditOperationWithStatus).status = 'failed';
    (op as EditOperationWithStatus).error = `Text "${op.find}" not found in node`;
    return;
  }

  // Calculate absolute positions, accounting for node start offset
  // +1 for the node opening token
  const contentStart = pos + 1;
  const from = contentStart + findIndex;
  const to = from + op.find.length;

  const replacement = parseInline(op.replace, schema);

  tr.replaceWith(
    tr.mapping.map(from),
    tr.mapping.map(to),
    replacement
  );
}

function applyReplaceParagraph(
  tr: Transaction,
  doc: ProseMirrorNode,
  schema: Schema,
  op: ReplaceParagraphOp
): void {
  const found = findTargetNode(doc, op.target, op as EditOperationWithStatus);
  if (!found) {
    (op as EditOperationWithStatus).status = 'failed';
    (op as EditOperationWithStatus).error = 'Node not found';
    return;
  }

  const { node, pos } = found;

  // Block-type change: the model emits a different tag (`<h2>`, `<li>`) when it
  // wants the block type to switch. Compare parsed block's type against the
  // target's and either whole-node-replace or just swap inner content.
  const blocks = parseBlockHtml(op.content, schema);
  if (blocks.length === 1 && blocks[0].type !== node.type) {
    const newNode = injectSynkId(blocks[0], op.target);
    tr.replaceWith(
      tr.mapping.map(pos),
      tr.mapping.map(pos + node.nodeSize),
      newNode
    );
    return;
  }

  const contentStart = pos + 1;
  const contentEnd = pos + node.nodeSize - 1;
  const replacement = parseInline(op.content, schema);

  tr.replaceWith(
    tr.mapping.map(contentStart),
    tr.mapping.map(contentEnd),
    replacement
  );
}

function applyInsertAfter(
  tr: Transaction,
  doc: ProseMirrorNode,
  schema: Schema,
  op: InsertAfterOp
): void {
  const found = findTargetNode(doc, op.target, op as EditOperationWithStatus);
  if (!found) {
    (op as EditOperationWithStatus).status = 'failed';
    (op as EditOperationWithStatus).error = 'Node not found';
    return;
  }

  const { node, pos } = found;
  const insertPos = pos + node.nodeSize;

  const newNode = createBlockNode(schema, op.new_id, op.content);
  tr.insert(tr.mapping.map(insertPos), newNode);
}

function applyInsertBefore(
  tr: Transaction,
  doc: ProseMirrorNode,
  schema: Schema,
  op: InsertBeforeOp
): void {
  const found = findTargetNode(doc, op.target, op as EditOperationWithStatus);
  if (!found) {
    (op as EditOperationWithStatus).status = 'failed';
    (op as EditOperationWithStatus).error = 'Node not found';
    return;
  }

  const newNode = createBlockNode(schema, op.new_id, op.content);
  tr.insert(tr.mapping.map(found.pos), newNode);
}

function applyDelete(
  tr: Transaction,
  doc: ProseMirrorNode,
  op: DeleteOp
): void {
  const found = findTargetNode(doc, op.target, op as EditOperationWithStatus);
  if (!found) {
    (op as EditOperationWithStatus).status = 'failed';
    (op as EditOperationWithStatus).error = 'Node not found';
    return;
  }

  const { node, pos } = found;
  tr.delete(tr.mapping.map(pos), tr.mapping.map(pos + node.nodeSize));
}

function applyReplaceSection(
  tr: Transaction,
  doc: ProseMirrorNode,
  schema: Schema,
  op: ReplaceSectionOp
): void {
  // Parse the replacement content into nodes
  const newNodes = parseBlock(op.content, schema);
  if (newNodes.length === 0) {
    (op as EditOperationWithStatus).status = 'failed';
    (op as EditOperationWithStatus).error = 'Empty replacement content';
    return;
  }

  // Find all nodes in the section by walking the doc and collecting nodes
  // that appear between section boundaries. For simplicity, replace based
  // on the first and last node IDs found in the content.
  // This is a simplified implementation — full section boundary detection
  // would require the section detector.
  const fragment = schema.nodes.doc
    ? undefined // fragments are created from arrays
    : undefined;

  // For now, insert new nodes and let the caller handle section boundaries
  // A full implementation would use detectSections to find boundaries
  (op as EditOperationWithStatus).status = 'failed';
  (op as EditOperationWithStatus).error = 'replace_section requires section boundary detection — use targeted operations instead';
}

// --- Table Operations ---

function applyReplaceCell(
  tr: Transaction,
  doc: ProseMirrorNode,
  schema: Schema,
  op: ReplaceCellOp
): void {
  const found = findNodeBySynkId(doc, op.target);
  if (!found) {
    (op as EditOperationWithStatus).status = 'failed';
    (op as EditOperationWithStatus).error = 'Cell not found';
    return;
  }

  const { node, pos } = found;
  const contentStart = pos + 1;
  const contentEnd = pos + node.nodeSize - 1;

  let contentNodes: ProseMirrorNode[];

  if (op.paragraphs) {
    // Complex cell: multiple paragraphs
    contentNodes = op.paragraphs.map((p) =>
      createParagraphNode(schema, p.id, p.content)
    );
  } else {
    // Simple cell: single paragraph
    const textNodes = parseInline(op.content || '', schema);
    const para = schema.nodes.paragraph.create(null, textNodes.length > 0 ? textNodes : undefined);
    contentNodes = [para];
  }

  tr.replaceWith(
    tr.mapping.map(contentStart),
    tr.mapping.map(contentEnd),
    contentNodes
  );
}

function applyInsertRow(
  tr: Transaction,
  doc: ProseMirrorNode,
  schema: Schema,
  op: InsertRowOp
): void {
  const tableFound = findNodeBySynkId(doc, op.table);
  if (!tableFound) {
    (op as EditOperationWithStatus).status = 'failed';
    (op as EditOperationWithStatus).error = 'Table not found';
    return;
  }

  const { node: tableNode, pos: tablePos } = tableFound;

  // Find the position after the target row
  let rowIndex = 0;
  let insertPos = tablePos + 1; // start after table opening

  tableNode.forEach((row, offset) => {
    if (row.type.name === 'tableRow') {
      if (rowIndex <= op.after_row) {
        insertPos = tablePos + 1 + offset + row.nodeSize;
      }
      rowIndex++;
    }
  });

  // Create the new row
  const cells = op.cells.map((cell) => {
    const textNodes = parseInline(cell.content, schema);
    const para = schema.nodes.paragraph.create(null, textNodes.length > 0 ? textNodes : undefined);
    return schema.nodes.tableCell.create(
      { [NODE_ID_ATTR]: cell.id },
      para
    );
  });

  const newRow = schema.nodes.tableRow.create(null, cells);
  tr.insert(tr.mapping.map(insertPos), newRow);
}

function applyDeleteRow(
  tr: Transaction,
  doc: ProseMirrorNode,
  op: DeleteRowOp
): void {
  const tableFound = findNodeBySynkId(doc, op.table);
  if (!tableFound) {
    (op as EditOperationWithStatus).status = 'failed';
    (op as EditOperationWithStatus).error = 'Table not found';
    return;
  }

  const { node: tableNode, pos: tablePos } = tableFound;

  let rowIndex = 0;
  tableNode.forEach((row, offset) => {
    if (row.type.name === 'tableRow' && rowIndex === op.row) {
      const rowPos = tablePos + 1 + offset;
      tr.delete(tr.mapping.map(rowPos), tr.mapping.map(rowPos + row.nodeSize));
    }
    if (row.type.name === 'tableRow') rowIndex++;
  });
}

function applyInsertColumn(
  tr: Transaction,
  doc: ProseMirrorNode,
  schema: Schema,
  op: InsertColumnOp
): void {
  const tableFound = findNodeBySynkId(doc, op.table);
  if (!tableFound) {
    (op as EditOperationWithStatus).status = 'failed';
    (op as EditOperationWithStatus).error = 'Table not found';
    return;
  }

  const { node: tableNode, pos: tablePos } = tableFound;

  let dataRowIndex = 0;

  tableNode.forEach((row, rowOffset) => {
    if (row.type.name !== 'tableRow') return;

    const isHeaderRow = row.child(0)?.type.name === 'tableHeader';

    // Find insert position within the row: after the after_column cell
    let cellIndex = 0;
    let cellInsertPos = tablePos + 1 + rowOffset + 1; // row start

    row.forEach((cell, cellOffset) => {
      if (cellIndex <= op.after_column) {
        cellInsertPos = tablePos + 1 + rowOffset + 1 + cellOffset + cell.nodeSize;
      }
      cellIndex++;
    });

    // Determine cell content and ID
    let cellData: { id: string; content: string };
    if (isHeaderRow) {
      cellData = op.header;
    } else {
      cellData = op.cells[dataRowIndex] || { id: '', content: '' };
      dataRowIndex++;
    }

    const textNodes = parseInline(cellData.content, schema);
    const para = schema.nodes.paragraph.create(null, textNodes.length > 0 ? textNodes : undefined);

    const cellType = isHeaderRow ? schema.nodes.tableHeader : schema.nodes.tableCell;
    const newCell = cellType.create(
      { [NODE_ID_ATTR]: cellData.id },
      para
    );

    tr.insert(tr.mapping.map(cellInsertPos), newCell);
  });
}

function applyDeleteColumn(
  tr: Transaction,
  doc: ProseMirrorNode,
  op: DeleteColumnOp
): void {
  const tableFound = findNodeBySynkId(doc, op.table);
  if (!tableFound) {
    (op as EditOperationWithStatus).status = 'failed';
    (op as EditOperationWithStatus).error = 'Table not found';
    return;
  }

  const { node: tableNode, pos: tablePos } = tableFound;

  // Delete cells in reverse row order to avoid position shifts
  const deletions: { from: number; to: number }[] = [];

  tableNode.forEach((row, rowOffset) => {
    if (row.type.name !== 'tableRow') return;

    let cellIndex = 0;
    row.forEach((cell, cellOffset) => {
      if (cellIndex === op.column) {
        const cellPos = tablePos + 1 + rowOffset + 1 + cellOffset;
        deletions.push({ from: cellPos, to: cellPos + cell.nodeSize });
      }
      cellIndex++;
    });
  });

  // Apply deletions in reverse order
  for (let i = deletions.length - 1; i >= 0; i--) {
    const { from, to } = deletions[i];
    tr.delete(tr.mapping.map(from), tr.mapping.map(to));
  }
}

function applyInsertTable(
  tr: Transaction,
  doc: ProseMirrorNode,
  schema: Schema,
  op: InsertTableOp
): void {
  const afterFound = findNodeBySynkId(doc, op.after);
  if (!afterFound) {
    (op as EditOperationWithStatus).status = 'failed';
    (op as EditOperationWithStatus).error = 'Target node not found';
    return;
  }

  const insertPos = afterFound.pos + afterFound.node.nodeSize;
  const tableNode = buildTableNode(schema, op.table_id, op.headers, op.rows);
  tr.insert(tr.mapping.map(insertPos), tableNode);
}

function applyReplaceTable(
  tr: Transaction,
  doc: ProseMirrorNode,
  schema: Schema,
  op: ReplaceTableOp
): void {
  const found = findNodeBySynkId(doc, op.target);
  if (!found) {
    (op as EditOperationWithStatus).status = 'failed';
    (op as EditOperationWithStatus).error = 'Table not found';
    return;
  }

  const { node, pos } = found;
  const tableNode = buildTableNode(schema, op.target, op.headers, op.rows);
  tr.replaceWith(
    tr.mapping.map(pos),
    tr.mapping.map(pos + node.nodeSize),
    tableNode
  );
}

// --- Helpers ---

/**
 * Create the appropriate block node (heading, list item, or paragraph) based
 * on markdown prefixes in the content string.  Falls back to a plain paragraph
 * when no block-level marker is detected.
 */
function createBlockNode(
  schema: Schema,
  synkId: string,
  content: string
): ProseMirrorNode {
  // Parse as a block fragment. If exactly one block returned, that's the new
  // node (with synkId injected). Otherwise wrap inline content in a paragraph
  // so we always produce *something*.
  const blocks = parseBlockHtml(content, schema);
  if (blocks.length === 1) {
    return injectSynkId(blocks[0], synkId);
  }
  const textNodes = parseInlineHtml(content, schema);
  return schema.nodes.paragraph.create(
    { [NODE_ID_ATTR]: synkId },
    textNodes.length > 0 ? textNodes : undefined,
  );
}

/** Simple paragraph node — used by table cell helpers where block detection is unwanted. */
function createParagraphNode(
  schema: Schema,
  synkId: string,
  content: string
): ProseMirrorNode {
  const textNodes = parseInline(content, schema);
  return schema.nodes.paragraph.create(
    { [NODE_ID_ATTR]: synkId },
    textNodes.length > 0 ? textNodes : undefined
  );
}

function buildTableNode(
  schema: Schema,
  tableId: string,
  headers: { id: string; content: string }[],
  rows: { id: string; content: string }[][]
): ProseMirrorNode {
  const allRows: ProseMirrorNode[] = [];

  // Header row
  if (headers.length > 0) {
    const headerCells = headers.map((h) => {
      const textNodes = parseInline(h.content, schema);
      const para = schema.nodes.paragraph.create(null, textNodes.length > 0 ? textNodes : undefined);
      return schema.nodes.tableHeader.create(
        { [NODE_ID_ATTR]: h.id },
        para
      );
    });
    allRows.push(schema.nodes.tableRow.create(null, headerCells));
  }

  // Data rows
  for (const row of rows) {
    const cells = row.map((cell) => {
      const textNodes = parseInline(cell.content, schema);
      const para = schema.nodes.paragraph.create(null, textNodes.length > 0 ? textNodes : undefined);
      return schema.nodes.tableCell.create(
        { [NODE_ID_ATTR]: cell.id },
        para
      );
    });
    allRows.push(schema.nodes.tableRow.create(null, cells));
  }

  return schema.nodes.table.create(
    { [NODE_ID_ATTR]: tableId },
    allRows
  );
}

/**
 * Apply a single operation as its own ProseMirror transaction (separate undo step).
 * Returns the operation with updated status.
 */
export function applySingleOp(
  editor: Editor,
  operation: EditOperationWithStatus
): EditOperationWithStatus {
  const { state } = editor;
  const tr = state.tr;
  const op = { ...operation };

  try {
    switch (op.type) {
      case 'replace_text':
        applyReplaceText(tr, state.doc, state.schema, op);
        break;
      case 'replace_paragraph':
        applyReplaceParagraph(tr, state.doc, state.schema, op);
        break;
      case 'insert_after':
        applyInsertAfter(tr, state.doc, state.schema, op);
        break;
      case 'insert_before':
        applyInsertBefore(tr, state.doc, state.schema, op);
        break;
      case 'delete':
        applyDelete(tr, state.doc, op);
        break;
      case 'replace_section':
        applyReplaceSection(tr, state.doc, state.schema, op);
        break;
      case 'add_comment':
        applyAddCommentValidate(state.doc, op);
        break;
      case 'replace_cell':
        applyReplaceCell(tr, state.doc, state.schema, op);
        break;
      case 'insert_row':
        applyInsertRow(tr, state.doc, state.schema, op);
        break;
      case 'delete_row':
        applyDeleteRow(tr, state.doc, op);
        break;
      case 'insert_column':
        applyInsertColumn(tr, state.doc, state.schema, op);
        break;
      case 'delete_column':
        applyDeleteColumn(tr, state.doc, op);
        break;
      case 'insert_table':
        applyInsertTable(tr, state.doc, state.schema, op);
        break;
      case 'replace_table':
        applyReplaceTable(tr, state.doc, state.schema, op);
        break;
      default:
        (op as unknown as { status: string; error: string }).status = 'failed';
        (op as unknown as { status: string; error: string }).error = 'Unknown operation type';
    }
    if (op.status !== 'failed') {
      op.status = 'applied';
    }
  } catch (err) {
    op.status = 'failed';
    op.error = err instanceof Error ? err.message : String(err);
  }

  editor.view.dispatch(tr);
  return op;
}

/**
 * Get the text content of a node by its synkId.
 * Returns empty string if not found.
 */
export function getNodeTextBySynkId(editor: Editor, synkId: string): string {
  const found = findNodeBySynkId(editor.state.doc, synkId);
  if (!found) return '';
  return found.node.textContent;
}

/**
 * After edits are applied, add inline comment marks on affected nodes
 * with the LLM's reasoning text. Dispatches a separate transaction so
 * the comments form their own undo step.
 *
 * Returns Comment objects ready to merge into the comments state.
 */
export function addReasoningComments(
  editor: Editor,
  operations: EditOperationWithStatus[]
): Comment[] {
  const { state } = editor;
  const tr = state.tr;
  const commentMarkType = state.schema.marks.inlineComment;
  if (!commentMarkType) return [];

  const comments: Comment[] = [];

  for (const op of operations) {
    if (op.status !== 'applied' || !op.reasoning) continue;

    const synkId = getCommentTargetId(op);
    if (!synkId) continue;

    const found = findNodeBySynkId(state.doc, synkId);
    if (!found) continue;

    const { node, pos } = found;
    const textContent = node.textContent;
    if (!textContent) continue;

    // Mark the full text content of the affected node
    const from = pos + 1;
    const to = pos + node.nodeSize - 1;
    if (from >= to) continue;

    const commentId = crypto.randomUUID();

    tr.addMark(from, to, commentMarkType.create({ commentId, severity: 'low', resolved: true, isAI: true }));

    comments.push({
      id: commentId,
      author: { username: 'AI', isAI: true },
      text: op.reasoning,
      replies: [],
      resolved: true,
      severity: 'low',
      createdAt: new Date().toISOString(),
      from,
      to,
      selectedText: textContent,
    });
  }

  if (comments.length > 0) {
    editor.view.dispatch(tr);
  }

  return comments;
}

/**
 * Validate that the target node exists for an add_comment operation.
 * The actual mark handling is deferred to applyAddCommentMarks.
 */
function applyAddCommentValidate(
  doc: ProseMirrorNode,
  op: AddCommentOp & { status?: string; error?: string }
): void {
  const found = findNodeBySynkId(doc, op.target);
  if (!found) {
    op.status = 'failed';
    op.error = 'Node not found';
  }
}

/**
 * Process all applied add_comment operations: resolve existing comments on
 * target nodes and attach new inline comment marks.
 *
 * Dispatches a separate ProseMirror transaction (like addReasoningComments).
 * Returns new Comment objects to merge into state and IDs of resolved comments.
 */
export function applyAddCommentMarks(
  editor: Editor,
  operations: EditOperationWithStatus[],
  options?: { skipResolve?: boolean }
): { newComments: Comment[]; resolvedCommentIds: string[] } {
  const { state } = editor;
  const tr = state.tr;
  const commentMarkType = state.schema.marks.inlineComment;
  if (!commentMarkType) return { newComments: [], resolvedCommentIds: [] };

  const newComments: Comment[] = [];
  const resolvedCommentIds: string[] = [];

  for (const op of operations) {
    if (op.type !== 'add_comment' || op.status !== 'applied') continue;

    const found = findNodeBySynkId(state.doc, op.target);
    if (!found) continue;

    const { node, pos } = found;
    const textContent = node.textContent;
    if (!textContent) continue;

    const from = pos + 1;
    const to = pos + node.nodeSize - 1;
    if (from >= to) continue;

    // Clean up stale AI reasoning marks (already resolved) on this node.
    // Never touch unresolved marks — those are user-added open comments.
    if (!options?.skipResolve) {
      node.descendants((child, childPos) => {
        if (!child.isText) return;
        for (const mark of child.marks) {
          if (mark.type.name === 'inlineComment' && mark.attrs.commentId && mark.attrs.resolved) {
            const absFrom = pos + 1 + childPos;
            const absTo = absFrom + child.nodeSize;
            tr.removeMark(absFrom, absTo, mark);
            if (!resolvedCommentIds.includes(mark.attrs.commentId)) {
              resolvedCommentIds.push(mark.attrs.commentId);
            }
          }
        }
      });
    }

    // Map API severity to our type (default to 'moderate')
    const severity = (op.comment_severity === 'high' || op.comment_severity === 'low')
      ? op.comment_severity
      : 'moderate' as const;

    // Add the new comment mark
    const commentId = crypto.randomUUID();
    const resolved = !options?.skipResolve;
    tr.addMark(from, to, commentMarkType.create({ commentId, severity, resolved, isAI: true }));

    newComments.push({
      id: commentId,
      author: { username: op.comment_author, isAI: true },
      text: op.comment_text,
      replies: [],
      resolved,
      severity,
      createdAt: new Date().toISOString(),
      from,
      to,
      selectedText: textContent,
    });
  }

  if (newComments.length > 0 || resolvedCommentIds.length > 0) {
    editor.view.dispatch(tr);
  }

  return { newComments, resolvedCommentIds };
}

/** Determine which node to attach the reasoning comment to. */
function getCommentTargetId(op: EditOperationWithStatus): string | null {
  switch (op.type) {
    case 'replace_text':
    case 'replace_paragraph':
    case 'replace_cell':
      return op.target;
    case 'insert_after':
    case 'insert_before':
      return op.new_id;
    // add_comment has its own comment handling; delete / table-structural ops have no content to comment on
    case 'add_comment':
    default:
      return null;
  }
}

/**
 * Generate a string key for an applied operation (used in confirm request).
 */
export function operationKey(op: EditOperationWithStatus): string {
  switch (op.type) {
    case 'replace_text':
    case 'replace_paragraph':
    case 'delete':
    case 'replace_cell':
    case 'replace_section':
    case 'add_comment':
      return `${op.type}:${op.target}`;
    case 'insert_after':
      return `${op.type}:${op.new_id}`;
    case 'insert_before':
      return `${op.type}:${op.new_id}`;
    case 'insert_row':
      return `${op.type}:${op.table}:row${op.after_row + 1}`;
    case 'delete_row':
      return `${op.type}:${op.table}:row${op.row}`;
    case 'insert_column':
      return `${op.type}:${op.table}:col${op.after_column + 1}`;
    case 'delete_column':
      return `${op.type}:${op.table}:col${op.column}`;
    case 'insert_table':
      return `${op.type}:${op.table_id}`;
    case 'replace_table':
      return `${op.type}:${op.target}`;
    default:
      return `unknown`;
  }
}
