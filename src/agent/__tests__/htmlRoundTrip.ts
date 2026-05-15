/**
 * Round-trip smoke harness for the HTML serializer + parser.
 *
 * No test framework is configured in this repo, so this file exposes a plain
 * function you can invoke from the browser dev console while the dev server
 * is running:
 *
 *   ```js
 *   const { runHtmlRoundTripSmoke } = await import(
 *     '/features/legal/editor/agent/__tests__/htmlRoundTrip'
 *   );
 *   runHtmlRoundTripSmoke(editor.state.schema);
 *   ```
 *
 * Each fixture is a PM JSON document. We build the doc, serialize to HTML,
 * parse the HTML back, and assert deep PM-node equality. Failures are
 * collected and returned (with the first diff) so the caller can render them.
 *
 * Token-cost sanity: we also surface `htmlChars / approxMarkdownChars` per
 * fixture so the 2-3× ceiling can be eyeballed in dev before the flag flips.
 */

import { Schema, type Node as PMNode } from '@tiptap/pm/model';

import { serializeDoc } from '../htmlSerializer';
import { parseBlockHtml } from '../htmlParser';

interface Fixture {
  name: string;
  /** PM JSON the schema can build into a Node. */
  json: Record<string, unknown>;
  /** Optional: approximate token count of the equivalent markdown form, for ratio reporting. */
  markdownChars?: number;
}

interface FixtureResult {
  name: string;
  ok: boolean;
  htmlChars: number;
  ratio: number | null;
  diff?: string;
  html?: string;
}

interface SmokeResult {
  passed: number;
  failed: number;
  results: FixtureResult[];
}

/**
 * Hand-built fixtures covering every schema feature the agent might touch.
 * Coverage targets the gaps in §18 of the agent-SDK design that the HTML
 * representation is meant to close.
 */
export const fixtures: Fixture[] = [
  {
    name: 'plain paragraph with bold + italic + underline',
    markdownChars: 50,
    json: {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { synkId: 'p:aaaa' },
          content: [
            { type: 'text', text: 'Plain ' },
            { type: 'text', marks: [{ type: 'bold' }], text: 'bold' },
            { type: 'text', text: ' and ' },
            { type: 'text', marks: [{ type: 'italic' }], text: 'italic' },
            { type: 'text', text: ' and ' },
            { type: 'text', marks: [{ type: 'underline' }], text: 'underline' },
            { type: 'text', text: '.' },
          ],
        },
      ],
    },
  },

  {
    name: 'inline marks: strike + code (§18.1 gap)',
    markdownChars: 30,
    json: {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { synkId: 'p:bbbb' },
          content: [
            { type: 'text', marks: [{ type: 'strike' }], text: 'struck' },
            { type: 'text', text: ' and ' },
            { type: 'text', marks: [{ type: 'code' }], text: 'inline code' },
            { type: 'text', text: '.' },
          ],
        },
      ],
    },
  },

  {
    name: 'inline marks: color + font-family + highlight (§18.1 gap)',
    markdownChars: 30,
    json: {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { synkId: 'p:cccc' },
          content: [
            {
              type: 'text',
              marks: [{ type: 'textStyle', attrs: { color: '#ff0000', fontFamily: null } }],
              text: 'red',
            },
            { type: 'text', text: ' ' },
            {
              type: 'text',
              marks: [
                { type: 'textStyle', attrs: { color: null, fontFamily: "'Times New Roman', serif" } },
              ],
              text: 'serif',
            },
            { type: 'text', text: ' ' },
            {
              type: 'text',
              marks: [{ type: 'highlight', attrs: { color: '#ffeb3b' } }],
              text: 'highlighted',
            },
            { type: 'text', text: '.' },
          ],
        },
      ],
    },
  },

  {
    name: 'heading with text-align center (§18.2 gap)',
    markdownChars: 25,
    json: {
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { synkId: 'p:dddd', level: 2, textAlign: 'center' },
          content: [{ type: 'text', text: 'Centered heading' }],
        },
      ],
    },
  },

  {
    name: 'paragraph with data-indent (§18.2 gap)',
    markdownChars: 25,
    json: {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { synkId: 'p:eeee', indent: 2 },
          content: [{ type: 'text', text: 'Indented twice.' }],
        },
      ],
    },
  },

  {
    name: 'blockquote + horizontal rule + code block (§18.5 gap)',
    markdownChars: 60,
    json: {
      type: 'doc',
      content: [
        {
          type: 'blockquote',
          content: [
            {
              type: 'paragraph',
              attrs: { synkId: 'p:ffff' },
              content: [{ type: 'text', text: 'Quoted line.' }],
            },
          ],
        },
        { type: 'horizontalRule' },
        {
          type: 'codeBlock',
          attrs: { language: 'typescript' },
          content: [{ type: 'text', text: 'const x = 1;' }],
        },
      ],
    },
  },

  {
    name: 'bulleted list with two items',
    markdownChars: 35,
    json: {
      type: 'doc',
      content: [
        {
          type: 'bulletList',
          content: [
            {
              type: 'listItem',
              attrs: { synkId: 'p:1111' },
              content: [
                {
                  type: 'paragraph',
                  attrs: { synkId: 'p:1112' },
                  content: [{ type: 'text', text: 'first' }],
                },
              ],
            },
            {
              type: 'listItem',
              attrs: { synkId: 'p:2222' },
              content: [
                {
                  type: 'paragraph',
                  attrs: { synkId: 'p:2223' },
                  content: [{ type: 'text', text: 'second' }],
                },
              ],
            },
          ],
        },
      ],
    },
  },

  {
    name: 'ordered list with three items',
    markdownChars: 40,
    json: {
      type: 'doc',
      content: [
        {
          type: 'orderedList',
          attrs: { start: 1 },
          content: [
            {
              type: 'listItem',
              attrs: { synkId: 'p:3331' },
              content: [
                { type: 'paragraph', attrs: { synkId: 'p:3332' }, content: [{ type: 'text', text: 'one' }] },
              ],
            },
            {
              type: 'listItem',
              attrs: { synkId: 'p:3341' },
              content: [
                { type: 'paragraph', attrs: { synkId: 'p:3342' }, content: [{ type: 'text', text: 'two' }] },
              ],
            },
            {
              type: 'listItem',
              attrs: { synkId: 'p:3351' },
              content: [
                { type: 'paragraph', attrs: { synkId: 'p:3352' }, content: [{ type: 'text', text: 'three' }] },
              ],
            },
          ],
        },
      ],
    },
  },

  {
    name: 'table with header + data row',
    markdownChars: 60,
    json: {
      type: 'doc',
      content: [
        {
          type: 'table',
          attrs: { synkId: 't:4444' },
          content: [
            {
              type: 'tableRow',
              content: [
                {
                  type: 'tableHeader',
                  attrs: { synkId: 'c:4441' },
                  content: [
                    { type: 'paragraph', content: [{ type: 'text', text: 'Name' }] },
                  ],
                },
                {
                  type: 'tableHeader',
                  attrs: { synkId: 'c:4442' },
                  content: [
                    { type: 'paragraph', content: [{ type: 'text', text: 'Role' }] },
                  ],
                },
              ],
            },
            {
              type: 'tableRow',
              content: [
                {
                  type: 'tableCell',
                  attrs: { synkId: 'c:4443' },
                  content: [
                    { type: 'paragraph', content: [{ type: 'text', text: 'Alice' }] },
                  ],
                },
                {
                  type: 'tableCell',
                  attrs: { synkId: 'c:4444' },
                  content: [
                    { type: 'paragraph', content: [{ type: 'text', text: 'Engineer' }] },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  },

  {
    name: 'table with rowspan (§18.4 gap)',
    markdownChars: 50,
    json: {
      type: 'doc',
      content: [
        {
          type: 'table',
          attrs: { synkId: 't:5555' },
          content: [
            {
              type: 'tableRow',
              content: [
                {
                  type: 'tableHeader',
                  attrs: { synkId: 'c:5551', rowspan: 2, colspan: 1 },
                  content: [
                    { type: 'paragraph', content: [{ type: 'text', text: 'Merged' }] },
                  ],
                },
                {
                  type: 'tableHeader',
                  attrs: { synkId: 'c:5552', rowspan: 1, colspan: 1 },
                  content: [
                    { type: 'paragraph', content: [{ type: 'text', text: 'A' }] },
                  ],
                },
              ],
            },
            {
              type: 'tableRow',
              content: [
                {
                  type: 'tableCell',
                  attrs: { synkId: 'c:5553', rowspan: 1, colspan: 1 },
                  content: [
                    { type: 'paragraph', content: [{ type: 'text', text: 'B' }] },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  },
];

/**
 * Run all fixtures through the round-trip. Pass in a Schema (typically
 * `editor.state.schema`). Returns a result summary callers can render.
 */
export function runHtmlRoundTripSmoke(schema: Schema): SmokeResult {
  const results: FixtureResult[] = [];
  let passed = 0;
  let failed = 0;

  for (const fixture of fixtures) {
    const result = runOne(schema, fixture);
    results.push(result);
    if (result.ok) passed++;
    else failed++;
  }

  return { passed, failed, results };
}

function runOne(schema: Schema, fixture: Fixture): FixtureResult {
  let doc: PMNode;
  try {
    doc = schema.nodeFromJSON(fixture.json);
  } catch (err) {
    return {
      name: fixture.name,
      ok: false,
      htmlChars: 0,
      ratio: null,
      diff: `fixture build failed: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  let html: string;
  try {
    html = serializeDoc(doc);
  } catch (err) {
    return {
      name: fixture.name,
      ok: false,
      htmlChars: 0,
      ratio: null,
      diff: `serialize failed: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  let parsed: PMNode[];
  try {
    parsed = parseBlockHtml(html, schema);
  } catch (err) {
    return {
      name: fixture.name,
      ok: false,
      htmlChars: html.length,
      ratio: null,
      diff: `parse failed: ${err instanceof Error ? err.message : String(err)}`,
      html,
    };
  }

  // Wrap parsed top-level nodes back into a doc for equality comparison.
  let rebuilt: PMNode;
  try {
    rebuilt = schema.nodes.doc.create(null, parsed);
  } catch (err) {
    return {
      name: fixture.name,
      ok: false,
      htmlChars: html.length,
      ratio: null,
      diff: `doc rebuild failed: ${err instanceof Error ? err.message : String(err)}`,
      html,
    };
  }

  const ok = doc.eq(rebuilt);
  const ratio = fixture.markdownChars
    ? html.length / fixture.markdownChars
    : null;

  return {
    name: fixture.name,
    ok,
    htmlChars: html.length,
    ratio,
    html: ok ? undefined : html,
    diff: ok
      ? undefined
      : `node mismatch — expected:\n${JSON.stringify(doc.toJSON(), null, 2)}\ngot:\n${JSON.stringify(rebuilt.toJSON(), null, 2)}`,
  };
}
