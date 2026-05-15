/**
 * Phase 2a — Agent-loop hook for the rewritten AI editor (spec §11).
 *
 * Owns: state machine, message projection from the Vercel AI SDK `fullStream`,
 * provider/model selection, journal lifetime, chat history persistence.
 *
 * Phase 1's `runAgent` drives the loop; this hook reduces stream parts into UI
 * state and persists transcripts after each turn.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import type { ModelMessage } from 'ai';

import { runAgent, type AgentStreamPart } from '../agent/runAgent';
import { AgentJournal } from '../agent/journal';
import type {
  AgentChange,
  AgentPlaybook,
  AgentComplianceAct,
} from '../agent/types';
import {
  createChatSession,
  getSessionList,
  getChatMessages,
  fetchTurnCost,
  type ChatSession,
} from '../services/editorApi';
import type { Comment, Suggestion } from '../types';
import {
  useTiptapOfficeConfig,
  buildFetchInit,
  type ProviderName,
} from '../config/TiptapOfficeProvider';

// --- Public types (Phase 2b consumes these) -------------------------------

export type AgentUIState =
  | 'IDLE'
  | 'INITIALIZING'
  | 'RUNNING'
  | 'AWAITING_USER'
  | 'ERROR';

export type AgentToolProgressStatus = 'running' | 'done' | 'failed';

export interface AgentToolProgress {
  id: string;
  tool: string;
  label: string;
  status: AgentToolProgressStatus;
  error?: string;
}

export interface AgentChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
  toolProgress?: AgentToolProgress[];
  clarificationQuestions?: string[];
}

export interface UseEditorAgentReturn {
  state: AgentUIState;
  messages: AgentChatMessage[];
  statusMessage: string;
  errorMessage: string;
  isPanelOpen: boolean;
  streamingMessageId: string | null;

  activeChanges: AgentChange[];

  provider: ProviderName;
  model: string;
  setProvider: (p: ProviderName, model: string) => void;

  /** USD cost of the most recently completed turn. `null` until the first turn finishes or if pricing lookup failed. */
  lastTurnCostUsd: number | null;
  /** Sum of all per-turn costs since the chat was opened or reset. */
  cumulativeCostUsd: number;

  openPanel: () => void;
  closePanel: () => void;
  submitPrompt: (prompt: string, opts?: { playbook?: AgentPlaybook }) => void;
  submitClarificationAnswer: (answers: string[]) => void;
  cancel: () => void;
  startNewChat: () => void;

  historySessions: ChatSession[];
  isHistoryLoading: boolean;
  fetchHistory: () => void;
  loadSession: (chatId: string) => void;
}

// --- Internals ------------------------------------------------------------

let messageIdCounter = 0;
function nextMessageId(): string {
  return `agent-msg-${++messageIdCounter}-${Date.now()}`;
}

// --- Label table (spec §12) -----------------------------------------------

interface SectionInfo {
  id: string;
  title: string;
}

function labelForTool(
  toolName: string,
  input: unknown,
  sectionCache: Map<string, string>
): string {
  const args = (input ?? {}) as Record<string, unknown>;
  switch (toolName) {
    case 'list_sections':
      return 'Surveying document structure';
    case 'read_section': {
      const sid = typeof args.section_id === 'string' ? args.section_id : '';
      const title = sectionCache.get(sid);
      return title ? `Reading "${title}"` : 'Reading section';
    }
    case 'read_document_styles':
      return 'Reading document styles';
    case 'mint_node_id':
      return '';
    case 'replace_text': {
      const target = typeof args.target === 'string' ? args.target : '';
      return target ? `Editing ${target}` : 'Editing paragraph';
    }
    case 'replace_paragraph':
      return 'Rewriting paragraph';
    case 'insert_after':
    case 'insert_before':
      return 'Inserting new content';
    case 'delete_node':
      return 'Removing paragraph';
    case 'add_comment':
      return 'Flagging content';
    case 'replace_cell':
    case 'insert_row':
    case 'delete_row':
    case 'insert_column':
    case 'delete_column':
      return 'Editing table';
    case 'insert_table':
      return 'Inserting table';
    case 'replace_table':
      return 'Replacing table';
    case 'list_my_changes':
      return 'Reviewing prior changes';
    case 'revert_change':
      return 'Reverting prior change';
    case 'ask_user':
      return 'Awaiting your answer';
    case 'lookup_playbook':
      return 'Looking up playbook';
    case 'lookup_compliance_act':
      return 'Looking up regulation';
    default:
      return '';
  }
}

/** Tool-result `{ ok: false }` detection — Phase 1's edit tools return this shape. */
function isFailedToolResult(output: unknown): boolean {
  return (
    typeof output === 'object' &&
    output !== null &&
    'ok' in output &&
    (output as { ok: unknown }).ok === false
  );
}

export function useEditorAgent(
  editor: Editor | null,
  documentId: string,
  options?: {
    onAICommentsCreated?: (comments: Comment[]) => void;
    comments?: Comment[];
    suggestions?: Suggestion[];
    onCommentsResolved?: (commentIds: string[]) => void;
    /** Optional callback the agent can use to fetch a playbook by id mid-turn
     *  (exposed via the `lookup_playbook` tool). */
    loadPlaybook?: (playbookId: string) => Promise<AgentPlaybook | null>;
    /** Optional callback the agent can use to fetch a compliance act by id mid-turn
     *  (exposed via the `lookup_compliance_act` tool). */
    loadComplianceAct?: (actId: string) => Promise<AgentComplianceAct | null>;
  }
): UseEditorAgentReturn {
  const config = useTiptapOfficeConfig();

  const [state, setState] = useState<AgentUIState>('IDLE');
  const [messages, setMessages] = useState<AgentChatMessage[]>([]);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [isPanelOpen, setIsPanelOpen] = useState(false);
  const [streamingMessageId, setStreamingMessageId] = useState<string | null>(null);
  const [historySessions, setHistorySessions] = useState<ChatSession[]>([]);
  const [isHistoryLoading, setIsHistoryLoading] = useState(false);
  const [provider, setProviderState] = useState<ProviderName>(config.defaultProvider);
  const [model, setModel] = useState<string>(config.defaultModel);
  const [journalVersion, setJournalVersion] = useState(0);
  const [lastTurnCostUsd, setLastTurnCostUsd] = useState<number | null>(null);
  const [cumulativeCostUsd, setCumulativeCostUsd] = useState(0);

  /** Local append-history call — pluggable via config; non-blocking. */
  const appendHistory = useCallback(
    async (chatId: string, msgs: ModelMessage[]) => {
      try {
        const init = await buildFetchInit(config, {
          method: 'POST',
          body: JSON.stringify({ messages: msgs }),
        });
        await fetch(`${config.apiBaseUrl}/editor/history/${chatId}/append`, init);
      } catch {
        // non-blocking
      }
    },
    [config],
  );

  const chatIdRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  /** Full SDK transcript — what we feed back into `runAgent` for follow-up turns. */
  const modelMessagesRef = useRef<ModelMessage[]>([]);
  /** Per-hook journal; persists across turns until startNewChat. */
  const journalRef = useRef<AgentJournal>(new AgentJournal());
  /** Section list cache, populated when the model calls `list_sections`. */
  const sectionCacheRef = useRef<Map<string, string>>(new Map());
  /** Comment/Suggestion refs mirror the latest options so tools read current values. */
  const commentsRef = useRef<Comment[]>(options?.comments ?? []);
  commentsRef.current = options?.comments ?? [];
  const suggestionsRef = useRef<Suggestion[]>(options?.suggestions ?? []);
  suggestionsRef.current = options?.suggestions ?? [];
  /** Playbook captured at submitPrompt; reused across clarification continuations. */
  const activePlaybookRef = useRef<AgentPlaybook | undefined>(undefined);

  // --- Provider switching ------------------------------------------------

  const setProvider = useCallback((p: ProviderName, m: string) => {
    setProviderState(p);
    setModel(m);
  }, []);

  // --- Session bootstrap -------------------------------------------------

  const ensureChatId = useCallback(async (): Promise<string | null> => {
    if (chatIdRef.current) return chatIdRef.current;
    if (!documentId) return null;
    try {
      const { chatId } = await createChatSession(config, documentId);
      chatIdRef.current = chatId;
      return chatId;
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to create session');
      setState('ERROR');
      return null;
    }
  }, [config, documentId]);

  // --- Panel open/close --------------------------------------------------

  const openPanel = useCallback(() => {
    setIsPanelOpen(true);
    if (!chatIdRef.current && documentId) {
      setState('INITIALIZING');
      ensureChatId().then((id) => {
        if (id) setState('IDLE');
      });
    }
  }, [ensureChatId, documentId]);

  const closePanel = useCallback(() => {
    setIsPanelOpen(false);
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
  }, []);

  // --- Core turn driver --------------------------------------------------

  const runTurn = useCallback(
    async (turnMessages: ModelMessage[]) => {
      if (!editor) return;
      const chatId = await ensureChatId();
      if (!chatId) return;

      setState('RUNNING');
      setStatusMessage('');
      setErrorMessage('');

      // Per-turn buffers populated by tool side-effect callbacks.
      const turnNewComments: Comment[] = [];
      const turnNewCommentIds = new Set<string>();
      const turnResolvedIds: string[] = [];
      const turnResolvedIdSet = new Set<string>();

      // Placeholder assistant message; deltas accumulate into it.
      const assistantId = nextMessageId();
      const assistantState = {
        content: '',
        toolProgress: [] as AgentToolProgress[],
        clarificationQuestions: undefined as string[] | undefined,
      };
      setStreamingMessageId(assistantId);
      setMessages((prev) => [
        ...prev,
        {
          id: assistantId,
          role: 'assistant',
          content: '',
          timestamp: Date.now(),
          toolProgress: [],
        },
      ]);

      const pushAssistantUpdate = () => {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  content: assistantState.content,
                  toolProgress: [...assistantState.toolProgress],
                  clarificationQuestions: assistantState.clarificationQuestions,
                }
              : m,
          ),
        );
      };

      const handleStreamPart = (part: AgentStreamPart) => {
        switch (part.type) {
          case 'text-delta':
            assistantState.content += part.text;
            pushAssistantUpdate();
            break;
          case 'tool-call': {
            const label = labelForTool(
              part.toolName,
              part.input,
              sectionCacheRef.current,
            );
            assistantState.toolProgress.push({
              id: part.toolCallId,
              tool: part.toolName,
              label,
              status: 'running',
            });
            if (part.toolName === 'ask_user') {
              const args = part.input as { questions?: unknown };
              const qs = Array.isArray(args?.questions)
                ? args.questions.filter((q): q is string => typeof q === 'string')
                : [];
              if (qs.length > 0) {
                assistantState.clarificationQuestions = qs;
              }
            }
            pushAssistantUpdate();
            break;
          }
          case 'tool-result': {
            // Cache section titles when list_sections returns
            if (part.toolName === 'list_sections' && Array.isArray(part.output)) {
              for (const s of part.output as Array<{ id?: unknown; title?: unknown }>) {
                if (typeof s?.id === 'string' && typeof s?.title === 'string') {
                  sectionCacheRef.current.set(s.id, s.title);
                }
              }
            }
            const idx = assistantState.toolProgress.findIndex(
              (t) => t.id === part.toolCallId,
            );
            if (idx >= 0) {
              const failed = isFailedToolResult(part.output);
              assistantState.toolProgress[idx] = {
                ...assistantState.toolProgress[idx],
                status: failed ? 'failed' : 'done',
                error: failed
                  ? String((part.output as { error?: unknown })?.error ?? 'Failed')
                  : undefined,
              };
              pushAssistantUpdate();
            }
            break;
          }
          case 'tool-error': {
            const idx = assistantState.toolProgress.findIndex(
              (t) => t.id === part.toolCallId,
            );
            if (idx >= 0) {
              assistantState.toolProgress[idx] = {
                ...assistantState.toolProgress[idx],
                status: 'failed',
                error:
                  part.error instanceof Error
                    ? part.error.message
                    : String(part.error ?? 'Tool error'),
              };
              pushAssistantUpdate();
            }
            break;
          }
          default:
            break;
        }
      };

      const controller = new AbortController();
      abortRef.current = controller;

      let askUserCalled = false;

      try {
        const result = await runAgent({
          config,
          editor,
          provider,
          model,
          chatId,
          messages: turnMessages,
          playbook: activePlaybookRef.current,
          loadPlaybook: options?.loadPlaybook,
          loadComplianceAct: options?.loadComplianceAct,
          journal: journalRef.current,
          getComments: () => commentsRef.current,
          getSuggestions: () => suggestionsRef.current,
          onNewComments: (comments) => {
            for (const c of comments) {
              if (turnNewCommentIds.has(c.id)) continue;
              turnNewCommentIds.add(c.id);
              turnNewComments.push(c);
            }
          },
          onResolvedComments: (ids) => {
            for (const id of ids) {
              if (turnResolvedIdSet.has(id)) continue;
              turnResolvedIdSet.add(id);
              turnResolvedIds.push(id);
            }
          },
          signal: controller.signal,
          onStreamPart: handleStreamPart,
        });

        modelMessagesRef.current = [...modelMessagesRef.current, ...result.responseMessages];
        askUserCalled = (assistantState.clarificationQuestions?.length ?? 0) > 0;

        await appendHistory(chatId, result.responseMessages);

        // Per-turn cost — non-blocking. The consumer's backend prices the
        // token counts the SDK reported. Failure (404, unknown model, 5xx)
        // just leaves the cost panel unchanged for this turn.
        void fetchTurnCost(config, {
          model,
          provider,
          inputTokens: result.usage.inputTokens,
          outputTokens: result.usage.outputTokens,
          cachedInputTokens: result.usage.cachedInputTokens,
          reasoningTokens: result.usage.reasoningTokens,
        }).then((cost) => {
          if (cost === null) return;
          setLastTurnCostUsd(cost.total_cost_usd);
          setCumulativeCostUsd((prev) => prev + cost.total_cost_usd);
        });

        setStreamingMessageId(null);
        setJournalVersion((v) => v + 1);

        if (turnNewComments.length > 0 && options?.onAICommentsCreated) {
          options.onAICommentsCreated(turnNewComments);
        }
        if (turnResolvedIds.length > 0 && options?.onCommentsResolved) {
          options.onCommentsResolved(turnResolvedIds);
        }

        setState(askUserCalled ? 'AWAITING_USER' : 'IDLE');
      } catch (err) {
        setStreamingMessageId(null);
        if (controller.signal.aborted) {
          setState('IDLE');
          setStatusMessage('');
          return;
        }
        setErrorMessage(err instanceof Error ? err.message : 'Agent turn failed');
        setState('ERROR');
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
      }
    },
    [config, editor, provider, model, ensureChatId, options, appendHistory],
  );

  // --- Submit prompt -----------------------------------------------------

  const submitPrompt = useCallback(
    (prompt: string, opts?: { playbook?: AgentPlaybook }) => {
      if (!editor) return;
      if (state === 'RUNNING' || state === 'INITIALIZING') return;

      const userMessage: AgentChatMessage = {
        id: nextMessageId(),
        role: 'user',
        content: prompt,
        timestamp: Date.now(),
      };
      setMessages((prev) => [...prev, userMessage]);

      const userModelMsg: ModelMessage = { role: 'user', content: prompt };
      modelMessagesRef.current = [...modelMessagesRef.current, userModelMsg];

      activePlaybookRef.current = opts?.playbook;

      void runTurn([...modelMessagesRef.current]);
    },
    [editor, state, runTurn],
  );

  // --- Clarification answer ---------------------------------------------

  const submitClarificationAnswer = useCallback(
    (answers: string[]) => {
      if (state !== 'AWAITING_USER') return;
      const combined = answers.join('\n\n');
      const userMessage: AgentChatMessage = {
        id: nextMessageId(),
        role: 'user',
        content: combined,
        timestamp: Date.now(),
      };
      setMessages((prev) => [...prev, userMessage]);

      const userModelMsg: ModelMessage = { role: 'user', content: combined };
      modelMessagesRef.current = [...modelMessagesRef.current, userModelMsg];

      void runTurn([...modelMessagesRef.current]);
    },
    [state, runTurn],
  );

  // --- Cancel -----------------------------------------------------------

  const cancel = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setStreamingMessageId(null);
    setState('IDLE');
    setStatusMessage('');
  }, []);

  // --- New chat ---------------------------------------------------------

  const startNewChat = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    chatIdRef.current = null;
    modelMessagesRef.current = [];
    journalRef.current.clear();
    sectionCacheRef.current = new Map();
    activePlaybookRef.current = undefined;
    setMessages([]);
    setStatusMessage('');
    setErrorMessage('');
    setStreamingMessageId(null);
    setJournalVersion((v) => v + 1);
    setLastTurnCostUsd(null);
    setCumulativeCostUsd(0);
    setState('INITIALIZING');
    ensureChatId().then((id) => {
      if (id) setState('IDLE');
    });
  }, [ensureChatId]);

  // --- History list -----------------------------------------------------

  const fetchHistory = useCallback(async () => {
    setIsHistoryLoading(true);
    try {
      const data = await getSessionList(config, 0, 20);
      setHistorySessions(data.sessions);
    } catch {
      // non-critical
    } finally {
      setIsHistoryLoading(false);
    }
  }, [config]);

  // --- Load a past session ---------------------------------------------

  const loadSession = useCallback(
    async (sessionChatId: string) => {
      if (!editor) return;
      if (abortRef.current) {
        abortRef.current.abort();
        abortRef.current = null;
      }
      setState('INITIALIZING');
      setStatusMessage('Loading conversation...');
      setErrorMessage('');
      setStreamingMessageId(null);

      try {
        const data = await getChatMessages(config, sessionChatId);
        chatIdRef.current = sessionChatId;
        journalRef.current.clear();
        sectionCacheRef.current = new Map();
        setJournalVersion((v) => v + 1);

        // Today's backend returns the legacy `{ text, sentBy }` shape; the new
        // backend will return ModelMessage[] directly. Project either into both
        // the UI list and the SDK transcript so the next turn continues.
        const legacy = data.messages;
        const uiMessages: AgentChatMessage[] = [];
        const sdkMessages: ModelMessage[] = [];
        for (const m of legacy) {
          const role: 'user' | 'assistant' = m.sentBy === 'USER' ? 'user' : 'assistant';
          uiMessages.push({
            id: m.messageId,
            role,
            content: m.text,
            timestamp: new Date(m.timestamp).getTime(),
          });
          sdkMessages.push({ role, content: m.text } as ModelMessage);
        }
        setMessages(uiMessages);
        modelMessagesRef.current = sdkMessages;

        setStatusMessage('');
        setState('IDLE');
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'Failed to load session');
        setState('ERROR');
      }
    },
    [config, editor],
  );

  // --- Cleanup ----------------------------------------------------------

  useEffect(() => {
    return () => {
      if (abortRef.current) abortRef.current.abort();
    };
  }, []);

  // `journalVersion` is read here purely to re-render when it changes.
  void journalVersion;
  const activeChanges = journalRef.current.list(true);

  return {
    state,
    messages,
    statusMessage,
    errorMessage,
    isPanelOpen,
    streamingMessageId,
    activeChanges,
    provider,
    model,
    setProvider,
    lastTurnCostUsd,
    cumulativeCostUsd,
    openPanel,
    closePanel,
    submitPrompt,
    submitClarificationAnswer,
    cancel,
    startNewChat,
    historySessions,
    isHistoryLoading,
    fetchHistory,
    loadSession,
  };
}
