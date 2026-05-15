/**
 * Per-provider factories routed through the consumer's backend LLM proxy.
 *
 * The browser never holds an API key — `apiKey: 'proxied'` is a placeholder
 * that satisfies the AI SDK's type constraints. Your proxy strips inbound
 * `Authorization` headers and injects the real provider key server-side.
 *
 * All URL + header behaviour comes from `TiptapOfficeConfig`. The library
 * itself bakes in no domains, no env-var lookups, and no header names.
 */

import { createAnthropic, type AnthropicProvider } from '@ai-sdk/anthropic';
import { createOpenAI, type OpenAIProvider } from '@ai-sdk/openai';
import {
  createGoogleGenerativeAI,
  type GoogleGenerativeAIProvider,
} from '@ai-sdk/google';
import type { TiptapOfficeConfig, ProviderName } from '../config/TiptapOfficeProvider';

export type AnyProvider =
  | AnthropicProvider
  | OpenAIProvider
  | GoogleGenerativeAIProvider;

type ProxiedFetch = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

function makeFetch(config: TiptapOfficeConfig): ProxiedFetch {
  const credentials = config.includeCredentials ?? 'include';
  return (input, init) => fetch(input, { ...(init ?? {}), credentials });
}

/**
 * Build a provider factory pointing at the proxy. The returned value is
 * callable as `provider(modelId)` and yields a LanguageModelV3-compatible
 * model.
 */
export function providerFor(
  config: TiptapOfficeConfig,
  name: ProviderName,
  chatId: string,
): AnyProvider {
  const proxyBase = `${config.apiBaseUrl}${config.llmProxyPath ?? '/llm/proxy'}`;
  const headers = config.getProxyHeaders
    ? config.getProxyHeaders({ provider: name, chatId })
    : {};
  const fetchImpl = makeFetch(config);

  switch (name) {
    case 'anthropic':
      return createAnthropic({
        baseURL: proxyBase,
        apiKey: 'proxied',
        headers,
        fetch: fetchImpl,
      });
    case 'openai':
      return createOpenAI({
        baseURL: proxyBase,
        apiKey: 'proxied',
        headers,
        fetch: fetchImpl,
      });
    case 'google':
      return createGoogleGenerativeAI({
        baseURL: proxyBase,
        apiKey: 'proxied',
        headers,
        fetch: fetchImpl,
      });
  }
}
