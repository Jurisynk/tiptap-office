/**
 * Edit operation types for the AI editing pipeline (ADR-014).
 * 13 operation types across paragraph and table categories.
 */

// --- Paragraph Operations ---

export interface ReplaceTextOp {
  type: 'replace_text';
  target: string; // synkId (p:xxxx or c:xxxx)
  find: string;
  replace: string;
  reasoning: string;
}

export interface ReplaceParagraphOp {
  type: 'replace_paragraph';
  target: string; // synkId (p:xxxx)
  content: string;
  reasoning: string;
}

export interface InsertAfterOp {
  type: 'insert_after';
  target: string; // synkId of node to insert after
  new_id: string; // backend-generated synkId for the new node
  content: string;
  reasoning: string;
}

export interface InsertBeforeOp {
  type: 'insert_before';
  target: string;
  new_id: string;
  content: string;
  reasoning: string;
}

export interface DeleteOp {
  type: 'delete';
  target: string; // synkId (p:xxxx or t:xxxx)
  reasoning: string;
}

export interface ReplaceSectionOp {
  type: 'replace_section';
  target: string; // section ID (synk-section-N)
  content: string; // full markdown content with «id» prefixes
  reasoning: string;
}

// --- Comment Operations ---

export interface AddCommentOp {
  type: 'add_comment';
  target: string; // synkId (p:xxxx or t:xxxx)
  comment_text: string;
  comment_author: string;
  comment_severity: string; // "critical" | "major" | "minor" | "info"
  comment_act: string; // Compliance act id or comma-separated list — interpreted by the consumer's loadComplianceAct callback
  comment_article: string; // e.g. "Article 6(1)"
  reasoning: string;
}

// --- Table Operations ---

export interface ReplaceCellOp {
  type: 'replace_cell';
  target: string; // cell synkId (c:xxxx)
  content?: string; // simple cell content
  paragraphs?: { id: string; content: string }[]; // complex cell content
  reasoning: string;
}

export interface InsertRowOp {
  type: 'insert_row';
  table: string; // table synkId (t:xxxx)
  after_row: number; // 0-based index
  cells: { id: string; content: string }[];
  reasoning: string;
}

export interface DeleteRowOp {
  type: 'delete_row';
  table: string;
  row: number; // 0-based index
  reasoning: string;
}

export interface InsertColumnOp {
  type: 'insert_column';
  table: string;
  after_column: number; // 0-based index
  header: { id: string; content: string };
  cells: { id: string; content: string }[];
  reasoning: string;
}

export interface DeleteColumnOp {
  type: 'delete_column';
  table: string;
  column: number; // 0-based index
  reasoning: string;
}

export interface InsertTableOp {
  type: 'insert_table';
  after: string; // synkId of node to insert after
  table_id: string;
  headers: { id: string; content: string }[];
  rows: { id: string; content: string }[][];
  reasoning: string;
}

export interface ReplaceTableOp {
  type: 'replace_table';
  target: string; // table synkId (t:xxxx)
  headers: { id: string; content: string }[];
  rows: { id: string; content: string }[][];
  reasoning: string;
}

export type EditOperation =
  | ReplaceTextOp
  | ReplaceParagraphOp
  | InsertAfterOp
  | InsertBeforeOp
  | DeleteOp
  | ReplaceSectionOp
  | AddCommentOp
  | ReplaceCellOp
  | InsertRowOp
  | DeleteRowOp
  | InsertColumnOp
  | DeleteColumnOp
  | InsertTableOp
  | ReplaceTableOp;

export type EditOperationType = EditOperation['type'];

// --- Edit Plan ---

export interface EditPlan {
  operations: EditOperationWithStatus[];
  summary: string;
}

export type OperationStatus = 'pending' | 'applied' | 'failed' | 'skipped' | 'conflicted';

export type EditOperationWithStatus = EditOperation & {
  /** Runtime status set by the client during preview/apply */
  status?: OperationStatus;
  /** Error message if status is 'failed' */
  error?: string;
  /** Section ID this operation belongs to (from backend edit_plan) */
  target_section?: string;
  /** When true, the target ID is a backend-generated placeholder for an empty section */
  empty_section_placeholder?: boolean;
};
