/**
 * Minimal English-only i18n stub.
 *
 * The library is English-only for v0. This stub exists so existing call sites
 * (`const { t } = useI18n(); t('editor.ai.send')`) keep working. If your host
 * app needs localisation, swap this hook for your own — every component
 * imports from `../i18n`, so a single barrel file change covers it.
 */

const EN: Record<string, string> = {
  // EditOperationCard
  'editor.ai.nodeWillBeDeleted': 'Node will be deleted',
  'editor.ai.applied': 'Applied',
  'editor.ai.failed': 'Failed',
  'editor.ai.applySingle': 'Apply',
  'editor.ai.include': 'Include',
  'editor.ai.skip': 'Skip',

  // AIChatPanelAgent
  'editor.ai.toolStatus.failed': 'Failed',
  'editor.ai.recentChanges': 'Recent changes',
  'editor.ai.model.label': 'Model',
  'editor.ai.title': 'AI Assistant',
  'editor.ai.history': 'History',
  'editor.ai.noHistory': 'No previous chats',
  'editor.ai.historyMessages': 'messages',
  'editor.ai.newChat': 'New chat',
  'editor.ai.close': 'Close',
  'editor.ai.emptyState': 'Start a conversation to edit your document',
  'editor.ai.emptyStateHint': 'Ask for edits, summaries, or comments',
  'editor.ai.clarificationAnswered': 'Answered',
  'editor.ai.clarificationNeeded': 'Clarification needed',
  'editor.ai.clarificationQuestion': 'Please answer:',
  'editor.ai.clarificationQuestions': 'Please answer the following:',
  'editor.ai.clarificationInputPlaceholder': 'Your answer...',
  'editor.ai.submitAnswer': 'Submit',
  'editor.ai.processing': 'Thinking...',
  'editor.ai.retry': 'Retry',
  'editor.ai.inputDisabled': 'Open the editor to chat',
  'editor.ai.inputPlaceholder': 'Ask the AI...',
  'editor.ai.cancel': 'Cancel',
  'editor.ai.send': 'Send',
};

export function useI18n(): { t: (key: string, vars?: Record<string, string | number>) => string } {
  return {
    t: (key, vars) => {
      let str = EN[key] ?? key;
      if (vars) {
        for (const [k, v] of Object.entries(vars)) {
          str = str.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
        }
      }
      return str;
    },
  };
}
