/**
 * Shared types for the agent module.
 */

import type { EditOperation, EditOperationType } from '../types/editOperations';

export type { ProviderName } from '../config/TiptapOfficeProvider';

/**
 * Lightweight content shape for a playbook surfaced to the system prompt.
 * The editor's playbook system fetches raw text out-of-band; we only need
 * a title + body for the prompt.
 */
export interface AgentPlaybook {
  id: string;
  title: string;
  content: string;
}

export interface AgentComplianceAct {
  id: string;
  title: string;
  description?: string;
}

/**
 * A single agent-recorded change. Exactly one of `suggestionIds` (content op
 * tracked via suggestion-mode marks) or `inverseOp` (structural op that bypassed
 * suggestion mode) is populated.
 */
export interface AgentChange {
  id: string;
  tool: EditOperationType;
  args: unknown;
  suggestionIds?: number[];
  inverseOp?: EditOperation;
  appliedAt: number;
  revertedAt?: number;
}

export type { EditOperation, EditOperationType } from '../types/editOperations';
