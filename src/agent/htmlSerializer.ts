/**
 * HTML serializer for the editor agent.
 *
 * Replaces the ID-annotated markdown serializer in `utils/contentSerializer.ts`
 * for the agent path. Emits ID-annotated HTML — every block carries
 * `data-synk-id="p:7a3f"` (or `t:`, `c:`) and inline formatting uses standard
 * HTML elements that the model is already fluent in.
 *
 * Why HTML, see: `docs/superpowers/specs/2026-05-15-editor-html-representation.md`
 *
 * The output is filtered to a tight allowlist so token cost stays within
 * ~2-3× the markdown baseline. Suggestion-mode marks (insertion / deletion /
 * modification) and inline-comment marks are unwrapped here — the agent
 * receives suggestion + comment state separately via the annotations payload,
 * so these wrappers would only be noise.
 */

import { DOMSerializer, type Node as PMNode } from '@tiptap/pm/model';

import { NODE_ID_ATTR } from '../utils/nodeIdUtils';
import type { DocumentSection } from '../utils/sectionDetector';

/**
 * Style properties retained in `style="…"` attributes. Everything else is
 * stripped (TipTap rendering may emit decorative styles we don't want the
 * model to see or echo back).
 */
const KEEP_STYLE_PROPS = new Set([
  'text-align',
  'color',
  'font-family',
  'background-color',
]);

/**
 * `data-*` attributes retained regardless of element. Indent's data-indent
 * is schema-meaningful (the extension parses it back). data-synk-id is the
 * agent's node addressing. data-section is the existing business identifier.
 */
const KEEP_DATA_ATTRS = new Set(['data-synk-id', 'data-indent', 'data-section']);

/**
 * Per-tag attribute allowlist (in addition to the global data-* allowlist).
 */
const TAG_ATTR_ALLOWLIST: Record<string, ReadonlySet<string>> = {
  a: new Set(['href']),
  td: new Set(['colspan', 'rowspan']),
  th: new Set(['colspan', 'rowspan', 'scope']),
  code: new Set(['class']), // class filtered to `language-*` only by sanitizeElement
};

/**
 * Serialize a single section's contents to ID-annotated HTML, skipping the
 * section's own heading (mirrors `serializeSection` in contentSerializer.ts).
 */
export function serializeSection(doc: PMNode, section: DocumentSection): string {
  const serializer = DOMSerializer.fromSchema(doc.type.schema);
  const container = document.createElement('div');

  doc.nodesBetween(section.startPos, section.endPos, (node, pos) => {
    if (node.type.name === 'doc') return true;
    const parent = doc.resolve(pos).parent;
    if (parent.type.name !== 'doc') return false;

    // Skip the section's own heading (it's already in section.title metadata).
    if (
      node.type.name === 'heading' &&
      section.headingSynkId !== null &&
      node.attrs[NODE_ID_ATTR] === section.headingSynkId
    ) {
      return false;
    }

    const dom = serializer.serializeNode(node);
    container.appendChild(dom);
    return false; // top-level only; serializeNode handles children
  });

  cleanTree(container);
  return container.innerHTML;
}

/**
 * Serialize an arbitrary [from, to] range. Used by the round-trip test harness
 * and any future caller that wants a non-section slice.
 */
export function serializeRange(doc: PMNode, from: number, to: number): string {
  const slice = doc.slice(from, to);
  const serializer = DOMSerializer.fromSchema(doc.type.schema);
  const container = document.createElement('div');
  container.appendChild(serializer.serializeFragment(slice.content));
  cleanTree(container);
  return container.innerHTML;
}

/**
 * Serialize the entire document to ID-annotated HTML. Used by the round-trip
 * test harness and by callers that want the whole doc (not section-scoped).
 */
export function serializeDoc(doc: PMNode): string {
  return serializeRange(doc, 0, doc.content.size);
}

/**
 * Serialize just the inline content of a single block node (no outer wrapper).
 * Used by inverseOps when capturing cell contents for revert — the captured
 * string is later fed back into `applySingleOp` via the same HTML parser, so
 * the round-trip is the same primitive used everywhere else.
 */
export function serializeInlineHtml(node: PMNode): string {
  const serializer = DOMSerializer.fromSchema(node.type.schema);
  const fragment = serializer.serializeFragment(node.content);
  const container = document.createElement('div');
  container.appendChild(fragment);
  cleanTree(container);
  return container.innerHTML;
}

/**
 * Strip non-schema-meaningful attrs, unwrap suggestion/comment marks, drop
 * decorative whitespace. The output is a compact HTML string.
 */
function cleanTree(root: Element): void {
  unwrapSuggestionMarks(root);
  sanitizeAttributes(root);
  collapseDecorativeWhitespace(root);
}

/**
 * Suggestion-mode and inline-comment marks are editor chrome. The agent reads
 * suggestion + comment state from the annotations payload returned alongside
 * the content. Unwrapping here keeps the underlying doc text intact while
 * removing the visualisation wrapper.
 */
function unwrapSuggestionMarks(root: Element): void {
  const toUnwrap: Element[] = [];

  function walk(node: Element): void {
    for (const child of Array.from(node.children)) walk(child);
    if (shouldUnwrap(node)) toUnwrap.push(node);
  }
  walk(root);

  for (const el of toUnwrap) unwrap(el);
}

function shouldUnwrap(el: Element): boolean {
  const tag = el.tagName.toLowerCase();
  if (tag === 'ins' || tag === 'del') return true;
  if (tag === 'span' && el.getAttribute('data-type') === 'modification') return true;
  if (tag === 'span' && el.hasAttribute('data-comment-id')) return true;
  return false;
}

function unwrap(el: Element): void {
  const parent = el.parentNode;
  if (!parent) return;
  while (el.firstChild) parent.insertBefore(el.firstChild, el);
  parent.removeChild(el);
}

function sanitizeAttributes(root: Element): void {
  for (const el of Array.from(root.querySelectorAll('*'))) {
    sanitizeElement(el);
  }
}

function sanitizeElement(el: Element): void {
  const tag = el.tagName.toLowerCase();
  const tagAllowlist = TAG_ATTR_ALLOWLIST[tag];

  const toRemove: string[] = [];
  for (const attr of Array.from(el.attributes)) {
    const name = attr.name.toLowerCase();
    if (KEEP_DATA_ATTRS.has(name)) continue;
    if (name === 'style' || name === 'class') continue; // handled below
    if (tagAllowlist?.has(name)) continue;
    toRemove.push(attr.name);
  }
  for (const name of toRemove) el.removeAttribute(name);

  const style = el.getAttribute('style');
  if (style !== null) {
    const filtered = filterStyle(style);
    if (filtered) el.setAttribute('style', filtered);
    else el.removeAttribute('style');
  }

  const cls = el.getAttribute('class');
  if (cls !== null) {
    if (tag === 'code') {
      const langClass = cls
        .split(/\s+/)
        .find((c) => c.startsWith('language-'));
      if (langClass) el.setAttribute('class', langClass);
      else el.removeAttribute('class');
    } else {
      el.removeAttribute('class');
    }
  }
}

function filterStyle(style: string): string {
  const kept: string[] = [];
  for (const prop of style.split(';')) {
    const trimmed = prop.trim();
    if (!trimmed) continue;
    const colon = trimmed.indexOf(':');
    if (colon < 0) continue;
    const name = trimmed.slice(0, colon).trim().toLowerCase();
    const value = trimmed.slice(colon + 1).trim();
    if (KEEP_STYLE_PROPS.has(name)) {
      kept.push(`${name}:${value}`);
    }
    // margin-left is dropped — indent extension also emits data-indent which
    // we keep, so the schema attr is preserved either way.
  }
  return kept.join(';');
}

/**
 * Remove text nodes that consist only of whitespace and sit between block-level
 * children of a block container (e.g. the newlines TipTap's renderer inserts
 * between `<tr>` elements). Decorative; not part of the doc.
 */
function collapseDecorativeWhitespace(root: Element): void {
  const blockContainers = new Set([
    'div',
    'ul',
    'ol',
    'table',
    'thead',
    'tbody',
    'tr',
    'blockquote',
  ]);

  const walker = root.ownerDocument!.createTreeWalker(
    root,
    NodeFilter.SHOW_TEXT,
  );
  const toRemove: Node[] = [];
  let node: Node | null;
  while ((node = walker.nextNode())) {
    if (!node.nodeValue || !/^\s*$/.test(node.nodeValue)) continue;
    const parent = node.parentNode as Element | null;
    if (!parent) continue;
    if (blockContainers.has(parent.tagName.toLowerCase())) {
      toRemove.push(node);
    }
  }
  for (const n of toRemove) n.parentNode?.removeChild(n);
}
