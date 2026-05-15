/**
 * Backend API client for editor chat sessions, history, and per-turn cost.
 *
 * Every export takes a `TiptapOfficeConfig` as its first argument. The library
 * itself owns no URL constants, no auth headers, and no env-var lookups —
 * everything comes from the config you pass to <TiptapOfficeProvider>.
 *
 * Your backend must expose:
 *   POST {apiBaseUrl}/editor/chat                  → { chatId, created }
 *   GET  {apiBaseUrl}/editor/history?page&pageSize → { sessions, total, page, pageSize }
 *   GET  {apiBaseUrl}/editor/history/{chatId}      → { chatId, documentId, chatTitle, messages }
 *   POST {apiBaseUrl}/editor/history/{chatId}/append → ack body ignored
 *   POST {apiBaseUrl}/llm/cost                     → cost breakdown (or omit; `null` is tolerated)
 *
 * The LLM provider proxy lives under `{apiBaseUrl}{llmProxyPath}` and is
 * handled by `agent/providers.ts`.
 */

import { buildFetchInit, type TiptapOfficeConfig } from '../config/TiptapOfficeProvider';

// --- Chat sessions ---

export interface CreateChatResponse {
  chatId: string;
  created: boolean;
}

export async function createChatSession(
  config: TiptapOfficeConfig,
  documentId: string,
): Promise<CreateChatResponse> {
  const init = await buildFetchInit(config, {
    method: 'POST',
    body: JSON.stringify({ document_id: documentId }),
  });
  const res = await fetch(`${config.apiBaseUrl}/editor/chat`, init);

  if (!res.ok) {
    throw new Error(`Failed to create chat session: ${res.status}`);
  }

  const json = await res.json();
  return json.response ?? json;
}

// --- Chat history ---

export interface ChatSession {
  chatId: string;
  documentId: string;
  chatTitle: string;
  messageCount: number;
  lastEdited: string;
}

export interface SessionListResponse {
  sessions: ChatSession[];
  total: number;
  page: number;
  pageSize: number;
}

export async function getSessionList(
  config: TiptapOfficeConfig,
  page = 0,
  pageSize = 20,
): Promise<SessionListResponse> {
  const init = await buildFetchInit(config, { method: 'GET' });
  const res = await fetch(
    `${config.apiBaseUrl}/editor/history?page=${page}&pageSize=${pageSize}`,
    init,
  );

  if (!res.ok) {
    throw new Error(`Failed to get session list: ${res.status}`);
  }

  const json = await res.json();
  return json.response ?? json;
}

export interface ChatHistoryMessage {
  messageId: string;
  text: string;
  sentBy: 'USER' | 'SERVER';
  timestamp: string;
}

export interface ChatMessagesResponse {
  chatId: string;
  documentId: string;
  chatTitle: string;
  messages: ChatHistoryMessage[];
}

export async function getChatMessages(
  config: TiptapOfficeConfig,
  chatId: string,
): Promise<ChatMessagesResponse> {
  const init = await buildFetchInit(config, { method: 'GET' });
  const res = await fetch(`${config.apiBaseUrl}/editor/history/${chatId}`, init);

  if (!res.ok) {
    throw new Error(`Failed to get chat messages: ${res.status}`);
  }

  const json = await res.json();
  return json.response ?? json;
}

// --- LLM cost computation (optional; returns null on any failure) ---

export interface TurnCostRequest {
  model: string;
  provider: 'anthropic' | 'openai' | 'google';
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens?: number;
  reasoningTokens?: number;
}

export interface TurnCostResponse {
  model: string;
  provider: string;
  input_cost_usd: number;
  output_cost_usd: number;
  cached_input_cost_usd: number;
  reasoning_cost_usd: number;
  total_cost_usd: number;
  currency: 'USD';
  pricing_source: string;
}

export async function fetchTurnCost(
  config: TiptapOfficeConfig,
  req: TurnCostRequest,
): Promise<TurnCostResponse | null> {
  try {
    const init = await buildFetchInit(config, {
      method: 'POST',
      body: JSON.stringify({
        model: req.model,
        provider: req.provider,
        input_tokens: req.inputTokens,
        output_tokens: req.outputTokens,
        cached_input_tokens: req.cachedInputTokens ?? 0,
        reasoning_tokens: req.reasoningTokens ?? 0,
      }),
    });
    const res = await fetch(`${config.apiBaseUrl}/llm/cost`, init);
    if (!res.ok) return null;
    const json = await res.json();
    return (json.response ?? json) as TurnCostResponse;
  } catch {
    return null;
  }
}
