import {
  Document,
  Paragraph,
  TextRun,
  HeadingLevel,
  AlignmentType,
  Table,
  TableRow,
  TableCell,
  WidthType,
  BorderStyle,
  Packer,
  convertInchesToTwip,
  LevelFormat,
  PageBreak,
  ExternalHyperlink,
  ImageRun,
  InsertedTextRun,
  DeletedTextRun,
  Comment,
  CommentRangeStart,
  CommentRangeEnd,
  CommentReference,
} from 'docx';
import type { ParagraphChild } from 'docx';
import { diffWords, diffArrays } from 'diff';

/** Comment type used for DOCX export — matches the editor's Comment interface. */
interface DocxExportComment {
  id: string;
  author: { username: string; isAI: boolean };
  text: string;
  replies: Array<{ author: { username: string }; text: string; createdAt: string }>;
  resolved: boolean;
  selectedText: string;
  createdAt: string;
}

/**
 * Map of comment UUID → numeric DOCX comment ID.
 * Built during htmlToDocx when comments are provided, used by extractTextRunsWithComments.
 */
type CommentIdMap = Map<string, number>;

// Better HTML to DOCX conversion with proper formatting
export async function htmlToDocx(
  html: string,
  filename: string = 'document',
  comments?: DocxExportComment[]
): Promise<Blob> {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  const children: (Paragraph | Table)[] = [];

  // Build comment UUID → numeric ID map and comment definitions up front
  const commentIdMap: CommentIdMap = new Map();
  let commentsSection: { children: Array<{ id: number; children: Paragraph[]; author?: string; date?: Date; initials?: string }> } | undefined;

  if (comments && comments.length > 0) {
    const commentDefs: Array<{ id: number; children: Paragraph[]; author?: string; date?: Date; initials?: string }> = [];
    let nextId = 0;

    for (const c of comments) {
      if (!c.text) continue;
      const cid = nextId++;
      commentIdMap.set(c.id, cid);
      const authorName = c.author.isAI ? `AI: ${c.author.username}` : c.author.username;

      commentDefs.push({
        id: cid,
        author: authorName,
        date: c.createdAt ? new Date(c.createdAt) : new Date(),
        initials: c.author.isAI ? 'AI' : authorName.substring(0, 2).toUpperCase(),
        children: [new Paragraph({ children: [new TextRun(c.text)] })],
      });

      for (const reply of c.replies || []) {
        const replyId = nextId++;
        commentDefs.push({
          id: replyId,
          author: reply.author.username,
          date: reply.createdAt ? new Date(reply.createdAt) : new Date(),
          initials: reply.author.username.substring(0, 2).toUpperCase(),
          children: [new Paragraph({ children: [new TextRun(`Reply: ${reply.text}`)] })],
        });
      }
    }

    if (commentDefs.length > 0) {
      commentsSection = { children: commentDefs };
    }
  }

  // Process all top-level elements
  const processNode = (node: Node): (Paragraph | Table)[] => {
    const results: (Paragraph | Table)[] = [];

    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent?.trim();
      if (text) {
        results.push(new Paragraph({ children: [new TextRun(text)] }));
      }
      return results;
    }

    if (node.nodeType !== Node.ELEMENT_NODE) {
      return results;
    }

    const element = node as Element;
    const tagName = element.tagName.toLowerCase();

    const cmap = commentIdMap.size > 0 ? commentIdMap : undefined;

    switch (tagName) {
      case 'h1':
        results.push(createHeading(element, HeadingLevel.HEADING_1, cmap));
        break;
      case 'h2':
        results.push(createHeading(element, HeadingLevel.HEADING_2, cmap));
        break;
      case 'h3':
        results.push(createHeading(element, HeadingLevel.HEADING_3, cmap));
        break;
      case 'h4':
        results.push(createHeading(element, HeadingLevel.HEADING_4, cmap));
        break;
      case 'h5':
        results.push(createHeading(element, HeadingLevel.HEADING_5, cmap));
        break;
      case 'h6':
        results.push(createHeading(element, HeadingLevel.HEADING_6, cmap));
        break;
      case 'p':
        results.push(createParagraph(element, cmap));
        break;
      case 'ul':
        results.push(...createBulletList(element, cmap));
        break;
      case 'ol':
        results.push(...createNumberedList(element, cmap));
        break;
      case 'blockquote':
        results.push(...createBlockquote(element, cmap));
        break;
      case 'table':
        const table = createTable(element);
        if (table) results.push(table);
        break;
      case 'hr':
        results.push(createHorizontalRule());
        break;
      case 'br':
        results.push(new Paragraph({ children: [] }));
        break;
      case 'div':
      case 'section':
      case 'article':
      case 'main':
      case 'body':
        // Process children
        element.childNodes.forEach((child) => {
          results.push(...processNode(child));
        });
        break;
      default:
        // For unknown elements, try to get text content
        const textContent = element.textContent?.trim();
        if (textContent) {
          results.push(new Paragraph({ children: [new TextRun(textContent)] }));
        }
        break;
    }

    return results;
  };

  // Process all child nodes of body
  doc.body.childNodes.forEach((node) => {
    children.push(...processNode(node));
  });

  // Add empty paragraph if no content
  if (children.length === 0) {
    children.push(new Paragraph({ children: [] }));
  }

  const document = new Document({
    ...(commentsSection ? { comments: commentsSection } : {}),
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: convertInchesToTwip(1),
              right: convertInchesToTwip(1),
              bottom: convertInchesToTwip(1),
              left: convertInchesToTwip(1),
            },
          },
        },
        children,
      },
    ],
    numbering: {
      config: [
        {
          reference: 'numbered-list',
          levels: [
            {
              level: 0,
              format: LevelFormat.DECIMAL,
              text: '%1.',
              alignment: AlignmentType.LEFT,
              style: {
                paragraph: {
                  indent: { left: convertInchesToTwip(0.5), hanging: convertInchesToTwip(0.25) },
                },
              },
            },
          ],
        },
        {
          reference: 'bullet-list',
          levels: [
            {
              level: 0,
              format: LevelFormat.BULLET,
              text: '•',
              alignment: AlignmentType.LEFT,
              style: {
                paragraph: {
                  indent: { left: convertInchesToTwip(0.5), hanging: convertInchesToTwip(0.25) },
                },
              },
            },
          ],
        },
      ],
    },
    styles: {
      paragraphStyles: [
        {
          id: 'Normal',
          name: 'Normal',
          run: {
            font: 'Times New Roman',
            size: 24, // 12pt
          },
          paragraph: {
            spacing: {
              after: 200,
              line: 276, // 1.15 line spacing
            },
          },
        },
        {
          id: 'Heading1',
          name: 'Heading 1',
          basedOn: 'Normal',
          next: 'Normal',
          run: {
            font: 'Times New Roman',
            size: 48, // 24pt
            bold: true,
          },
          paragraph: {
            spacing: {
              before: 400,
              after: 200,
            },
          },
        },
        {
          id: 'Heading2',
          name: 'Heading 2',
          basedOn: 'Normal',
          next: 'Normal',
          run: {
            font: 'Times New Roman',
            size: 36, // 18pt
            bold: true,
          },
          paragraph: {
            spacing: {
              before: 300,
              after: 200,
            },
          },
        },
        {
          id: 'Heading3',
          name: 'Heading 3',
          basedOn: 'Normal',
          next: 'Normal',
          run: {
            font: 'Times New Roman',
            size: 28, // 14pt
            bold: true,
          },
          paragraph: {
            spacing: {
              before: 200,
              after: 100,
            },
          },
        },
      ],
    },
  });

  return await Packer.toBlob(document);
}

function getAlignment(element: Element): AlignmentType {
  const style = element.getAttribute('style') || '';
  const className = element.className || '';

  if (style.includes('text-align: center') || style.includes('text-align:center')) {
    return AlignmentType.CENTER;
  }
  if (style.includes('text-align: right') || style.includes('text-align:right')) {
    return AlignmentType.RIGHT;
  }
  if (style.includes('text-align: justify') || style.includes('text-align:justify')) {
    return AlignmentType.JUSTIFIED;
  }
  return AlignmentType.LEFT;
}

/** Convert any CSS color value (hex, rgb, named) to a 6-digit hex string for the docx library. */
function cssColorToHex(color: string): string {
  const c = color.trim();
  // Already hex
  if (c.startsWith('#')) {
    const hex = c.slice(1);
    if (hex.length === 3) return hex.split('').map((ch) => ch + ch).join('');
    if (hex.length === 6) return hex;
    return '000000';
  }
  // rgb(r, g, b) or rgba(r, g, b, a)
  const rgbMatch = c.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
  if (rgbMatch) {
    const r = Number(rgbMatch[1]).toString(16).padStart(2, '0');
    const g = Number(rgbMatch[2]).toString(16).padStart(2, '0');
    const b = Number(rgbMatch[3]).toString(16).padStart(2, '0');
    return `${r}${g}${b}`;
  }
  // Fallback — return black
  return '000000';
}

/**
 * Extract text runs from an HTML element. When a commentIdMap is provided,
 * detects <span data-comment-id="..."> elements (rendered by TipTap for
 * inline comments) and emits CommentRangeStart/End/Reference markers so
 * that Word shows anchored comments.
 */
function extractTextRuns(element: Element, commentIdMap?: CommentIdMap): ParagraphChild[] {
  const runs: ParagraphChild[] = [];

  const processNode = (node: Node, styles: { bold?: boolean; italics?: boolean; underline?: {}; strike?: boolean; color?: string; fontFamily?: string; highlight?: string } = {}): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent || '';
      if (text) {
        runs.push(new TextRun({
          text,
          bold: styles.bold,
          italics: styles.italics,
          underline: styles.underline,
          strike: styles.strike,
          font: styles.fontFamily || 'Times New Roman',
          size: 24, // 12pt
          ...(styles.color ? { color: cssColorToHex(styles.color) } : {}),
        }));
      }
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as Element;
      const tag = el.tagName.toLowerCase();
      const newStyles = { ...styles };

      // Detect comment highlight spans from TipTap HTML output
      if (tag === 'span' && commentIdMap) {
        const uuid = el.getAttribute('data-comment-id');
        if (uuid && commentIdMap.has(uuid)) {
          const numericId = commentIdMap.get(uuid)!;
          runs.push(new CommentRangeStart(numericId));
          el.childNodes.forEach((child) => processNode(child, newStyles));
          runs.push(new CommentRangeEnd(numericId));
          runs.push(new CommentReference(numericId));
          return; // done — children already processed
        }
      }

      // Track changes: <del> → DeletedTextRun, <ins> → InsertedTextRun
      if (tag === 'del') {
        const text = el.textContent || '';
        if (text) {
          runs.push(new DeletedTextRun({
            text,
            bold: styles.bold,
            italics: styles.italics,
            font: 'Times New Roman',
            size: 24,
            id: Math.floor(Math.random() * 100000),
            author: 'Version Comparison',
            date: new Date().toISOString(),
          }));
        }
        return; // don't process children — we took the full textContent
      }
      if (tag === 'ins') {
        const text = el.textContent || '';
        if (text) {
          runs.push(new InsertedTextRun({
            text,
            bold: styles.bold,
            italics: styles.italics,
            font: 'Times New Roman',
            size: 24,
            id: Math.floor(Math.random() * 100000),
            author: 'Version Comparison',
            date: new Date().toISOString(),
          }));
        }
        return;
      }

      // Handle styled spans (color, font) — from TipTap textStyle marks
      if (tag === 'span') {
        const style = el.getAttribute('style') || '';
        const colorMatch = style.match(/color:\s*([^;]+)/);
        const fontMatch = style.match(/font-family:\s*([^;]+)/);
        if (colorMatch || fontMatch) {
          const spanStyles = { ...styles } as any;
          if (colorMatch) spanStyles.color = colorMatch[1].trim();
          if (fontMatch) spanStyles.fontFamily = fontMatch[1].trim().replace(/['"]/g, '');
          el.childNodes.forEach((child) => processNode(child, spanStyles));
          return;
        }
      }

      if (tag === 'strong' || tag === 'b') {
        newStyles.bold = true;
      }
      if (tag === 'em' || tag === 'i') {
        newStyles.italics = true;
      }
      if (tag === 'u') {
        newStyles.underline = {};
      }
      if (tag === 's' || tag === 'strike') {
        newStyles.strike = true;
      }
      if (tag === 'br') {
        runs.push(new TextRun({ break: 1 }));
        return;
      }

      el.childNodes.forEach((child) => processNode(child, newStyles));
    }
  };

  element.childNodes.forEach((child) => processNode(child));

  return runs;
}

function createHeading(element: Element, level: typeof HeadingLevel[keyof typeof HeadingLevel], commentIdMap?: CommentIdMap): Paragraph {
  return new Paragraph({
    heading: level,
    alignment: getAlignment(element),
    indent: getIndent(element),
    children: extractTextRuns(element, commentIdMap),
  });
}

function getIndent(element: Element): { left?: number } | undefined {
  // Check data-indent attribute (from TipTap Indent extension)
  const dataIndent = element.getAttribute('data-indent');
  if (dataIndent) {
    const level = parseInt(dataIndent, 10);
    if (level > 0) return { left: convertInchesToTwip(0.5 * level) };
  }

  // Fallback: parse margin-left from inline style
  const style = element.getAttribute('style') || '';
  const match = style.match(/margin-left:\s*(\d+(?:\.\d+)?)px/);
  if (match) {
    const px = parseFloat(match[1]);
    // Convert px to twips: 1px ≈ 15 twips
    if (px > 0) return { left: Math.round(px * 15) };
  }

  return undefined;
}

function createParagraph(element: Element, commentIdMap?: CommentIdMap): Paragraph {
  return new Paragraph({
    alignment: getAlignment(element),
    indent: getIndent(element),
    children: extractTextRuns(element, commentIdMap),
    spacing: {
      after: 200,
    },
  });
}

function createBulletList(element: Element, commentIdMap?: CommentIdMap): Paragraph[] {
  const items: Paragraph[] = [];
  element.querySelectorAll(':scope > li').forEach((li) => {
    items.push(new Paragraph({
      numbering: {
        reference: 'bullet-list',
        level: 0,
      },
      children: extractTextRuns(li, commentIdMap),
    }));
  });
  return items;
}

function createNumberedList(element: Element, commentIdMap?: CommentIdMap): Paragraph[] {
  const items: Paragraph[] = [];
  element.querySelectorAll(':scope > li').forEach((li) => {
    items.push(new Paragraph({
      numbering: {
        reference: 'numbered-list',
        level: 0,
      },
      children: extractTextRuns(li, commentIdMap),
    }));
  });
  return items;
}

function createBlockquote(element: Element, commentIdMap?: CommentIdMap): Paragraph[] {
  const paragraphs: Paragraph[] = [];
  const pElements = element.querySelectorAll('p');

  if (pElements.length > 0) {
    pElements.forEach((p) => {
      paragraphs.push(new Paragraph({
        indent: {
          left: convertInchesToTwip(0.5),
        },
        border: {
          left: {
            style: BorderStyle.SINGLE,
            size: 12,
            color: '999999',
          },
        },
        children: extractTextRuns(p, commentIdMap),
      }));
    });
  } else {
    paragraphs.push(new Paragraph({
      indent: {
        left: convertInchesToTwip(0.5),
      },
      border: {
        left: {
          style: BorderStyle.SINGLE,
          size: 12,
          color: '999999',
        },
      },
      children: extractTextRuns(element, commentIdMap),
    }));
  }

  return paragraphs;
}

function createTable(element: Element): Table | null {
  const rows: TableRow[] = [];

  // ── Step 1: Determine column count and widths ──
  // Try <colgroup><col> first (TipTap editor HTML), then fall back to
  // first-row cell count. Page width ≈ 9360 twips (6.5" at 1440 twips/inch).
  const PAGE_WIDTH_TWIPS = 9360;
  const columnWidths: number[] = [];

  const cols = element.querySelectorAll('colgroup > col');
  if (cols.length > 0) {
    cols.forEach((col) => {
      const w = col.getAttribute('width');
      // TipTap col width is in px; convert to twips (1px ≈ 15 twips)
      columnWidths.push(w ? Math.round(Number(w) * 15) : 0);
    });
  }

  // If colgroup didn't give us widths, detect from first row's cells
  if (columnWidths.length === 0) {
    const firstRow = element.querySelector('tr');
    if (firstRow) {
      const firstCells = firstRow.querySelectorAll('td, th');
      firstCells.forEach((cell) => {
        const cw = cell.getAttribute('colwidth') || cell.getAttribute('data-colwidth');
        const parsed = cw ? Number(cw.replace(/[[\]]/g, '')) : 0;
        columnWidths.push(parsed > 0 ? Math.round(parsed * 15) : 0);
      });
    }
  }

  // Fill any zero-width columns with equal share of remaining space
  const totalExplicit = columnWidths.reduce((sum, w) => sum + w, 0);
  const zeroCount = columnWidths.filter((w) => w === 0).length;
  const colCount = columnWidths.length || 1;
  const fallbackWidth = zeroCount > 0
    ? Math.round((PAGE_WIDTH_TWIPS - totalExplicit + zeroCount * 0) / (zeroCount || 1))
    : 0;
  for (let i = 0; i < columnWidths.length; i++) {
    if (columnWidths[i] === 0) columnWidths[i] = fallbackWidth;
  }

  // If we still have nothing, default to 2 equal columns
  if (columnWidths.length === 0) {
    columnWidths.push(PAGE_WIDTH_TWIPS / 2, PAGE_WIDTH_TWIPS / 2);
  }

  // ── Step 2: Build rows ──
  element.querySelectorAll('tr').forEach((tr) => {
    const cells: TableCell[] = [];

    tr.querySelectorAll('td, th').forEach((cell) => {
      const isHeader = cell.tagName.toLowerCase() === 'th';
      const colspanRaw = cell.getAttribute('colspan');
      const colspan = colspanRaw ? Number(colspanRaw) : undefined;

      cells.push(new TableCell({
        children: [
          new Paragraph({ children: extractTextRuns(cell) }),
        ],
        ...(colspan && colspan > 1 ? { columnSpan: colspan } : {}),
        shading: isHeader ? { fill: 'E7E6E6' } : undefined,
        borders: {
          top: { style: BorderStyle.SINGLE, size: 1, color: 'CCCCCC' },
          bottom: { style: BorderStyle.SINGLE, size: 1, color: 'CCCCCC' },
          left: { style: BorderStyle.SINGLE, size: 1, color: 'CCCCCC' },
          right: { style: BorderStyle.SINGLE, size: 1, color: 'CCCCCC' },
        },
        margins: { top: 50, bottom: 50, left: 100, right: 100 },
      }));
    });

    if (cells.length > 0) {
      rows.push(new TableRow({ children: cells }));
    }
  });

  if (rows.length === 0) return null;

  return new Table({
    rows,
    width: { size: PAGE_WIDTH_TWIPS, type: WidthType.DXA },
    columnWidths,
  });
}

function createHorizontalRule(): Paragraph {
  return new Paragraph({
    border: {
      bottom: {
        style: BorderStyle.SINGLE,
        size: 6,
        color: 'AAAAAA',
      },
    },
    spacing: {
      before: 200,
      after: 200,
    },
    children: [],
  });
}

export async function downloadDocx(html: string, filename: string = 'document', comments?: DocxExportComment[]): Promise<void> {
  const blob = await htmlToDocx(html, filename, comments);

  // Download using native browser API
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${filename}.docx`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

// ─── Formatted Redline DOCX ───────────────────────────────────────────────
// Walks TipTap JSON to extract "formatted blocks" (paragraph, heading, list item,
// etc.), diffs by text content, then builds DOCX paragraphs that preserve the
// original document formatting while showing changes as tracked changes.

interface FormattedBlock {
  type: 'paragraph' | 'heading' | 'bulletItem' | 'numberedItem' | 'blockquote' | 'codeBlock';
  text: string;
  attrs?: Record<string, unknown>; // e.g. { level: 2 } for heading
  marks?: Array<{ bold?: boolean; italic?: boolean; underline?: boolean }>; // simplified
}

/** Walk TipTap JSON and extract an ordered list of formatted blocks. */
function extractFormattedBlocks(json: Record<string, unknown>): FormattedBlock[] {
  const blocks: FormattedBlock[] = [];

  function textOf(node: any): string {
    if (node.type === 'text') return node.text || '';
    if (!node.content) return '';
    return node.content.map(textOf).join('');
  }

  function walk(node: any, listContext?: 'bullet' | 'numbered'): void {
    if (!node) return;
    switch (node.type) {
      case 'doc':
        (node.content || []).forEach((c: any) => walk(c));
        break;
      case 'heading':
        blocks.push({ type: 'heading', text: textOf(node), attrs: node.attrs });
        break;
      case 'paragraph':
        if (listContext) {
          blocks.push({ type: listContext === 'bullet' ? 'bulletItem' : 'numberedItem', text: textOf(node) });
        } else {
          blocks.push({ type: 'paragraph', text: textOf(node) });
        }
        break;
      case 'bulletList':
        (node.content || []).forEach((c: any) => walk(c, 'bullet'));
        break;
      case 'orderedList':
        (node.content || []).forEach((c: any) => walk(c, 'numbered'));
        break;
      case 'listItem':
      case 'list_item':
        (node.content || []).forEach((c: any) => walk(c, listContext));
        break;
      case 'blockquote':
        blocks.push({ type: 'blockquote', text: textOf(node) });
        break;
      case 'codeBlock':
      case 'code_block':
        blocks.push({ type: 'codeBlock', text: textOf(node) });
        break;
      case 'table':
        // Flatten table cells into paragraphs (tables are hard to diff structurally)
        (node.content || []).forEach((row: any) => {
          (row.content || []).forEach((cell: any) => {
            blocks.push({ type: 'paragraph', text: textOf(cell) });
          });
        });
        break;
      case 'horizontalRule':
      case 'horizontal_rule':
        blocks.push({ type: 'paragraph', text: '───' });
        break;
      default:
        if (node.content) (node.content || []).forEach((c: any) => walk(c, listContext));
        break;
    }
  }

  walk(json);
  return blocks;
}

/** Map a heading level number to the docx HeadingLevel constant. */
function headingLevelFor(level: number): (typeof HeadingLevel)[keyof typeof HeadingLevel] {
  switch (level) {
    case 1: return HeadingLevel.HEADING_1;
    case 2: return HeadingLevel.HEADING_2;
    case 3: return HeadingLevel.HEADING_3;
    case 4: return HeadingLevel.HEADING_4;
    case 5: return HeadingLevel.HEADING_5;
    case 6: return HeadingLevel.HEADING_6;
    default: return HeadingLevel.HEADING_1;
  }
}

/**
 * Build a DOCX Paragraph from a FormattedBlock. Text is rendered as either
 * normal TextRun, InsertedTextRun, or DeletedTextRun depending on changeType.
 * For 'changed' blocks, wordSegments provides a word-level diff.
 */
function blockToParagraph(
  block: FormattedBlock,
  changeType: 'unchanged' | 'added' | 'removed' | 'changed',
  changeId: { value: number },
  wordSegments?: Array<{ type: 'added' | 'removed' | 'unchanged'; value: string }>
): Paragraph {
  const children: ParagraphChild[] = [];
  const date = new Date().toISOString();

  if (changeType === 'changed' && wordSegments) {
    for (const seg of wordSegments) {
      if (!seg.value) continue;
      if (seg.type === 'unchanged') {
        children.push(new TextRun({ text: seg.value, font: 'Times New Roman', size: 24 }));
      } else if (seg.type === 'added') {
        children.push(new InsertedTextRun({ text: seg.value, id: changeId.value++, author: 'Version Comparison', date }));
      } else if (seg.type === 'removed') {
        children.push(new DeletedTextRun({ text: seg.value, id: changeId.value++, author: 'Version Comparison', date }));
      }
    }
  } else if (changeType === 'added') {
    children.push(new InsertedTextRun({ text: block.text || ' ', id: changeId.value++, author: 'Version Comparison', date }));
  } else if (changeType === 'removed') {
    children.push(new DeletedTextRun({ text: block.text || ' ', id: changeId.value++, author: 'Version Comparison', date }));
  } else {
    children.push(new TextRun({ text: block.text || '', font: 'Times New Roman', size: 24 }));
  }

  const opts: any = { children, spacing: { after: 200 } };

  switch (block.type) {
    case 'heading':
      opts.heading = headingLevelFor(Number(block.attrs?.level) || 1);
      break;
    case 'bulletItem':
      opts.numbering = { reference: 'bullet-list', level: 0 };
      break;
    case 'numberedItem':
      opts.numbering = { reference: 'numbered-list', level: 0 };
      break;
    case 'blockquote':
      opts.indent = { left: convertInchesToTwip(0.5) };
      opts.border = { left: { style: BorderStyle.SINGLE, size: 12, color: '999999' } };
      break;
    case 'codeBlock':
      opts.indent = { left: convertInchesToTwip(0.25) };
      break;
  }

  return new Paragraph(opts);
}

/**
 * Generate a formatted redline DOCX from two TipTap JSON documents.
 * Preserves headings, lists, blockquotes, and other structure while
 * showing text changes as Word tracked changes (InsertedTextRun/DeletedTextRun).
 */
export async function formattedRedlineToDocx(
  oldJson: Record<string, unknown>,
  newJson: Record<string, unknown>,
  filename: string = 'redline'
): Promise<Blob> {
  const oldBlocks = extractFormattedBlocks(oldJson);
  const newBlocks = extractFormattedBlocks(newJson);

  // Use a simple LCS-like diff on block text to match blocks
  // We use the 'diff' library's diffArrays for block-level matching
  const oldTexts = oldBlocks.map((b) => b.text);
  const newTexts = newBlocks.map((b) => b.text);
  const blockDiff = diffArrays(oldTexts, newTexts);

  const paragraphs: Paragraph[] = [];
  const changeId = { value: 1 };
  let oldIdx = 0;
  let newIdx = 0;

  for (const change of blockDiff) {
    const count = change.value.length;

    if (!change.added && !change.removed) {
      // Unchanged blocks — use the new version's formatting
      for (let i = 0; i < count; i++) {
        paragraphs.push(blockToParagraph(newBlocks[newIdx + i], 'unchanged', changeId));
      }
      oldIdx += count;
      newIdx += count;
    } else if (change.removed && !change.added) {
      // Removed blocks
      for (let i = 0; i < count; i++) {
        paragraphs.push(blockToParagraph(oldBlocks[oldIdx + i], 'removed', changeId));
      }
      oldIdx += count;
    } else if (change.added && !change.removed) {
      // Added blocks
      for (let i = 0; i < count; i++) {
        paragraphs.push(blockToParagraph(newBlocks[newIdx + i], 'added', changeId));
      }
      newIdx += count;
    }
  }

  // Post-process: look for adjacent removed+added blocks with similar length
  // and merge them into word-level diffs (more readable redline)
  const merged: Paragraph[] = [];
  let i = 0;
  // We already built paragraphs above; for a better redline, let's rebuild with pairing.
  // Actually, diffArrays already handles this well. But for paired changes
  // (a block was edited, not removed+re-added), we need to detect adjacent
  // removed/added runs in blockDiff and produce word-level diffs.

  // Rebuild with word-level pairing for adjacent removed+added
  const finalParagraphs: Paragraph[] = [];
  const changeId2 = { value: 1 };
  oldIdx = 0;
  newIdx = 0;

  for (let ci = 0; ci < blockDiff.length; ci++) {
    const change = blockDiff[ci];
    const count = change.value.length;

    if (!change.added && !change.removed) {
      for (let j = 0; j < count; j++) {
        finalParagraphs.push(blockToParagraph(newBlocks[newIdx + j], 'unchanged', changeId2));
      }
      oldIdx += count;
      newIdx += count;
    } else if (change.removed) {
      // Check if the next change is 'added' — if so, pair them for word diff
      const nextChange = blockDiff[ci + 1];
      if (nextChange && nextChange.added) {
        const removedCount = count;
        const addedCount = nextChange.value.length;
        const pairCount = Math.min(removedCount, addedCount);

        // Paired: word-level diff for each pair
        for (let j = 0; j < pairCount; j++) {
          const oldBlock = oldBlocks[oldIdx + j];
          const newBlock = newBlocks[newIdx + j];
          const wordDiff = diffWords(oldBlock.text, newBlock.text);
          const segments = wordDiff.map((w) => ({
            type: (w.added ? 'added' : w.removed ? 'removed' : 'unchanged') as 'added' | 'removed' | 'unchanged',
            value: w.value,
          }));
          finalParagraphs.push(blockToParagraph(newBlock, 'changed', changeId2, segments));
        }

        // Remaining unpaired removed
        for (let j = pairCount; j < removedCount; j++) {
          finalParagraphs.push(blockToParagraph(oldBlocks[oldIdx + j], 'removed', changeId2));
        }
        // Remaining unpaired added
        for (let j = pairCount; j < addedCount; j++) {
          finalParagraphs.push(blockToParagraph(newBlocks[newIdx + j], 'added', changeId2));
        }

        oldIdx += removedCount;
        newIdx += addedCount;
        ci++; // skip the next (added) change — we consumed it
      } else {
        // Pure removal
        for (let j = 0; j < count; j++) {
          finalParagraphs.push(blockToParagraph(oldBlocks[oldIdx + j], 'removed', changeId2));
        }
        oldIdx += count;
      }
    } else if (change.added) {
      // Pure addition (not preceded by removal — already handled above)
      for (let j = 0; j < count; j++) {
        finalParagraphs.push(blockToParagraph(newBlocks[newIdx + j], 'added', changeId2));
      }
      newIdx += count;
    }
  }

  const document = new Document({
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: convertInchesToTwip(1),
              right: convertInchesToTwip(1),
              bottom: convertInchesToTwip(1),
              left: convertInchesToTwip(1),
            },
          },
        },
        children: finalParagraphs,
      },
    ],
    numbering: {
      config: [
        {
          reference: 'numbered-list',
          levels: [{ level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: convertInchesToTwip(0.5), hanging: convertInchesToTwip(0.25) } } } }],
        },
        {
          reference: 'bullet-list',
          levels: [{ level: 0, format: LevelFormat.BULLET, text: '\u2022', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: convertInchesToTwip(0.5), hanging: convertInchesToTwip(0.25) } } } }],
        },
      ],
    },
    styles: {
      paragraphStyles: [
        { id: 'Normal', name: 'Normal', run: { font: 'Times New Roman', size: 24 }, paragraph: { spacing: { after: 200, line: 276 } } },
        { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', run: { font: 'Times New Roman', size: 48, bold: true }, paragraph: { spacing: { before: 400, after: 200 } } },
        { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', run: { font: 'Times New Roman', size: 36, bold: true }, paragraph: { spacing: { before: 300, after: 200 } } },
        { id: 'Heading3', name: 'Heading 3', basedOn: 'Normal', next: 'Normal', run: { font: 'Times New Roman', size: 28, bold: true }, paragraph: { spacing: { before: 200, after: 100 } } },
      ],
    },
  });

  return await Packer.toBlob(document);
}

/**
 * Download a redline DOCX from pre-built redline HTML (containing <ins>/<del> tags).
 * The HTML is fed to htmlToDocx() which handles all formatting + tracked changes.
 */
/**
 * Download a redline DOCX. Uses the proven htmlToDocx() function which handles
 * headings, tables, bold/italic, and <del>/<ins> → tracked changes.
 */
export async function downloadRedlineDocx(
  redlineHtml: string,
  filename: string = 'redline'
): Promise<void> {
  const blob = await htmlToDocx(redlineHtml, filename);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${filename}.docx`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export async function downloadPdf(html: string, filename: string = 'document'): Promise<void> {
  // Use browser print dialog for PDF
  const printWindow = window.open('', '_blank');
  if (!printWindow) {
    throw new Error('Could not open print window. Please allow popups.');
  }

  printWindow.document.write(`
    <!DOCTYPE html>
    <html>
      <head>
        <title>${filename}</title>
        <style>
          @page {
            size: A4;
            margin: 1in;
          }
          body {
            font-family: 'Times New Roman', Times, serif;
            font-size: 12pt;
            line-height: 1.5;
            color: #000;
          }
          h1 { font-size: 24pt; font-weight: bold; margin: 24pt 0 12pt 0; }
          h2 { font-size: 18pt; font-weight: bold; margin: 18pt 0 10pt 0; }
          h3 { font-size: 14pt; font-weight: bold; margin: 14pt 0 8pt 0; }
          h4 { font-size: 12pt; font-weight: bold; margin: 12pt 0 6pt 0; }
          p { margin: 0 0 10pt 0; }
          ul, ol { margin: 10pt 0; padding-left: 24pt; }
          li { margin-bottom: 4pt; }
          table { border-collapse: collapse; width: 100%; margin: 12pt 0; }
          td, th { border: 1px solid #000; padding: 6pt 8pt; text-align: left; }
          th { font-weight: bold; background: #f0f0f0; }
          blockquote {
            border-left: 3px solid #666;
            padding-left: 12pt;
            margin: 10pt 0 10pt 20pt;
            font-style: italic;
          }
          hr { border: none; border-top: 1px solid #999; margin: 12pt 0; }
        </style>
      </head>
      <body>
        ${html}
      </body>
    </html>
  `);
  printWindow.document.close();

  setTimeout(() => {
    printWindow.print();
  }, 250);
}
