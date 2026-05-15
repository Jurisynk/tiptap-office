/**
 * AgentJournal — per-session record of every edit tool dispatch.
 * See spec §8.3.
 *
 * Two revert mechanisms:
 *  - `suggestionIds` set: reject each id via the suggestion-mode extension.
 *  - `inverseOp` set: dispatch the inverse op via the existing applicator.
 */

import type { Editor } from '@tiptap/react';
import { applySingleOp } from '../utils/editApplicator';
import type { EditOperationWithStatus } from '../types/editOperations';
import type { AgentChange, EditOperation, EditOperationType } from './types';

export interface RecordChangeArgs {
  tool: EditOperationType;
  args: unknown;
  suggestionIds?: number[];
  inverseOp?: EditOperation;
}

export interface RevertResult {
  ok: boolean;
  error?: string;
}

export class AgentJournal {
  private changes: AgentChange[] = [];

  record(args: RecordChangeArgs): AgentChange {
    const change: AgentChange = {
      id: crypto.randomUUID(),
      tool: args.tool,
      args: args.args,
      suggestionIds: args.suggestionIds,
      inverseOp: args.inverseOp,
      appliedAt: Date.now(),
    };
    this.changes.push(change);
    return change;
  }

  list(activeOnly = true): AgentChange[] {
    if (!activeOnly) return [...this.changes];
    return this.changes.filter((c) => c.revertedAt == null);
  }

  revert(changeId: string, editor: Editor): RevertResult {
    const change = this.changes.find((c) => c.id === changeId);
    if (!change) return { ok: false, error: 'Change not found' };
    if (change.revertedAt != null) return { ok: false, error: 'Already reverted' };

    if (change.suggestionIds && change.suggestionIds.length > 0) {
      // Reject in reverse order so later marks don't shift earlier indices
      for (let i = change.suggestionIds.length - 1; i >= 0; i--) {
        editor.commands.rejectSuggestionById(change.suggestionIds[i]);
      }
      change.revertedAt = Date.now();
      return { ok: true };
    }

    if (change.inverseOp) {
      const result = applySingleOp(editor, change.inverseOp as EditOperationWithStatus);
      if (result.status !== 'applied') {
        return { ok: false, error: result.error ?? 'Inverse op failed' };
      }
      change.revertedAt = Date.now();
      return { ok: true };
    }

    return { ok: false, error: 'no revert capability recorded for this change' };
  }

  clear(): void {
    this.changes = [];
  }
}
