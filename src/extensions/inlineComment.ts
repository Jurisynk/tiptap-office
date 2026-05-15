import { Mark, Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { suggestChangesKey } from './suggestionMode';

export type CommentSeverity = 'high' | 'moderate' | 'low';

// Mark that wraps commented text with a commentId attribute
export const InlineCommentMark = Mark.create({
  name: 'inlineComment',

  addAttributes() {
    return {
      commentId: { default: null },
      resolved: { default: false },
      severity: { default: 'moderate' as CommentSeverity },
      isAI: { default: false },
    };
  },

  inclusive() {
    return false;
  },

  // Allow multiple inlineComment marks on the same text (overlapping comments)
  excludes: '',

  parseHTML() {
    return [{ tag: 'span[data-comment-id]' }];
  },

  renderHTML({ HTMLAttributes }) {
    const resolved = HTMLAttributes.resolved;
    const severity: CommentSeverity = HTMLAttributes.severity || 'moderate';
    const isAI = HTMLAttributes.isAI;
    const classes = ['comment-highlight', `comment-severity-${severity}`];
    if (resolved) classes.push('resolved');
    if (isAI) classes.push('comment-ai');
    return [
      'span',
      {
        class: classes.join(' '),
        'data-comment-id': HTMLAttributes.commentId,
        'data-comment-resolved': resolved ? 'true' : undefined,
        'data-comment-severity': severity,
        'data-comment-ai': isAI ? 'true' : undefined,
      },
      0,
    ];
  },
});

export const inlineCommentPluginKey = new PluginKey('inlineCommentClick');
export const pendingHighlightPluginKey = new PluginKey('pendingCommentHighlight');

// Extension that provides commands and click handling for comments
export const InlineComments = Extension.create({
  name: 'inlineComments',

  addStorage() {
    return {
      activeCommentId: null as string | null,
    };
  },

  addCommands() {
    return {
      addCommentMark:
        (commentId: string, severity: CommentSeverity = 'moderate') =>
        ({ chain }: any) => {
          return chain()
            .command(({ tr }: any) => {
              tr.setMeta(suggestChangesKey, { skip: true });
              return true;
            })
            .setMark('inlineComment', { commentId, resolved: false, severity })
            .run();
        },
      removeCommentMark:
        (commentId: string) =>
        ({ tr, state, dispatch }: any) => {
          const { doc } = state;
          let found = false;
          doc.descendants((node: any, pos: number) => {
            if (!node.isText) return;
            const mark = node.marks.find(
              (m: any) => m.type.name === 'inlineComment' && m.attrs.commentId === commentId
            );
            if (mark) {
              tr.removeMark(pos, pos + node.nodeSize, mark);
              found = true;
            }
          });
          if (found && dispatch) {
            tr.setMeta(suggestChangesKey, { skip: true });
            dispatch(tr);
          }
          return found;
        },
      setCommentResolved:
        (commentId: string, resolved: boolean) =>
        ({ tr, state, dispatch }: any) => {
          const { doc } = state;
          const markType = state.schema.marks.inlineComment;
          let found = false;
          doc.descendants((node: any, pos: number) => {
            if (!node.isText) return;
            const mark = node.marks.find(
              (m: any) => m.type.name === 'inlineComment' && m.attrs.commentId === commentId
            );
            if (mark) {
              tr.removeMark(pos, pos + node.nodeSize, mark);
              tr.addMark(pos, pos + node.nodeSize, markType.create({ ...mark.attrs, commentId, resolved }));
              found = true;
            }
          });
          if (found && dispatch) {
            tr.setMeta(suggestChangesKey, { skip: true });
            dispatch(tr);
          }
          return found;
        },
      setCommentSeverity:
        (commentId: string, severity: CommentSeverity) =>
        ({ tr, state, dispatch }: any) => {
          const { doc } = state;
          const markType = state.schema.marks.inlineComment;
          let found = false;
          doc.descendants((node: any, pos: number) => {
            if (!node.isText) return;
            const mark = node.marks.find(
              (m: any) => m.type.name === 'inlineComment' && m.attrs.commentId === commentId
            );
            if (mark) {
              tr.removeMark(pos, pos + node.nodeSize, mark);
              tr.addMark(pos, pos + node.nodeSize, markType.create({ ...mark.attrs, severity }));
              found = true;
            }
          });
          if (found && dispatch) {
            tr.setMeta(suggestChangesKey, { skip: true });
            dispatch(tr);
          }
          return found;
        },
    } as any;
  },

  addProseMirrorPlugins() {
    const extension = this;
    return [
      new Plugin({
        key: inlineCommentPluginKey,
        state: {
          init() {
            return DecorationSet.empty;
          },
          apply(tr, oldSet, _oldState, newState) {
            // Rebuild dot decorations from marks in the document
            const decorations: Decoration[] = [];
            const seenIds = new Set<string>();

            newState.doc.descendants((node: any, pos: number) => {
              if (!node.isText) return;
              for (const mark of node.marks) {
                if (mark.type.name !== 'inlineComment' || !mark.attrs.commentId) continue;
                const id = mark.attrs.commentId;
                if (seenIds.has(id)) continue;
                if (mark.attrs.resolved) { seenIds.add(id); continue; }

                // Find the last position for this comment mark
                let endPos = pos + node.nodeSize;
                // Look ahead for continuation of this mark
                const parent = newState.doc.resolve(pos).parent;
                let scanning = false;
                parent.forEach((child: any, offset: number) => {
                  const childPos = newState.doc.resolve(pos).start() + offset;
                  if (childPos === pos) { scanning = true; }
                  if (!scanning) return;
                  if (!child.isText) return;
                  const hasMark = child.marks.some(
                    (m: any) => m.type.name === 'inlineComment' && m.attrs.commentId === id
                  );
                  if (hasMark) {
                    endPos = childPos + child.nodeSize;
                  } else if (scanning && childPos > pos) {
                    scanning = false;
                  }
                });

                seenIds.add(id);
                const severity = mark.attrs.severity || 'moderate';
                const resolved = mark.attrs.resolved;
                const isAI = mark.attrs.isAI;

                // Place a widget decoration at the end of the comment range
                decorations.push(
                  Decoration.widget(endPos, () => {
                    const dot = document.createElement('span');
                    dot.className = `comment-dot ${isAI ? 'comment-dot-ai' : `comment-dot-${severity}`}${resolved ? ' comment-dot-resolved' : ''}`;
                    dot.setAttribute('data-comment-id', id);
                    dot.title = isAI ? 'AI review comment' : 'Go to comment';
                    return dot;
                  }, { side: 1, key: `comment-dot-${id}` })
                );
              }
            });

            return DecorationSet.create(newState.doc, decorations);
          },
        },
        props: {
          decorations(state) {
            return this.getState(state);
          },
          handleClick(view, pos, event) {
            const target = event.target as HTMLElement;

            // Click on the comment dot widget
            if (target.classList.contains('comment-dot')) {
              const commentId = target.getAttribute('data-comment-id');
              if (commentId) {
                extension.storage.activeCommentId = commentId;
                view.dispatch(
                  view.state.tr.setMeta(inlineCommentPluginKey, { commentId, source: 'dot' })
                );
                return true;
              }
            }

            // Click on highlighted comment text
            const highlight = target.closest('.comment-highlight') as HTMLElement | null;
            if (highlight) {
              const commentId = highlight.getAttribute('data-comment-id');
              if (commentId) {
                extension.storage.activeCommentId = commentId;
                view.dispatch(
                  view.state.tr.setMeta(inlineCommentPluginKey, { commentId, source: 'highlight' })
                );
                return false; // don't consume — allow cursor placement
              }
            }

            // Also check marks at the clicked position
            const resolved = view.state.doc.resolve(pos);
            const marks = resolved.marks();
            for (const mark of marks) {
              if (mark.type.name === 'inlineComment' && mark.attrs.commentId) {
                const commentId = mark.attrs.commentId;
                extension.storage.activeCommentId = commentId;
                view.dispatch(
                  view.state.tr.setMeta(inlineCommentPluginKey, { commentId, source: 'highlight' })
                );
                return false;
              }
            }

            return false;
          },
        },
      }),
      // Pending comment highlight — a temporary decoration shown while the user is writing a comment
      new Plugin({
        key: pendingHighlightPluginKey,
        state: {
          init() {
            return DecorationSet.empty;
          },
          apply(tr, oldSet, _oldState, newState) {
            const meta = tr.getMeta(pendingHighlightPluginKey);
            if (meta === null) {
              // Explicitly cleared
              return DecorationSet.empty;
            }
            if (meta && typeof meta === 'object' && 'from' in meta && 'to' in meta) {
              const { from, to } = meta as { from: number; to: number };
              const deco = Decoration.inline(from, to, {
                class: 'comment-pending-highlight',
              });
              return DecorationSet.create(newState.doc, [deco]);
            }
            // Map through document changes so the highlight stays in sync with edits
            return oldSet.map(tr.mapping, tr.doc);
          },
        },
        props: {
          decorations(state) {
            return this.getState(state);
          },
        },
      }),
    ];
  },
});
