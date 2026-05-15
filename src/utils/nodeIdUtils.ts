import { customAlphabet } from 'nanoid';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';

export const NODE_ID_ATTR = 'synkId';
export const NODE_ID_HTML_ATTR = 'data-synk-id';

const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';
const ID_LENGTH = 4;
const nanoid = customAlphabet(ALPHABET, ID_LENGTH);

/** Maps ProseMirror node type names to their ID prefix */
const PREFIX_MAP: Record<string, string> = {
  paragraph: 'p',
  heading: 'p',
  listItem: 'p',
  table: 't',
  tableCell: 'c',
  tableHeader: 'c',
};

/** All node type names that should receive synkId attributes */
export const ID_NODE_TYPES = Object.keys(PREFIX_MAP);

/**
 * Generate a prefixed node ID for the given node type.
 * E.g., paragraph → "p:7a3f", table → "t:8x2a", tableCell → "c:3f7b"
 */
export function generateNodeId(nodeTypeName: string): string {
  const prefix = PREFIX_MAP[nodeTypeName];
  if (!prefix) {
    throw new Error(`No ID prefix defined for node type: ${nodeTypeName}`);
  }
  return `${prefix}:${nanoid()}`;
}

/**
 * Find the first node in the document with the given synkId.
 * Returns the node and its position, or null if not found.
 */
export function findNodeBySynkId(
  doc: ProseMirrorNode,
  synkId: string
): { node: ProseMirrorNode; pos: number } | null {
  let result: { node: ProseMirrorNode; pos: number } | null = null;

  doc.descendants((node, pos) => {
    if (result) return false; // stop traversal once found
    if (node.attrs[NODE_ID_ATTR] === synkId) {
      result = { node, pos };
      return false;
    }
  });

  return result;
}

/**
 * Collect all existing synkIds in the document into a Set.
 * Used for collision detection when assigning new IDs.
 */
export function collectAllSynkIds(doc: ProseMirrorNode): Set<string> {
  const ids = new Set<string>();

  doc.descendants((node) => {
    const id = node.attrs[NODE_ID_ATTR];
    if (id) {
      ids.add(id);
    }
  });

  return ids;
}

/**
 * Resolve a ProseMirror position to the nearest ancestor node's synkId.
 * Walks up the depth chain to find the closest node with a synkId attribute.
 */
export function resolvePositionToSynkId(
  doc: ProseMirrorNode,
  pos: number
): string | null {
  try {
    const resolved = doc.resolve(pos);
    for (let depth = resolved.depth; depth > 0; depth--) {
      const node = resolved.node(depth);
      const id = node.attrs[NODE_ID_ATTR];
      if (id) return id;
    }
  } catch {
    // Position may be out of range
  }
  return null;
}

/**
 * Generate a unique node ID that doesn't collide with any existing ID in the document.
 */
export function generateUniqueNodeId(
  nodeTypeName: string,
  existingIds: Set<string>
): string {
  let id = generateNodeId(nodeTypeName);
  // Extremely unlikely with 36^4 (~1.68M) combinations, but safe
  while (existingIds.has(id)) {
    id = generateNodeId(nodeTypeName);
  }
  existingIds.add(id);
  return id;
}
