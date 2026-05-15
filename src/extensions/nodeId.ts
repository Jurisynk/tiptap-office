import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Slice, Fragment } from '@tiptap/pm/model';
import {
  NODE_ID_ATTR,
  NODE_ID_HTML_ATTR,
  ID_NODE_TYPES,
  generateUniqueNodeId,
  collectAllSynkIds,
} from '../utils/nodeIdUtils';

export interface NodeIdOptions {
  types: string[];
}

export const nodeIdPluginKey = new PluginKey('nodeId');

/**
 * Strip synkId attributes from all nodes in a fragment (recursive).
 * Returns a new fragment with all synkIds set to null.
 */
function stripIdsFromFragment(fragment: Fragment): Fragment {
  const nodes: ProseMirrorNode[] = [];

  for (let i = 0; i < fragment.childCount; i++) {
    const child = fragment.child(i);
    const strippedContent = stripIdsFromFragment(child.content);

    if (child.attrs[NODE_ID_ATTR] !== undefined) {
      nodes.push(
        child.type.create(
          { ...child.attrs, [NODE_ID_ATTR]: null },
          strippedContent,
          child.marks
        )
      );
    } else {
      if (strippedContent === child.content) {
        nodes.push(child);
      } else {
        nodes.push(child.copy(strippedContent));
      }
    }
  }

  return Fragment.from(nodes);
}

function fragmentNeedsNodeIds(fragment: Fragment, types: string[]): boolean {
  let needsIds = false;

  fragment.descendants((node) => {
    if (!types.includes(node.type.name)) return true;
    if (!node.attrs[NODE_ID_ATTR]) {
      needsIds = true;
      return false;
    }
    return true;
  });

  return needsIds;
}

function transactionMayRequireNodeIdAssignment(
  transaction: { steps: Array<{ slice?: Slice }> },
  types: string[]
): boolean {
  for (const step of transaction.steps) {
    if (!('slice' in step) || !step.slice) continue;
    if (step.slice.size === 0) continue;
    if (fragmentNeedsNodeIds(step.slice.content, types)) {
      return true;
    }
  }
  return false;
}

export const NodeId = Extension.create<NodeIdOptions>({
  name: 'nodeId',

  addOptions() {
    return {
      types: ID_NODE_TYPES,
    };
  },

  /**
   * Assign synkIds to all nodes in the initial document on editor creation.
   * appendTransaction only runs on docChanged, so TipTap's default empty
   * paragraph (or any pre-loaded content set before the first user edit)
   * would never receive synkIds without this.
   *
   * onCreate fires after the editor is fully constructed but before React
   * effects, so section detection and serialization will always see IDs.
   */
  onCreate() {
    const { editor } = this;
    const { types } = this.options;
    const { doc } = editor.state;
    const existingIds = collectAllSynkIds(doc);
    const tr = editor.state.tr;
    let modified = false;

    doc.descendants((node, pos) => {
      if (types.includes(node.type.name) && !node.attrs[NODE_ID_ATTR]) {
        const newId = generateUniqueNodeId(node.type.name, existingIds);
        tr.setNodeMarkup(pos, undefined, {
          ...node.attrs,
          [NODE_ID_ATTR]: newId,
        });
        modified = true;
      }
    });

    if (modified) {
      editor.view.dispatch(tr);
    }
  },

  addGlobalAttributes() {
    return [
      {
        types: this.options.types,
        attributes: {
          [NODE_ID_ATTR]: {
            default: null,
            parseHTML: (element: HTMLElement) =>
              element.getAttribute(NODE_ID_HTML_ATTR) || null,
            renderHTML: (attributes: Record<string, unknown>) => {
              if (!attributes[NODE_ID_ATTR]) return {};
              return { [NODE_ID_HTML_ATTR]: attributes[NODE_ID_ATTR] };
            },
          },
        },
      },
    ];
  },

  addProseMirrorPlugins() {
    const { types } = this.options;

    return [
      new Plugin({
        key: nodeIdPluginKey,

        appendTransaction(transactions, _oldState, newState) {
          // Only process if there were actual document changes
          const docChanged = transactions.some((tr) => tr.docChanged);
          if (!docChanged) return null;

          // Fast-path: for plain text edits, skip expensive full-document ID scan.
          // Most typing transactions don't introduce new ID-bearing nodes.
          const mightNeedIds = transactions.some((tr) =>
            transactionMayRequireNodeIdAssignment(
              tr as { steps: Array<{ slice?: Slice }> },
              types
            )
          );
          if (!mightNeedIds) {
            return null;
          }

          const { doc, tr } = newState;
          const existingIds = collectAllSynkIds(doc);
          let modified = false;

          doc.descendants((node, pos) => {
            if (
              types.includes(node.type.name) &&
              !node.attrs[NODE_ID_ATTR]
            ) {
              const newId = generateUniqueNodeId(node.type.name, existingIds);
              tr.setNodeMarkup(pos, undefined, {
                ...node.attrs,
                [NODE_ID_ATTR]: newId,
              });
              modified = true;
            }
          });

          return modified ? tr : null;
        },

        props: {
          transformPasted(slice) {
            const strippedContent = stripIdsFromFragment(slice.content);
            return new Slice(
              strippedContent,
              slice.openStart,
              slice.openEnd
            );
          },
        },
      }),
    ];
  },
});
