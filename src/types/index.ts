// Re-export AI editing pipeline types
export type {
  EditOperation,
  EditOperationType,
  EditPlan,
  EditOperationWithStatus,
  OperationStatus,
  ReplaceTextOp,
  ReplaceParagraphOp,
  InsertAfterOp,
  InsertBeforeOp,
  DeleteOp,
  ReplaceSectionOp,
  AddCommentOp,
  ReplaceCellOp,
  InsertRowOp,
  DeleteRowOp,
  InsertColumnOp,
  DeleteColumnOp,
  InsertTableOp,
  ReplaceTableOp,
} from './editOperations';

export type SuggestionType = 'insertion' | 'deletion';

export interface SuggestionAuthor {
  username: string;
  isAI: boolean;
}

export interface Suggestion {
  id: string;
  type: SuggestionType;
  author: SuggestionAuthor;
  text: string;
  from: number;
  to: number;
  data?: Record<string, any>;
}

export interface TrackChangesState {
  enabled: boolean;
  suggestions: Suggestion[];
  showPanel: boolean;
  suggestionCount: number;
}

// --- Comments ---

export type CommentSeverity = 'high' | 'moderate' | 'low';

export interface CommentAuthor {
  username: string;
  isAI: boolean;
}

export interface CommentReply {
  id: string;
  author: CommentAuthor;
  text: string;
  createdAt: string;
}

export interface Comment {
  id: string;
  author: CommentAuthor;
  text: string;
  replies: CommentReply[];
  resolved: boolean;
  severity: CommentSeverity;
  createdAt: string;
  from: number;
  to: number;
  selectedText: string;
}

export interface CommentsState {
  comments: Comment[];
  showPanel: boolean;
  commentCount: number;
  activeCommentId: string | null;
}
