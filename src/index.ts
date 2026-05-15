// --- Config ---
export {
  TiptapOfficeProvider,
  useTiptapOfficeConfig,
  type TiptapOfficeConfig,
  type ProviderName,
} from './config/TiptapOfficeProvider';

// --- Editor + toolbar ---
export { default as TiptapEditor } from './components/TiptapEditor';
export { default as EditorToolbar } from './components/EditorToolbar';
export { default as EditOperationCard } from './components/EditOperationCard';

// --- AI agent ---
export { useEditorAgent } from './hooks/useEditorAgent';
export type {
  UseEditorAgentReturn,
  AgentChatMessage,
  AgentToolProgress,
  AgentUIState,
} from './hooks/useEditorAgent';
export type {
  AgentPlaybook,
  AgentComplianceAct,
  AgentChange,
} from './agent/types';

// --- Comments + suggestions hooks ---
export { useComments } from './hooks/useComments';
export { useTrackChanges } from './hooks/useTrackChanges';

// --- DOCX I/O + helpers ---
export { docxToHtml } from './utils/docxToHtml';
export { applyAISuggestion, applyAISuggestions } from './utils/aiSuggestions';
export { applyEditPlan, operationKey } from './utils/editApplicator';

// --- Public types ---
export type {
  Suggestion,
  SuggestionAuthor,
  TrackChangesState,
  Comment,
  CommentReply,
  CommentAuthor,
  CommentSeverity,
  CommentsState,
} from './types';
export type { EditOperation, EditPlan, EditOperationWithStatus } from './types';
