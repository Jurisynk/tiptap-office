/**
 * HTML parser for the editor agent.
 *
 * Mirrors the markdown parsers in `utils/markdownToProseMirror.ts` (return
 * shape: `ProseMirrorNode[]`) so the editApplicator boundary can swap one for
 * the other based on `NEXT_PUBLIC_AGENT_HTML`.
 *
 * Under the hood: TipTap's `DOMParser.fromSchema` uses each extension's
 * `parseHTML` rules — color, font, highlight, strike, code, alignment,
 * indent, rowspan, and any future extension are handled automatically. No
 * bespoke per-feature parsing.
 */

import {
  DOMParser as PMDOMParser,
  type Node as PMNode,
  type Schema,
} from '@tiptap/pm/model';

import { NODE_ID_ATTR } from '../utils/nodeIdUtils';

/**
 * Parse an inline HTML fragment (text + inline marks) into ProseMirror inline
 * nodes. Wraps in a `<p>` so the schema knows to expect inline content, then
 * extracts the paragraph's children.
 *
 * Used wherever the markdown path would have called `parseInlineMarkdown`.
 */
export function parseInlineHtml(html: string, schema: Schema): PMNode[] {
  if (!html) return [];
  const fragment = parseInDom(`<p>${stripDocumentWrappers(html)}</p>`, schema);
  const paragraph = fragment.firstChild;
  if (!paragraph) return [];
  const nodes: PMNode[] = [];
  paragraph.forEach((child) => nodes.push(child));
  return nodes;
}

/**
 * Parse a block-level HTML fragment into ProseMirror block nodes.
 *
 * Used wherever the markdown path would have called `parseAnnotatedMarkdown`.
 */
export function parseBlockHtml(html: string, schema: Schema): PMNode[] {
  if (!html) return [];
  const fragment = parseInDom(stripDocumentWrappers(html), schema);
  const nodes: PMNode[] = [];
  fragment.forEach((child) => nodes.push(child));
  return nodes;
}

/**
 * Set `synkId` on a node if it isn't already set (or differs). Returns a new
 * node with the merged attrs; preserves content and marks.
 *
 * Use when the agent supplies HTML content for a new node — the model emits
 * `mint_node_id` then passes that id alongside the HTML, but the HTML it
 * emits may or may not have `data-synk-id` set on the outer element.
 */
export function injectSynkId(node: PMNode, synkId: string): PMNode {
  if (node.attrs[NODE_ID_ATTR] === synkId) return node;
  return node.type.create(
    { ...node.attrs, [NODE_ID_ATTR]: synkId },
    node.content,
    node.marks,
  );
}

function parseInDom(html: string, schema: Schema): PMNode {
  const dom = new globalThis.DOMParser().parseFromString(
    `<div>${html}</div>`,
    'text/html',
  );
  const container = dom.body.firstElementChild;
  if (!container) {
    // Empty input → return an empty doc-like node.
    return PMDOMParser.fromSchema(schema).parse(
      dom.createElement('div'),
    );
  }
  return PMDOMParser.fromSchema(schema).parse(container);
}

/**
 * Strip wrappers the model may emit despite the system prompt forbidding them.
 * Defensive only — if the agent obeys the prompt, this is a no-op.
 */
function stripDocumentWrappers(html: string): string {
  return html
    .replace(/<!doctype[^>]*>/gi, '')
    .replace(/<\/?(?:html|head|body|meta|title)[^>]*>/gi, '')
    .trim();
}
