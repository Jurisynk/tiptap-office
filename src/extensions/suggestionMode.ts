import { Extension, Mark, type RawCommands } from '@tiptap/core';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    suggestionMode: {
      enableSuggestionMode: () => ReturnType;
      disableSuggestionMode: () => ReturnType;
      acceptAllSuggestions: () => ReturnType;
      rejectAllSuggestions: () => ReturnType;
      acceptSuggestionById: (id: number) => ReturnType;
      rejectSuggestionById: (id: number) => ReturnType;
    };
  }
}
import {
  suggestChanges,
  suggestChangesKey,
  isSuggestChangesEnabled,
  enableSuggestChanges,
  disableSuggestChanges,
  applySuggestions,
  revertSuggestions,
  applySuggestion,
  revertSuggestion,
  withSuggestChanges,
} from '@blocknote/prosemirror-suggest-changes';

// Re-export the plugin key so other files can import from this module
export { suggestChangesKey } from '@blocknote/prosemirror-suggest-changes';

// Tiptap Mark extension for insertion (tracks added text)
export const SuggestionInsertMark = Mark.create({
  name: 'insertion',

  addAttributes() {
    return {
      id: { default: 0 },
    };
  },

  inclusive() {
    return false;
  },

  excludes: 'deletion modification insertion',

  parseHTML() {
    return [{
      tag: 'ins[data-id]',
      getAttrs(node) {
        const el = node as HTMLElement;
        if (!el.dataset.id) return false;
        return { id: parseInt(el.dataset.id, 10) };
      },
    }];
  },

  renderHTML({ HTMLAttributes, mark }) {
    return ['ins', { 'data-id': String(mark.attrs.id), ...HTMLAttributes }, 0];
  },
});

// Tiptap Mark extension for deletion (tracks removed text)
export const SuggestionDeleteMark = Mark.create({
  name: 'deletion',

  addAttributes() {
    return {
      id: { default: 0 },
    };
  },

  inclusive() {
    return false;
  },

  excludes: 'insertion modification deletion',

  parseHTML() {
    return [{
      tag: 'del[data-id]',
      getAttrs(node) {
        const el = node as HTMLElement;
        if (!el.dataset.id) return false;
        return { id: parseInt(el.dataset.id, 10) };
      },
    }];
  },

  renderHTML({ HTMLAttributes, mark }) {
    return ['del', { 'data-id': String(mark.attrs.id), ...HTMLAttributes }, 0];
  },
});

// Tiptap Mark extension for modification (tracks attribute changes)
export const SuggestionModificationMark = Mark.create({
  name: 'modification',

  addAttributes() {
    return {
      id: { default: 0 },
      type: { default: null },
      attrName: { default: null },
      previousValue: { default: null },
      newValue: { default: null },
    };
  },

  inclusive() {
    return false;
  },

  excludes: 'deletion insertion',

  parseHTML() {
    return [
      {
        tag: 'span[data-type="modification"]',
        getAttrs(node) {
          const el = node as HTMLElement;
          if (!el.dataset.id) return false;
          return {
            id: parseInt(el.dataset.id, 10),
            type: el.dataset.modType,
            previousValue: el.dataset.modPrevVal,
            newValue: el.dataset.modNewVal,
          };
        },
      },
      {
        tag: 'div[data-type="modification"]',
        getAttrs(node) {
          const el = node as HTMLElement;
          if (!el.dataset.id) return false;
          return {
            id: parseInt(el.dataset.id, 10),
            type: el.dataset.modType,
            previousValue: el.dataset.modPrevVal,
          };
        },
      },
    ];
  },

  renderHTML({ HTMLAttributes, mark }) {
    return ['span', {
      'data-type': 'modification',
      'data-id': String(mark.attrs.id),
      'data-mod-type': mark.attrs.type,
      'data-mod-prev-val': JSON.stringify(mark.attrs.previousValue),
      'data-mod-new-val': JSON.stringify(mark.attrs.newValue),
      ...HTMLAttributes,
    }, 0];
  },
});

// Backward-compatible marks for loading existing content stored with old library names.
// These are read-only: new suggestions use `insertion`/`deletion`, but documents saved
// with the old `prosemirror-suggestion-mode` library have marks named `suggestion_insert`
// and `suggestion_delete` with different attrs ({username, data} instead of {id}).

export const LegacySuggestionInsertMark = Mark.create({
  name: 'suggestion_insert',

  addAttributes() {
    return {
      username: { default: '' },
      data: { default: null },
    };
  },

  inclusive() {
    return true;
  },

  excludes: 'suggestion_delete',

  parseHTML() {
    return [{ tag: 'span.suggestion-add' }];
  },

  renderHTML({ HTMLAttributes }) {
    // Render as <ins> so it gets the same CSS as new marks
    return ['ins', { class: 'legacy-suggestion', ...HTMLAttributes }, 0];
  },
});

export const LegacySuggestionDeleteMark = Mark.create({
  name: 'suggestion_delete',

  addAttributes() {
    return {
      username: { default: '' },
      data: { default: null },
    };
  },

  inclusive() {
    return true;
  },

  excludes: 'suggestion_insert',

  parseHTML() {
    return [{ tag: 'span.suggestion-delete' }];
  },

  renderHTML({ HTMLAttributes }) {
    // Render as <del> so it gets the same CSS as new marks
    return ['del', { class: 'legacy-suggestion', ...HTMLAttributes }, 0];
  },
});

// Main Tiptap Extension that registers the ProseMirror plugin and commands
export interface SuggestionModeOptions {
  enabled: boolean;
  username: string;
}

export const SuggestionMode = Extension.create<SuggestionModeOptions>({
  name: 'suggestionMode',

  addOptions() {
    return {
      enabled: false,
      username: 'Anonymous',
    };
  },

  addProseMirrorPlugins() {
    return [suggestChanges()];
  },

  onCreate() {
    // Wrap the editor view's dispatch with withSuggestChanges.
    // This intercepts transactions BEFORE they are applied — deletions
    // are converted to deletion marks instead of actually removing content.
    const view = this.editor.view;
    const wrappedDispatch = withSuggestChanges(view.dispatch.bind(view));
    view.dispatch = wrappedDispatch.bind(view);

    // If initially enabled (e.g. for reviewers), turn it on now
    if (this.options.enabled) {
      enableSuggestChanges(this.editor.view.state, this.editor.view.dispatch);
    }
  },

  addCommands() {
    return {
      enableSuggestionMode:
        () =>
        ({ view }) => {
          return enableSuggestChanges(view.state, view.dispatch);
        },
      disableSuggestionMode:
        () =>
        ({ view }) => {
          return disableSuggestChanges(view.state, view.dispatch);
        },
      acceptAllSuggestions:
        () =>
        ({ view }) => {
          return applySuggestions(view.state, view.dispatch);
        },
      rejectAllSuggestions:
        () =>
        ({ view }) => {
          return revertSuggestions(view.state, view.dispatch);
        },
      acceptSuggestionById:
        (id: number) =>
        ({ view }) => {
          return applySuggestion(id)(view.state, view.dispatch);
        },
      rejectSuggestionById:
        (id: number) =>
        ({ view }) => {
          return revertSuggestion(id)(view.state, view.dispatch);
        },
    };
  },
});
