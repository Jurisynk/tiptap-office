'use client';

import React, { useState, useRef, useEffect } from 'react';
import type { Editor } from '@tiptap/react';
import {
  Send,
  X,
  Loader2,
  Sparkles,
  AlertCircle,
  RefreshCw,
  Plus,
  History,
  HelpCircle,
  Check,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useI18n } from '../i18n';
import type {
  UseEditorAgentReturn,
  AgentToolProgress,
  AgentChatMessage,
} from '../hooks/useEditorAgent';
import type { ProviderName, AgentChange } from '../agent/types';

const mdRemarkPlugins = [remarkGfm];

const mdComponents = {
  a: ({ href, children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => {
    const isExternal = href && !href.startsWith('#');
    return (
      <a
        href={href}
        {...(isExternal ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
        {...props}
      >
        {children}
      </a>
    );
  },
};

/**
 * Models the user can switch between. Production currently runs only Gemini
 * variants; the underlying `ProviderName` set still supports Anthropic + OpenAI
 * if we re-expose them later. Add a new entry here to expose another model.
 */
interface ModelOption {
  /** Stable id used in the dropdown's `<option value>`. */
  id: string;
  /** User-facing label in the picker. */
  label: string;
  provider: ProviderName;
  /** Model id passed verbatim to the LLM proxy + cost endpoint. */
  model: string;
}

const MODEL_OPTIONS: ModelOption[] = [
  { id: 'claude-sonnet',   label: 'Claude Sonnet',   provider: 'anthropic', model: 'claude-3-7-sonnet-latest' },
  { id: 'gpt-4o',          label: 'GPT-4o',          provider: 'openai',    model: 'gpt-4o' },
  { id: 'gemini-2.5-pro',  label: 'Gemini 2.5 Pro',  provider: 'google',    model: 'gemini-2.5-pro' },
];

/** Pick decimal precision by magnitude so sub-cent costs stay legible. */
function formatCostUsd(usd: number): string {
  if (usd >= 1) return usd.toFixed(2);
  if (usd >= 0.01) return usd.toFixed(3);
  return usd.toFixed(4);
}

interface AIChatPanelAgentProps {
  agent: UseEditorAgentReturn;
  editor: Editor | null;
}

const ToolProgressLine: React.FC<{ entry: AgentToolProgress }> = ({ entry }) => {
  const { t } = useI18n();
  if (!entry.label) return null; // hidden tools (e.g. mint_node_id)

  if (entry.status === 'running') {
    return (
      <div className="flex items-center gap-1.5 text-xs text-stone-500 dark:text-stone-400 py-0.5">
        <Loader2 size={11} className="animate-spin" />
        <span>{entry.label}</span>
      </div>
    );
  }
  if (entry.status === 'done') {
    return (
      <div className="flex items-center gap-1.5 text-xs text-stone-400 dark:text-stone-500 py-0.5">
        <Check size={11} />
        <span>{entry.label}</span>
      </div>
    );
  }
  return (
    <div
      className="flex items-center gap-1.5 text-xs text-red-500 py-0.5"
      title={entry.error ?? t('editor.ai.toolStatus.failed') /* i18n: en-only for v1 */}
    >
      <AlertCircle size={11} />
      <span>{entry.label}</span>
    </div>
  );
};

const RecentChangesStrip: React.FC<{ changes: AgentChange[] }> = ({ changes }) => {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const active = changes.filter((c) => !c.revertedAt);
  if (active.length === 0) return null;

  return (
    <div className="border-b border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-900/50">
      <button
        onClick={() => setExpanded((v) => !v)}
        className="w-full flex items-center gap-1.5 px-4 py-1.5 text-xs text-stone-600 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800"
      >
        {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        <span className="font-medium">
          {t('editor.ai.recentChanges') /* i18n: en-only for v1 */} ({active.length})
        </span>
      </button>
      {expanded && (
        <ul className="px-4 pb-2 space-y-0.5 max-h-32 overflow-y-auto">
          {active.map((c) => (
            <li
              key={c.id}
              className="flex items-center justify-between text-[11px] text-stone-500 dark:text-stone-500"
            >
              <span className="font-mono truncate">{c.tool}</span>
              <span className="ml-2 flex-shrink-0">
                {new Date(c.appliedAt).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

const ModelPicker: React.FC<{
  model: string;
  setProvider: (p: ProviderName, model: string) => void;
  disabled: boolean;
}> = ({ model, setProvider, disabled }) => {
  const { t } = useI18n();
  const current = MODEL_OPTIONS.find((m) => m.model === model) ?? MODEL_OPTIONS[0];
  return (
    <select
      value={current.id}
      disabled={disabled}
      onChange={(e) => {
        const next = MODEL_OPTIONS.find((m) => m.id === e.target.value);
        if (next) setProvider(next.provider, next.model);
      }}
      className="text-xs bg-transparent border border-stone-200 dark:border-stone-700 rounded px-1.5 py-0.5 text-stone-600 dark:text-stone-300 focus:outline-none focus:ring-1 focus:ring-[#111111] dark:focus:ring-white disabled:opacity-50"
      title={t('editor.ai.model.label') /* i18n: en-only for v1 */}
    >
      {MODEL_OPTIONS.map((m) => (
        <option key={m.id} value={m.id}>{m.label}</option>
      ))}
    </select>
  );
};

const AIChatPanelAgent: React.FC<AIChatPanelAgentProps> = ({ agent }) => {
  const { t } = useI18n();
  const [input, setInput] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const [clarificationAnswers, setClarificationAnswers] = useState<Record<number, string>>({});
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const historyRef = useRef<HTMLDivElement>(null);

  const {
    state,
    messages,
    statusMessage,
    errorMessage,
    streamingMessageId,
    activeChanges,
    model,
    setProvider,
    cumulativeCostUsd,
    closePanel,
    submitPrompt,
    submitClarificationAnswer,
    cancel,
    startNewChat,
    historySessions,
    isHistoryLoading,
    fetchHistory,
    loadSession,
  } = agent;

  const isProcessing = state === 'RUNNING' || state === 'INITIALIZING';

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, state]);

  useEffect(() => {
    if (state === 'IDLE') {
      inputRef.current?.focus();
    }
  }, [state]);

  useEffect(() => {
    if (!showHistory) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (historyRef.current && !historyRef.current.contains(e.target as Node)) {
        setShowHistory(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showHistory]);

  const toggleHistory = () => {
    const next = !showHistory;
    setShowHistory(next);
    if (next) fetchHistory();
  };

  const handleSelectSession = (chatId: string) => {
    setShowHistory(false);
    loadSession(chatId);
  };

  const handleSubmit = () => {
    const trimmed = input.trim();
    if (!trimmed || isProcessing || state === 'AWAITING_USER') return;
    setInput('');
    submitPrompt(trimmed);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const inputDisabled = isProcessing || state === 'AWAITING_USER';

  return (
    <div className="flex flex-col h-full bg-white dark:bg-stone-900 border-l border-stone-200 dark:border-stone-700">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-stone-200 dark:border-stone-700">
        <div className="flex items-center gap-2">
          <Sparkles size={16} className="text-[#111111] dark:text-white" />
          <span className="text-sm font-semibold text-stone-800 dark:text-stone-200">
            {t('editor.ai.title')}
          </span>
          {cumulativeCostUsd > 0 && (
            <span
              className="text-[11px] text-stone-400 dark:text-stone-500 tabular-nums"
              title="Cumulative LLM cost for this chat session"
            >
              ${formatCostUsd(cumulativeCostUsd)}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <ModelPicker
            model={model}
            setProvider={setProvider}
            disabled={isProcessing}
          />
          <div className="relative" ref={historyRef}>
            <button
              onClick={toggleHistory}
              disabled={isProcessing}
              className="p-1 rounded hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              title={t('editor.ai.history')}
            >
              <History size={16} className="text-stone-500" />
            </button>
            {showHistory && (
              <div className="absolute right-0 top-full mt-1 w-64 max-h-72 overflow-y-auto bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-lg shadow-lg z-50">
                <div className="px-3 py-2 border-b border-stone-200 dark:border-stone-700">
                  <span className="text-xs font-semibold text-stone-500 dark:text-stone-400 uppercase tracking-wider">
                    {t('editor.ai.history')}
                  </span>
                </div>
                {isHistoryLoading ? (
                  <div className="flex items-center justify-center py-6">
                    <Loader2 size={16} className="animate-spin text-stone-400" />
                  </div>
                ) : historySessions.length === 0 ? (
                  <p className="text-xs text-stone-400 dark:text-stone-500 text-center py-6">
                    {t('editor.ai.noHistory')}
                  </p>
                ) : (
                  <div className="py-1">
                    {historySessions.map((session) => (
                      <button
                        key={session.chatId}
                        onClick={() => handleSelectSession(session.chatId)}
                        className="w-full text-left px-3 py-2 hover:bg-stone-50 dark:hover:bg-stone-700 transition-colors"
                      >
                        <p className="text-sm text-stone-800 dark:text-stone-200 truncate">
                          {session.chatTitle}
                        </p>
                        <p className="text-xs text-stone-400 dark:text-stone-500 mt-0.5">
                          {session.messageCount} {t('editor.ai.historyMessages')} &middot;{' '}
                          {new Date(session.lastEdited).toLocaleDateString()}
                        </p>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
          <button
            onClick={startNewChat}
            disabled={isProcessing}
            className="p-1 rounded hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            title={t('editor.ai.newChat')}
          >
            <Plus size={16} className="text-stone-500" />
          </button>
          <button
            onClick={closePanel}
            className="p-1 rounded hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
            title={t('editor.ai.close')}
          >
            <X size={16} className="text-stone-500" />
          </button>
        </div>
      </div>

      {/* Recent AI changes strip */}
      <RecentChangesStrip changes={activeChanges} />

      {/* Messages area */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages.length === 0 && state !== 'INITIALIZING' && (
          <div className="flex flex-col items-center justify-center h-full text-center px-4">
            <Sparkles size={32} className="text-stone-300 dark:text-stone-600 mb-3" />
            <p className="text-sm text-stone-500 dark:text-stone-400 mb-1">
              {t('editor.ai.emptyState')}
            </p>
            <p className="text-xs text-stone-400 dark:text-stone-500">
              {t('editor.ai.emptyStateHint')}
            </p>
          </div>
        )}

        {messages.map((msg: AgentChatMessage) => {
          const isStreaming = msg.id === streamingMessageId;
          // Hide empty streaming placeholder if no content AND no tool progress yet
          if (isStreaming && !msg.content && !(msg.toolProgress && msg.toolProgress.length > 0)) {
            return null;
          }

          return (
            <div
              key={msg.id}
              className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[85%] rounded-lg px-3 py-2 text-sm ${
                  msg.role === 'user'
                    ? 'bg-[#111111] text-white'
                    : 'bg-stone-100 dark:bg-stone-800 text-stone-800 dark:text-stone-200'
                }`}
              >
                {msg.role === 'assistant' ? (
                  <>
                    {msg.content && (
                      <div className="prose prose-sm dark:prose-invert max-w-none prose-p:mb-2 prose-p:leading-relaxed prose-headings:mb-2 prose-headings:mt-3 prose-ul:my-1 prose-ol:my-1 prose-li:my-0">
                        <ReactMarkdown remarkPlugins={mdRemarkPlugins} components={mdComponents}>
                          {msg.content}
                        </ReactMarkdown>
                        {isStreaming && (
                          <span className="inline-block w-1.5 h-4 bg-stone-400 dark:bg-stone-500 animate-pulse ml-0.5 align-text-bottom rounded-sm" />
                        )}
                      </div>
                    )}
                    {msg.toolProgress && msg.toolProgress.length > 0 && (
                      <div className="mt-1.5 space-y-0">
                        {msg.toolProgress.map((entry) => (
                          <ToolProgressLine key={entry.id} entry={entry} />
                        ))}
                      </div>
                    )}
                    {msg.clarificationQuestions &&
                      msg.clarificationQuestions.length > 0 &&
                      state !== 'AWAITING_USER' && (
                        <div className="mt-2 flex items-center gap-1.5 text-xs text-stone-400 dark:text-stone-500">
                          <HelpCircle size={12} />
                          <span>{t('editor.ai.clarificationAnswered')}</span>
                        </div>
                      )}
                  </>
                ) : (
                  <p className="whitespace-pre-wrap">{msg.content}</p>
                )}
              </div>
            </div>
          );
        })}

        {/* Clarification form — modeled on AIChatPanel.tsx AWAITING_CLARIFICATION block */}
        {state === 'AWAITING_USER' &&
          (() => {
            const lastMsg = [...messages]
              .reverse()
              .find((m) => m.clarificationQuestions && m.clarificationQuestions.length > 0);
            const questions = lastMsg?.clarificationQuestions ?? [];
            if (questions.length === 0) return null;

            const allAnswered = questions.every((_, i) => clarificationAnswers[i]?.trim());

            const handleClarificationSubmit = () => {
              if (!allAnswered) return;
              const answers = questions.map((_, i) => clarificationAnswers[i].trim());
              setClarificationAnswers({});
              submitClarificationAnswer(answers);
            };

            return (
              <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-gradient-to-b from-amber-50 to-white dark:from-amber-950/30 dark:to-stone-900 overflow-hidden">
                <div className="flex items-center gap-2 px-4 py-3 border-b border-amber-200 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/40">
                  <HelpCircle size={15} className="text-amber-600 dark:text-amber-400" />
                  <span className="text-sm font-semibold text-amber-800 dark:text-amber-200">
                    {t('editor.ai.clarificationNeeded')}
                  </span>
                  <span className="ml-auto text-[10px] font-medium text-amber-500 dark:text-amber-500 uppercase tracking-wider">
                    {questions.length}{' '}
                    {questions.length === 1
                      ? t('editor.ai.clarificationQuestion')
                      : t('editor.ai.clarificationQuestions')}
                  </span>
                </div>
                <div className="px-4 py-3 space-y-4">
                  {questions.map((question, qi) => (
                    <div key={qi}>
                      <label className="flex items-start gap-2 mb-1.5">
                        <span className="flex-shrink-0 w-5 h-5 rounded-full bg-amber-100 dark:bg-amber-900/50 text-amber-700 dark:text-amber-300 text-[11px] font-bold flex items-center justify-center mt-px">
                          {qi + 1}
                        </span>
                        <span className="text-sm text-stone-700 dark:text-stone-300 leading-snug">
                          {question}
                        </span>
                      </label>
                      <div className="ml-7">
                        <input
                          type="text"
                          value={clarificationAnswers[qi] ?? ''}
                          onChange={(e) =>
                            setClarificationAnswers((prev) => ({
                              ...prev,
                              [qi]: e.target.value,
                            }))
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.shiftKey && allAnswered) {
                              e.preventDefault();
                              handleClarificationSubmit();
                            }
                          }}
                          placeholder={t('editor.ai.clarificationInputPlaceholder')}
                          autoFocus={qi === 0}
                          className="w-full rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 px-3 py-2 text-sm text-stone-800 dark:text-stone-200 placeholder:text-stone-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-400 dark:focus:border-amber-600 transition-colors"
                        />
                      </div>
                    </div>
                  ))}
                </div>
                <div className="px-4 py-3 border-t border-amber-100 dark:border-amber-900/50">
                  <button
                    onClick={handleClarificationSubmit}
                    disabled={!allAnswered}
                    className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-[#111111] text-white text-sm font-medium rounded-lg hover:bg-[#222222] disabled:opacity-40 disabled:cursor-not-allowed transition-all"
                  >
                    <Send size={14} />
                    {t('editor.ai.submitAnswer')}
                  </button>
                </div>
              </div>
            );
          })()}

        {/* Processing indicator (no streaming text yet) */}
        {isProcessing && (
          <div className="flex items-center gap-2 text-sm text-stone-500 dark:text-stone-400">
            <Loader2 size={14} className="animate-spin" />
            <span>{statusMessage || t('editor.ai.processing')}</span>
          </div>
        )}

        {state === 'ERROR' && (
          <div className="flex items-start gap-2 p-3 bg-red-50 dark:bg-red-950/20 rounded-lg border border-red-200 dark:border-red-800">
            <AlertCircle size={16} className="text-red-500 flex-shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="text-sm text-red-700 dark:text-red-300">{errorMessage}</p>
              <button
                onClick={startNewChat}
                className="flex items-center gap-1 text-xs text-red-600 dark:text-red-400 mt-1 hover:underline"
              >
                <RefreshCw size={12} />
                {t('editor.ai.retry')}
              </button>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Footer — hidden during clarification (form is inline) */}
      {state !== 'AWAITING_USER' && (
        <div className="p-3 border-t border-stone-200 dark:border-stone-700">
          <div className="flex items-end gap-1.5">
            <textarea
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={
                inputDisabled ? t('editor.ai.inputDisabled') : t('editor.ai.inputPlaceholder')
              }
              disabled={inputDisabled}
              rows={1}
              className="flex-1 resize-none rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 px-3 py-2 text-sm text-stone-800 dark:text-stone-200 placeholder:text-stone-400 focus:outline-none focus:ring-1 focus:ring-[#111111] dark:focus:ring-white disabled:opacity-50 disabled:cursor-not-allowed"
              style={{ minHeight: '38px', maxHeight: '120px' }}
              onInput={(e) => {
                const target = e.target as HTMLTextAreaElement;
                target.style.height = 'auto';
                target.style.height = Math.min(target.scrollHeight, 120) + 'px';
              }}
            />
            {isProcessing ? (
              <button
                onClick={cancel}
                className="flex-shrink-0 p-2 rounded-lg bg-stone-200 dark:bg-stone-700 hover:bg-stone-300 dark:hover:bg-stone-600 transition-colors"
                title={t('editor.ai.cancel')}
              >
                <X size={16} className="text-stone-600 dark:text-stone-300" />
              </button>
            ) : (
              <button
                onClick={handleSubmit}
                disabled={!input.trim() || inputDisabled}
                className="flex-shrink-0 p-2 rounded-lg bg-[#111111] text-white hover:bg-[#222222] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                title={t('editor.ai.send')}
              >
                <Send size={16} />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default AIChatPanelAgent;
