'use client';

import { createContext, useContext, type ReactNode } from 'react';

export type ProviderName = 'anthropic' | 'openai' | 'google';

export interface TiptapOfficeConfig {
  /** Base URL of your backend (no trailing slash). All editor API calls and
   *  the LLM proxy are rooted here. */
  apiBaseUrl: string;

  /** Path under `apiBaseUrl` that proxies LLM provider requests. The library
   *  POSTs to `${apiBaseUrl}${llmProxyPath}` using the Vercel AI SDK's
   *  `baseURL` convention. Defaults to `/llm/proxy`. */
  llmProxyPath?: string;

  /** Credentials mode for backend fetches. Defaults to `'include'`
   *  (cookie-based auth). Set to `'omit'` for token-only auth. */
  includeCredentials?: RequestCredentials;

  /** Returns the headers (e.g. auth) to attach to every backend fetch.
   *  May return synchronously or as a promise. */
  getAuthHeaders?: () => Record<string, string> | Promise<Record<string, string>>;

  /** Returns extra headers for LLM proxy requests, scoped by provider and
   *  chat id. Use this if your proxy needs routing hints
   *  (e.g. provider selection, per-chat tracing). */
  getProxyHeaders?: (params: { provider: ProviderName; chatId: string }) => Record<string, string>;

  /** Default model id (e.g. `'gpt-4o'`, `'claude-3-7-sonnet-latest'`). The
   *  consumer must supply this — no vendor model is hardcoded in the library. */
  defaultModel: string;

  /** Default provider matching `defaultModel`. */
  defaultProvider: ProviderName;
}

const TiptapOfficeContext = createContext<TiptapOfficeConfig | null>(null);

export function TiptapOfficeProvider({
  config,
  children,
}: {
  config: TiptapOfficeConfig;
  children: ReactNode;
}) {
  return (
    <TiptapOfficeContext.Provider value={config}>{children}</TiptapOfficeContext.Provider>
  );
}

export function useTiptapOfficeConfig(): TiptapOfficeConfig {
  const ctx = useContext(TiptapOfficeContext);
  if (!ctx) {
    throw new Error(
      'tiptap-office: components must be wrapped in <TiptapOfficeProvider config={...}>. ' +
        'See README for the required config shape.',
    );
  }
  return ctx;
}

/** Resolved fetch options the library uses for every backend call. */
export async function buildFetchInit(
  config: TiptapOfficeConfig,
  extra?: RequestInit,
): Promise<RequestInit> {
  const authHeaders = config.getAuthHeaders ? await config.getAuthHeaders() : {};
  return {
    ...extra,
    credentials: config.includeCredentials ?? 'include',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders,
      ...(extra?.headers ?? {}),
    },
  };
}
