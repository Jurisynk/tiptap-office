/**
 * Agent driver — see spec §7.1.
 *
 * Wires provider + tools + system prompt and streams `result.fullStream` to the
 * caller. Returns the final `response.messages` array so the caller can
 * persist the transcript.
 */

import {
  streamText,
  stepCountIs,
  type ModelMessage,
  type TextStreamPart,
  type ToolSet,
} from 'ai';
import type { Editor } from '@tiptap/react';

import { providerFor } from './providers';
import { buildSystemPrompt } from './systemPrompt';
import { buildEditorTools } from './tools';
import type { AgentJournal } from './journal';
import type {
  AgentPlaybook,
  AgentComplianceAct,
} from './types';
import type { Comment, Suggestion } from '../types';
import type { TiptapOfficeConfig, ProviderName } from '../config/TiptapOfficeProvider';

export type AgentStreamPart = TextStreamPart<ToolSet>;

export interface RunAgentArgs {
  config: TiptapOfficeConfig;
  editor: Editor;
  provider: ProviderName;
  model: string;
  chatId: string;
  messages: ModelMessage[];
  playbook?: AgentPlaybook;
  complianceActs?: AgentComplianceAct[];
  journal: AgentJournal;
  getComments: () => Comment[];
  getSuggestions: () => Suggestion[];
  loadPlaybook?: (playbookId: string) => Promise<AgentPlaybook | null>;
  loadComplianceAct?: (actId: string) => Promise<AgentComplianceAct | null>;
  onNewComments?: (comments: Comment[]) => void;
  onResolvedComments?: (ids: string[]) => void;
  signal: AbortSignal;
  onStreamPart: (part: AgentStreamPart) => void;
}

/**
 * Aggregated token usage for a single agent turn. Mirrors the SDK's `LanguageModelUsage`
 * shape (`inputTokens` + `outputTokens` + optional cached/reasoning) so the caller can
 * pass it straight to `/llm/cost`. Returned even when the turn ends in error — partial
 * usage still has billable cost.
 */
export interface AgentTurnUsage {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  reasoningTokens: number;
}

export interface RunAgentResult {
  /** Assistant + tool messages produced by this turn — caller appends to chat history. */
  responseMessages: ModelMessage[];
  /** Aggregated token usage for the turn (across all agent-loop steps). */
  usage: AgentTurnUsage;
}

export async function runAgent(args: RunAgentArgs): Promise<RunAgentResult> {
  const tools = buildEditorTools({
    editor: args.editor,
    journal: args.journal,
    getComments: args.getComments,
    getSuggestions: args.getSuggestions,
    loadPlaybook: args.loadPlaybook,
    loadComplianceAct: args.loadComplianceAct,
    onNewComments: args.onNewComments,
    onResolvedComments: args.onResolvedComments,
  });

  const providerFactory = providerFor(args.config, args.provider, args.chatId);
  // Each provider factory is callable as `(modelId) => LanguageModelV3`.
  const model = providerFactory(args.model);

  const result = streamText({
    model,
    system: buildSystemPrompt({
      playbook: args.playbook,
      complianceActs: args.complianceActs,
    }),
    tools,
    messages: args.messages,
    stopWhen: stepCountIs(20),
    toolChoice: 'auto',
    abortSignal: args.signal,
  });

  for await (const part of result.fullStream) {
    args.onStreamPart(part);
  }

  const response = await result.response;
  const usage = await result.usage;
  return {
    responseMessages: response.messages,
    usage: {
      inputTokens: usage.inputTokens ?? 0,
      outputTokens: usage.outputTokens ?? 0,
      cachedInputTokens: usage.cachedInputTokens ?? 0,
      reasoningTokens: usage.reasoningTokens ?? 0,
    },
  };
}
