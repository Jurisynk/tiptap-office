/**
 * Editor agent tool surface — see spec §6.
 *
 * Every edit tool is a thin wrapper over `applySingleOp` (or a bypass-dispatch
 * variant for structural ops). Failures are returned to the model, never thrown.
 */

import { tool } from 'ai';
import { z } from 'zod';
import type { Editor } from '@tiptap/react';
import type { Transaction } from '@tiptap/pm/state';

import {
  applySingleOp,
  addReasoningComments,
  applyAddCommentMarks,
  operationKey,
} from '../utils/editApplicator';
import { detectSections } from '../utils/sectionDetector';
import { collectDocumentStyles } from '../utils/contentSerializer';
import { serializeSection } from './htmlSerializer';
import {
  buildAnnotationsPayload,
  collectSynkIdsInRange,
} from '../utils/annotationSerializer';
import {
  generateUniqueNodeId,
  collectAllSynkIds,
} from '../utils/nodeIdUtils';
import { suggestChangesKey } from '../extensions/suggestionMode';

import type {
  EditOperation,
  EditOperationWithStatus,
} from '../types/editOperations';
import type { Comment, Suggestion } from '../types';
import type { AgentJournal } from './journal';
import type { AgentPlaybook, AgentComplianceAct } from './types';
import { collectSuggestionIds, diffSuggestionIds } from './changeTracking';
import { computeInverse } from './inverseOps';

export interface BuildEditorToolsArgs {
  editor: Editor;
  journal: AgentJournal;
  getComments: () => Comment[];
  getSuggestions: () => Suggestion[];
  /** Loaders for playbook and compliance act content (optional). */
  loadPlaybook?: (playbookId: string) => Promise<AgentPlaybook | null>;
  loadComplianceAct?: (actId: string) => Promise<AgentComplianceAct | null>;
  /** Side-effect sinks for comments produced by content ops. */
  onNewComments?: (comments: Comment[]) => void;
  onResolvedComments?: (ids: string[]) => void;
}

/** Outcome shape returned to the model from every edit tool. */
type EditResult =
  | { ok: true; change_id: string; operation_key: string }
  | { ok: false; error: string };

const STRUCTURAL_OP_TYPES = new Set<EditOperation['type']>([
  'insert_row',
  'delete_row',
  'insert_column',
  'delete_column',
  'insert_table',
  'replace_table',
]);

/** Hints baked into tool field descriptions so the model emits the right syntax. */
const INLINE_FORMAT_HINT =
  'HTML inline fragment. Use standard tags: <strong>, <em>, <u>, <s>, <code>, <a href>, <mark>, <span style="color:…">, <span style="font-family:…">.';

const BLOCK_FORMAT_HINT =
  'HTML block element with data-synk-id on the outer tag, e.g. <p data-synk-id="p:xxxx">…</p> or <h2 data-synk-id="p:xxxx">…</h2> or <li data-synk-id="p:xxxx">…</li>. Use standard inline tags inside.';

const READ_SECTION_DESCRIPTION =
  'Read a section as ID-annotated HTML, together with any open comments and pending suggestions anchored to nodes inside it. Each block element carries `data-synk-id="p:xxxx"` (or `t:`, `c:`) — these are the synkIds you target in edit operations.';

export function buildEditorTools(args: BuildEditorToolsArgs) {
  const { editor, journal, getComments, getSuggestions } = args;

  /**
   * Run a structural (suggestion-mode-bypassing) op. Temporarily wraps
   * `view.dispatch` so the transaction emitted by `applySingleOp` carries
   * the `{ skip: true }` meta the suggest-changes plugin watches for.
   */
  function applyStructuralOp(op: EditOperation): EditOperationWithStatus {
    const view = editor.view;
    const wrappedDispatch = view.dispatch.bind(view);
    const interceptor = (tr: Transaction) => {
      tr.setMeta(suggestChangesKey, { skip: true });
      wrappedDispatch(tr);
    };
    view.dispatch = interceptor as typeof view.dispatch;
    try {
      return applySingleOp(editor, op as EditOperationWithStatus);
    } finally {
      view.dispatch = wrappedDispatch;
    }
  }

  /** Shared executor used by every edit tool. */
  function runEditOp(op: EditOperation): EditResult {
    const isStructural = STRUCTURAL_OP_TYPES.has(op.type);
    const docBefore = editor.state.doc;
    const idsBefore = isStructural ? null : collectSuggestionIds(docBefore);

    let inverseOp: EditOperation | null = null;
    if (isStructural) {
      inverseOp = computeInverse(op, docBefore);
    }

    let result: EditOperationWithStatus;
    try {
      result = isStructural ? applyStructuralOp(op) : applySingleOp(editor, op as EditOperationWithStatus);
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }

    if (result.status !== 'applied') {
      return { ok: false, error: result.error ?? 'Failed' };
    }

    let recorded;
    if (isStructural) {
      recorded = journal.record({
        tool: op.type,
        args: op,
        inverseOp: inverseOp ?? undefined,
      });
    } else {
      const idsAfter = collectSuggestionIds(editor.state.doc);
      const newIds = diffSuggestionIds(idsBefore ?? new Set(), idsAfter);
      recorded = journal.record({
        tool: op.type,
        args: op,
        suggestionIds: newIds,
      });
    }

    // Post-apply hooks for content ops
    if (op.type === 'add_comment') {
      const { newComments, resolvedCommentIds } = applyAddCommentMarks(editor, [result]);
      if (newComments.length > 0) args.onNewComments?.(newComments);
      if (resolvedCommentIds.length > 0) args.onResolvedComments?.(resolvedCommentIds);
    } else if (!isStructural && op.type !== 'delete') {
      // addReasoningComments self-filters via getCommentTargetId, but skipping
      // delete here avoids the extra no-op transaction.
      const reasoningComments = addReasoningComments(editor, [result]);
      if (reasoningComments.length > 0) args.onNewComments?.(reasoningComments);
    }

    return {
      ok: true,
      change_id: recorded.id,
      operation_key: operationKey(result),
    };
  }

  // ── Readers ────────────────────────────────────────────────────────────────

  const list_sections = tool({
    description:
      'List every section in the document with id, title, heading level, and parent section id. Call this first unless the user clearly targeted one section.',
    inputSchema: z.object({}),
    execute: async () =>
      detectSections(editor.state.doc).map((s) => ({
        id: s.id,
        title: s.title,
        level: s.level,
        parent_id: s.parentId,
      })),
  });

  const read_section = tool({
    description: READ_SECTION_DESCRIPTION,
    inputSchema: z.object({
      section_id: z.string().describe('Section id from list_sections (e.g. synk-section-3)'),
    }),
    execute: async ({ section_id }) => {
      const section = detectSections(editor.state.doc).find((s) => s.id === section_id);
      if (!section) return { ok: false as const, error: 'Section not found' };

      const content = serializeSection(editor.state.doc, section);
      const full = buildAnnotationsPayload(editor.state.doc, getComments(), getSuggestions());
      const idsInRange = collectSynkIdsInRange(editor.state.doc, section.startPos, section.endPos);
      const comments = full.comments.filter((c) => idsInRange.has(c.targetSynkId));
      const suggestions = full.suggestions.filter((s) => idsInRange.has(s.targetSynkId));
      return { ok: true as const, content, comments, suggestions };
    },
  });

  const read_document_styles = tool({
    description:
      'Return the document\'s dominant font family and text alignment so generated content can match.',
    inputSchema: z.object({}),
    execute: async () => collectDocumentStyles(editor.state.doc),
  });

  const mint_node_id = tool({
    description:
      'Generate a unique synkId for a new node before calling insert_after / insert_before / insert_table / insert_row / insert_column. Returns a string like "p:7a3f", "t:8x2a", or "c:3f7b".',
    inputSchema: z.object({
      node_type: z.enum(['paragraph', 'heading', 'listItem', 'table', 'tableCell']),
    }),
    execute: async ({ node_type }) => ({
      id: generateUniqueNodeId(node_type, collectAllSynkIds(editor.state.doc)),
    }),
  });

  // ── Edit tools (content ops) ───────────────────────────────────────────────

  const replace_text = tool({
    description:
      'Replace a substring inside the paragraph or table cell identified by synkId.',
    inputSchema: z.object({
      target: z.string().describe('synkId, e.g. p:7a3f or c:3f7b'),
      find: z.string(),
      replace: z.string().describe(`Replacement text. ${INLINE_FORMAT_HINT}`),
      reasoning: z.string().describe('One short sentence justifying the edit. Surfaces as an inline comment.'),
    }),
    execute: async (input) => runEditOp({ type: 'replace_text', ...input }),
  });

  const replace_paragraph = tool({
    description: `Replace the entire contents of a paragraph or heading by synkId. To change the block type, emit a different block element. ${BLOCK_FORMAT_HINT}`,
    inputSchema: z.object({
      target: z.string(),
      content: z.string(),
      reasoning: z.string(),
    }),
    execute: async (input) => runEditOp({ type: 'replace_paragraph', ...input }),
  });

  const insert_after = tool({
    description: `Insert a new block after the node identified by \`target\`. Call mint_node_id first to obtain \`new_id\`. ${BLOCK_FORMAT_HINT}`,
    inputSchema: z.object({
      target: z.string(),
      new_id: z.string(),
      content: z.string(),
      reasoning: z.string(),
    }),
    execute: async (input) => runEditOp({ type: 'insert_after', ...input }),
  });

  const insert_before = tool({
    description: `Insert a new block before the node identified by \`target\`. Call mint_node_id first to obtain \`new_id\`. ${BLOCK_FORMAT_HINT}`,
    inputSchema: z.object({
      target: z.string(),
      new_id: z.string(),
      content: z.string(),
      reasoning: z.string(),
    }),
    execute: async (input) => runEditOp({ type: 'insert_before', ...input }),
  });

  const delete_node = tool({
    description:
      'Delete the paragraph or table identified by synkId.',
    inputSchema: z.object({
      target: z.string(),
      reasoning: z.string(),
    }),
    execute: async (input) => runEditOp({ type: 'delete', ...input }),
  });

  const replace_cell = tool({
    description:
      'Replace the contents of a table cell. Use `content` for a single-paragraph cell or `paragraphs` for a multi-paragraph cell.',
    inputSchema: z.object({
      target: z.string().describe('Cell synkId (c:xxxx)'),
      content: z.string().optional(),
      paragraphs: z
        .array(z.object({ id: z.string(), content: z.string() }))
        .optional(),
      reasoning: z.string(),
    }),
    execute: async (input) => runEditOp({ type: 'replace_cell', ...input }),
  });

  const add_comment = tool({
    description:
      'Attach a review comment to a node without modifying its content.',
    inputSchema: z.object({
      target: z.string(),
      comment_text: z.string(),
      comment_author: z.string(),
      comment_severity: z.enum(['critical', 'major', 'minor', 'info']),
      comment_act: z.string().describe('Compliance act id or comma-separated list (e.g. "gdpr", "ccpa") — resolved by the consumer'),
      comment_article: z.string().describe('e.g. "Article 6(1)"'),
      reasoning: z.string(),
    }),
    execute: async (input) => runEditOp({ type: 'add_comment', ...input }),
  });

  // ── Edit tools (structural ops, bypass suggestion mode) ────────────────────

  const insert_row = tool({
    description: 'Insert a row into a table after the given row index (0-based).',
    inputSchema: z.object({
      table: z.string(),
      after_row: z.number().int().min(-1),
      cells: z.array(z.object({ id: z.string(), content: z.string() })),
      reasoning: z.string(),
    }),
    execute: async (input) => runEditOp({ type: 'insert_row', ...input }),
  });

  const delete_row = tool({
    description: 'Delete a row from a table at the given row index (0-based).',
    inputSchema: z.object({
      table: z.string(),
      row: z.number().int().min(0),
      reasoning: z.string(),
    }),
    execute: async (input) => runEditOp({ type: 'delete_row', ...input }),
  });

  const insert_column = tool({
    description:
      'Insert a column into a table after the given column index (0-based). Provide a header cell plus one cell per data row.',
    inputSchema: z.object({
      table: z.string(),
      after_column: z.number().int().min(-1),
      header: z.object({ id: z.string(), content: z.string() }),
      cells: z.array(z.object({ id: z.string(), content: z.string() })),
      reasoning: z.string(),
    }),
    execute: async (input) => runEditOp({ type: 'insert_column', ...input }),
  });

  const delete_column = tool({
    description: 'Delete a column from a table at the given column index (0-based).',
    inputSchema: z.object({
      table: z.string(),
      column: z.number().int().min(0),
      reasoning: z.string(),
    }),
    execute: async (input) => runEditOp({ type: 'delete_column', ...input }),
  });

  const insert_table = tool({
    description:
      'Insert a new table after the node identified by `after`. Call mint_node_id first for `table_id` and for each header/cell id.',
    inputSchema: z.object({
      after: z.string(),
      table_id: z.string(),
      headers: z.array(z.object({ id: z.string(), content: z.string() })),
      rows: z.array(z.array(z.object({ id: z.string(), content: z.string() }))),
      reasoning: z.string(),
    }),
    execute: async (input) => runEditOp({ type: 'insert_table', ...input }),
  });

  const replace_table = tool({
    description: 'Replace an existing table\'s headers and rows wholesale.',
    inputSchema: z.object({
      target: z.string(),
      headers: z.array(z.object({ id: z.string(), content: z.string() })),
      rows: z.array(z.array(z.object({ id: z.string(), content: z.string() }))),
      reasoning: z.string(),
    }),
    execute: async (input) => runEditOp({ type: 'replace_table', ...input }),
  });

  // ── Meta tools ─────────────────────────────────────────────────────────────

  const list_my_changes = tool({
    description:
      'List edits you have made in this conversation that have not yet been reverted. Returns agent change ids you can pass to revert_change.',
    inputSchema: z.object({}),
    execute: async () =>
      journal.list(true).map((c) => ({
        id: c.id,
        tool: c.tool,
        args: c.args,
        applied_at: c.appliedAt,
      })),
  });

  const revert_change = tool({
    description:
      'Revert a specific edit you made earlier. Pass the id from list_my_changes. Deterministic: rejects the underlying tracked suggestions or applies the stored inverse op.',
    inputSchema: z.object({
      change_id: z.string(),
      reasoning: z.string(),
    }),
    execute: async ({ change_id }) => {
      const result = journal.revert(change_id, editor);
      return result.ok ? { ok: true as const } : { ok: false as const, error: result.error ?? 'Failed' };
    },
  });

  const ask_user = tool({
    description:
      'Pause and ask the user one or more clarification questions before continuing. Use only when truly blocked on a substantive choice.',
    inputSchema: z.object({
      questions: z.array(z.string()).min(1).max(5),
    }),
    // No execute: the UI catches this tool call and resumes the agent loop
    // after the user submits answers.
  });

  const lookup_playbook = tool({
    description: 'Fetch a playbook (set of drafting/review rules) by id.',
    inputSchema: z.object({ playbook_id: z.string() }),
    execute: async ({ playbook_id }) => {
      if (!args.loadPlaybook) return { ok: false as const, error: 'Playbook lookup not configured' };
      try {
        const pb = await args.loadPlaybook(playbook_id);
        if (!pb) return { ok: false as const, error: 'Playbook not found' };
        return { ok: true as const, playbook: pb };
      } catch (err) {
        return { ok: false as const, error: err instanceof Error ? err.message : String(err) };
      }
    },
  });

  const lookup_compliance_act = tool({
    description: 'Fetch the articles of a compliance act by id. Resolved by the consumer-supplied loadComplianceAct callback.',
    inputSchema: z.object({ act_id: z.string() }),
    execute: async ({ act_id }) => {
      if (!args.loadComplianceAct) return { ok: false as const, error: 'Compliance act lookup not configured' };
      try {
        const act = await args.loadComplianceAct(act_id);
        if (!act) return { ok: false as const, error: 'Act not found' };
        return { ok: true as const, act };
      } catch (err) {
        return { ok: false as const, error: err instanceof Error ? err.message : String(err) };
      }
    },
  });

  return {
    list_sections,
    read_section,
    read_document_styles,
    mint_node_id,
    replace_text,
    replace_paragraph,
    insert_after,
    insert_before,
    delete_node,
    replace_cell,
    add_comment,
    insert_row,
    delete_row,
    insert_column,
    delete_column,
    insert_table,
    replace_table,
    list_my_changes,
    revert_change,
    ask_user,
    lookup_playbook,
    lookup_compliance_act,
  };
}

export type EditorTools = ReturnType<typeof buildEditorTools>;
