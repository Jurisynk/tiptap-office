import JSZip from 'jszip';

// OOXML namespace
const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const WP_NS = 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing';
const A_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const PIC_NS = 'http://schemas.openxmlformats.org/drawingml/2006/picture';

// --- Helpers ---

function getWAttr(el: Element, name: string): string | null {
  return el.getAttributeNS(W_NS, name) || el.getAttribute(`w:${name}`) || el.getAttribute(name);
}

function getRAttr(el: Element, name: string): string | null {
  return el.getAttributeNS(R_NS, name) || el.getAttribute(`r:${name}`);
}

function findChild(el: Element, localName: string): Element | null {
  for (const child of Array.from(el.children)) {
    if (child.localName === localName) return child;
  }
  return null;
}

function findChildren(el: Element, localName: string): Element[] {
  return Array.from(el.children).filter(c => c.localName === localName);
}

function findNested(el: Element, ...path: string[]): Element | null {
  let current: Element | null = el;
  for (const name of path) {
    if (!current) return null;
    current = findChild(current, name);
  }
  return current;
}

function parseIntVal(el: Element, attrName: string = 'val'): number | undefined {
  const v = getWAttr(el, attrName);
  if (v) {
    const n = parseInt(v, 10);
    return isNaN(n) ? undefined : n;
  }
  return undefined;
}

function twipsToPx(twips: number): number {
  return Math.round(twips / 15);
}

function escapeHtml(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// --- Types ---

interface StyleDef {
  name?: string;
  basedOn?: string;
  indentLeft?: number;
  indentRight?: number;
  indentHanging?: number;
  indentFirstLine?: number;
  alignment?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  fontSize?: number;
  color?: string;
  fontFamily?: string;
}

interface NumberingLevel {
  format: string; // 'bullet', 'decimal', 'lowerLetter', etc.
  text: string;
}

interface DocxComment {
  id: string;
  author: string;
  date: string;
  text: string;
}

export interface DocxAnnotationResult {
  html: string;
  comments: {
    id: string;
    author: { username: string; isAI: boolean };
    text: string;
    replies: never[];
    resolved: boolean;
    severity: 'moderate';
    createdAt: string;
    from: number;
    to: number;
    selectedText: string;
  }[];
}

interface ConvertContext {
  styles: Map<string, StyleDef>;
  abstractNums: Map<string, Map<number, NumberingLevel>>;
  numToAbstract: Map<string, string>;
  relationships: Map<string, string>;
  images: Map<string, string>; // path -> base64 data URL
  // Annotation tracking
  comments: Map<string, DocxComment>;
  activeCommentIds: Set<string>;
  commentTextMap: Map<string, string>; // commentId -> selected text accumulated
  suggestionIdCounter: number;
}

// --- Parsing ---

function parseStyles(doc: Document): Map<string, StyleDef> {
  const styles = new Map<string, StyleDef>();
  const styleEls = doc.getElementsByTagNameNS(W_NS, 'style');
  if (styleEls.length === 0) {
    // Fallback: try without namespace
    const allStyles = doc.querySelectorAll('style');
    // OOXML style elements are different from HTML style elements
  }

  for (const el of Array.from(styleEls)) {
    const id = getWAttr(el, 'styleId');
    if (!id) continue;

    const def: StyleDef = {};
    const nameEl = findChild(el, 'name');
    if (nameEl) def.name = getWAttr(nameEl, 'val') || undefined;
    const basedOnEl = findChild(el, 'basedOn');
    if (basedOnEl) def.basedOn = getWAttr(basedOnEl, 'val') || undefined;

    const pPr = findChild(el, 'pPr');
    if (pPr) {
      const ind = findChild(pPr, 'ind');
      if (ind) {
        def.indentLeft = parseIntVal(ind, 'left') ?? parseIntVal(ind, 'start');
        def.indentRight = parseIntVal(ind, 'right') ?? parseIntVal(ind, 'end');
        def.indentHanging = parseIntVal(ind, 'hanging');
        def.indentFirstLine = parseIntVal(ind, 'firstLine');
      }
      const jc = findChild(pPr, 'jc');
      if (jc) def.alignment = getWAttr(jc, 'val') || undefined;
    }

    const rPr = findChild(el, 'rPr');
    if (rPr) {
      if (findChild(rPr, 'b')) def.bold = true;
      if (findChild(rPr, 'i')) def.italic = true;
      if (findChild(rPr, 'u')) def.underline = true;
      if (findChild(rPr, 'strike')) def.strike = true;
      const sz = findChild(rPr, 'sz');
      if (sz) def.fontSize = parseIntVal(sz);
      const color = findChild(rPr, 'color');
      if (color) def.color = getWAttr(color, 'val') || undefined;
      const rFonts = findChild(rPr, 'rFonts');
      if (rFonts) def.fontFamily = getWAttr(rFonts, 'ascii') || undefined;
    }

    styles.set(id, def);
  }
  return styles;
}

function parseNumbering(doc: Document): { abstractNums: Map<string, Map<number, NumberingLevel>>; numToAbstract: Map<string, string> } {
  const abstractNums = new Map<string, Map<number, NumberingLevel>>();
  const numToAbstract = new Map<string, string>();

  for (const an of Array.from(doc.getElementsByTagNameNS(W_NS, 'abstractNum'))) {
    const id = getWAttr(an, 'abstractNumId');
    if (!id) continue;
    const levels = new Map<number, NumberingLevel>();
    for (const lvl of findChildren(an, 'lvl')) {
      const ilvl = parseIntVal(lvl, 'ilvl') ?? 0;
      const numFmt = findChild(lvl, 'numFmt');
      const lvlText = findChild(lvl, 'lvlText');
      levels.set(ilvl, {
        format: numFmt ? (getWAttr(numFmt, 'val') || 'bullet') : 'bullet',
        text: lvlText ? (getWAttr(lvlText, 'val') || '') : '',
      });
    }
    abstractNums.set(id, levels);
  }

  for (const num of Array.from(doc.getElementsByTagNameNS(W_NS, 'num'))) {
    const numId = getWAttr(num, 'numId');
    const absRef = findChild(num, 'abstractNumId');
    if (numId && absRef) {
      const absId = getWAttr(absRef, 'val');
      if (absId) numToAbstract.set(numId, absId);
    }
  }

  return { abstractNums, numToAbstract };
}

function parseRelationships(doc: Document): Map<string, string> {
  const rels = new Map<string, string>();
  for (const el of Array.from(doc.getElementsByTagName('Relationship'))) {
    const id = el.getAttribute('Id');
    const target = el.getAttribute('Target');
    if (id && target) rels.set(id, target);
  }
  return rels;
}

function parseComments(doc: Document): Map<string, DocxComment> {
  const comments = new Map<string, DocxComment>();
  const commentEls = doc.getElementsByTagNameNS(W_NS, 'comment');
  for (const el of Array.from(commentEls)) {
    const id = getWAttr(el, 'id');
    if (!id) continue;
    const author = getWAttr(el, 'author') || 'Unknown';
    const date = getWAttr(el, 'date') || '';
    // Extract text from all paragraphs/runs inside the comment
    let text = '';
    const paragraphs = el.getElementsByTagNameNS(W_NS, 'p');
    for (const p of Array.from(paragraphs)) {
      const runs = p.getElementsByTagNameNS(W_NS, 'r');
      for (const r of Array.from(runs)) {
        const tEls = r.getElementsByTagNameNS(W_NS, 't');
        for (const t of Array.from(tEls)) {
          text += t.textContent || '';
        }
      }
      text += '\n';
    }
    comments.set(id, { id, author, date, text: text.trim() });
  }
  return comments;
}

async function loadImages(zip: JSZip, relationships: Map<string, string>): Promise<Map<string, string>> {
  const images = new Map<string, string>();
  for (const [, target] of relationships) {
    if (/\.(png|jpg|jpeg|gif|bmp|svg|webp|tiff?)$/i.test(target)) {
      const path = target.startsWith('/') ? target.slice(1) : `word/${target}`;
      const file = zip.file(path);
      if (file) {
        try {
          const data = await file.async('base64');
          const ext = target.split('.').pop()!.toLowerCase();
          const mime = ext === 'jpg' ? 'jpeg' : ext;
          images.set(target, `data:image/${mime};base64,${data}`);
        } catch {
          // skip broken images
        }
      }
    }
  }
  return images;
}

// --- Conversion ---

function isListParagraph(p: Element): boolean {
  return !!findNested(p, 'pPr', 'numPr', 'numId');
}

function getListInfo(p: Element, ctx: ConvertContext): { numId: string; ilvl: number; isBullet: boolean } | null {
  const numPr = findNested(p, 'pPr', 'numPr');
  if (!numPr) return null;

  const numIdEl = findChild(numPr, 'numId');
  const ilvlEl = findChild(numPr, 'ilvl');
  const numId = numIdEl ? (getWAttr(numIdEl, 'val') || '0') : '0';
  const ilvl = ilvlEl ? (parseInt(getWAttr(ilvlEl, 'val') || '0') || 0) : 0;

  if (numId === '0') return null; // numId 0 means no numbering

  let isBullet = true;
  const absId = ctx.numToAbstract.get(numId);
  if (absId) {
    const levels = ctx.abstractNums.get(absId);
    if (levels) {
      const level = levels.get(ilvl);
      if (level && level.format !== 'bullet') isBullet = false;
    }
  }

  return { numId, ilvl, isBullet };
}

function wrapWithCommentSpans(html: string, activeCommentIds: Set<string>): string {
  if (activeCommentIds.size === 0 || !html) return html;
  let wrapped = html;
  for (const commentId of activeCommentIds) {
    wrapped = `<span data-comment-id="docx-comment-${commentId}" data-comment-severity="moderate">${wrapped}</span>`;
  }
  return wrapped;
}

function convertRuns(parent: Element, ctx: ConvertContext): string {
  let html = '';

  for (const child of Array.from(parent.children)) {
    if (child.localName === 'commentRangeStart') {
      const id = getWAttr(child, 'id');
      if (id) ctx.activeCommentIds.add(id);
    } else if (child.localName === 'commentRangeEnd') {
      const id = getWAttr(child, 'id');
      if (id) ctx.activeCommentIds.delete(id);
    } else if (child.localName === 'r') {
      // Skip comment reference runs (the small superscript marker)
      const rPr = findChild(child, 'rPr');
      const rStyle = rPr ? findChild(rPr, 'rStyle') : null;
      if (rStyle && getWAttr(rStyle, 'val') === 'CommentReference') continue;

      let runHtml = convertRun(child, ctx);
      // Accumulate selected text for active comments
      const plainText = (child.textContent || '').trim();
      for (const commentId of ctx.activeCommentIds) {
        ctx.commentTextMap.set(commentId, (ctx.commentTextMap.get(commentId) || '') + plainText);
      }
      runHtml = wrapWithCommentSpans(runHtml, ctx.activeCommentIds);
      html += runHtml;
    } else if (child.localName === 'ins') {
      // Tracked change: insertion
      const suggId = ctx.suggestionIdCounter++;
      const inner = convertRuns(child, ctx);
      html += inner ? `<ins data-id="${suggId}">${inner}</ins>` : '';
    } else if (child.localName === 'del') {
      // Tracked change: deletion
      const suggId = ctx.suggestionIdCounter++;
      const inner = convertDeletedRuns(child, ctx);
      html += inner ? `<del data-id="${suggId}">${inner}</del>` : '';
    } else if (child.localName === 'hyperlink') {
      const rId = getRAttr(child, 'id');
      const url = rId ? ctx.relationships.get(rId) : null;
      const inner = convertRuns(child, ctx);
      html += url ? `<a href="${escapeHtml(url)}">${inner}</a>` : inner;
    } else if (child.localName === 'bookmarkStart' || child.localName === 'bookmarkEnd') {
      // skip bookmarks
    }
  }

  return html;
}

/** Convert runs inside a <w:del> element — uses <w:delText> instead of <w:t> */
function convertDeletedRuns(parent: Element, ctx: ConvertContext): string {
  let html = '';
  for (const child of Array.from(parent.children)) {
    if (child.localName === 'r') {
      const rPr = findChild(child, 'rPr');
      const pieces: string[] = [];

      for (const rc of Array.from(child.children)) {
        if (rc.localName === 'delText') {
          pieces.push(escapeHtml(rc.textContent || ''));
        } else if (rc.localName === 't') {
          pieces.push(escapeHtml(rc.textContent || ''));
        }
      }

      let text = pieces.join('');
      if (!text) continue;

      // Apply inline formatting
      if (rPr) {
        if (findChild(rPr, 'b')) text = `<strong>${text}</strong>`;
        if (findChild(rPr, 'i')) text = `<em>${text}</em>`;
        if (findChild(rPr, 'u')) text = `<u>${text}</u>`;
      }

      html += wrapWithCommentSpans(text, ctx.activeCommentIds);
    } else if (child.localName === 'commentRangeStart') {
      const id = getWAttr(child, 'id');
      if (id) ctx.activeCommentIds.add(id);
    } else if (child.localName === 'commentRangeEnd') {
      const id = getWAttr(child, 'id');
      if (id) ctx.activeCommentIds.delete(id);
    }
  }
  return html;
}

function convertRun(r: Element, ctx: ConvertContext): string {
  const rPr = findChild(r, 'rPr');
  let pieces: string[] = [];

  for (const child of Array.from(r.children)) {
    if (child.localName === 't') {
      pieces.push(escapeHtml(child.textContent || ''));
    } else if (child.localName === 'br') {
      const type = getWAttr(child, 'type');
      if (type === 'page') {
        pieces.push('<br data-page-break="true">');
      } else {
        pieces.push('<br>');
      }
    } else if (child.localName === 'tab') {
      pieces.push('&emsp;');
    } else if (child.localName === 'drawing' || child.localName === 'pict') {
      const imgHtml = convertImage(child, ctx);
      if (imgHtml) pieces.push(imgHtml);
    }
  }

  let text = pieces.join('');
  if (!text) return '';

  if (!rPr) return text;

  // Inline styles
  const styleProps: string[] = [];
  let wrapBold = false, wrapItalic = false, wrapUnderline = false, wrapStrike = false;
  let wrapSup = false, wrapSub = false;

  for (const prop of Array.from(rPr.children)) {
    switch (prop.localName) {
      case 'b': {
        const val = getWAttr(prop, 'val');
        if (val !== '0' && val !== 'false') wrapBold = true;
        break;
      }
      case 'i': {
        const val = getWAttr(prop, 'val');
        if (val !== '0' && val !== 'false') wrapItalic = true;
        break;
      }
      case 'u':
        wrapUnderline = true;
        break;
      case 'strike':
        wrapStrike = true;
        break;
      case 'color': {
        const c = getWAttr(prop, 'val');
        if (c && c !== 'auto') styleProps.push(`color: #${c}`);
        break;
      }
      case 'sz': {
        const sz = parseIntVal(prop);
        if (sz) styleProps.push(`font-size: ${sz / 2}pt`);
        break;
      }
      case 'highlight': {
        const c = getWAttr(prop, 'val');
        const hex = highlightToHex(c);
        if (hex) text = `<mark data-color="${hex}" style="background-color: ${hex}">${text}</mark>`;
        break;
      }
      case 'rFonts': {
        const font = getWAttr(prop, 'ascii');
        if (font) styleProps.push(`font-family: ${font}`);
        break;
      }
      case 'vertAlign': {
        const val = getWAttr(prop, 'val');
        if (val === 'superscript') wrapSup = true;
        if (val === 'subscript') wrapSub = true;
        break;
      }
    }
  }

  if (styleProps.length > 0) {
    text = `<span style="${styleProps.join('; ')}">${text}</span>`;
  }
  if (wrapBold) text = `<strong>${text}</strong>`;
  if (wrapItalic) text = `<em>${text}</em>`;
  if (wrapUnderline) text = `<u>${text}</u>`;
  if (wrapStrike) text = `<s>${text}</s>`;
  if (wrapSup) text = `<sup>${text}</sup>`;
  if (wrapSub) text = `<sub>${text}</sub>`;

  return text;
}

function convertImage(el: Element, ctx: ConvertContext): string | null {
  // Look for r:embed in nested blip elements
  const blip = findDeep(el, 'blip');
  if (!blip) return null;

  const embed = getRAttr(blip, 'embed');
  if (!embed) return null;

  const target = ctx.relationships.get(embed);
  if (!target) return null;

  const dataUrl = ctx.images.get(target);
  if (!dataUrl) return null;

  // Try to get dimensions from extent element
  const extent = findDeep(el, 'extent');
  let width = '';
  if (extent) {
    const cx = extent.getAttribute('cx');
    if (cx) {
      // EMUs to pixels: 1 inch = 914400 EMUs, 1 inch = 96 px
      const px = Math.round(parseInt(cx) / 914400 * 96);
      if (px > 0) width = ` width="${px}"`;
    }
  }

  return `<img src="${dataUrl}"${width}>`;
}

function findDeep(el: Element, localName: string): Element | null {
  for (const child of Array.from(el.children)) {
    if (child.localName === localName) return child;
    const found = findDeep(child, localName);
    if (found) return found;
  }
  return null;
}

function convertParagraph(p: Element, ctx: ConvertContext): string {
  const pPr = findChild(p, 'pPr');
  let tag = 'p';
  const styles: string[] = [];
  const attrs: string[] = [];

  if (pPr) {
    // Heading style
    const pStyle = findChild(pPr, 'pStyle');
    if (pStyle) {
      const styleId = getWAttr(pStyle, 'val');
      if (styleId) {
        const headingMatch = styleId.match(/^[Hh]eading(\d)$/);
        if (headingMatch) {
          tag = `h${headingMatch[1]}`;
        } else {
          const styleDef = ctx.styles.get(styleId);
          if (styleDef?.name) {
            const nameMatch = styleDef.name.match(/heading\s*(\d)/i);
            if (nameMatch) tag = `h${nameMatch[1]}`;
            // Map "Quote" style to blockquote handled at call site
          }
        }

        // Inherit indentation from style
        const styleDef = ctx.styles.get(styleId);
        if (styleDef?.indentLeft && styleDef.indentLeft > 0) {
          const px = twipsToPx(styleDef.indentLeft);
          const level = Math.max(1, Math.round(styleDef.indentLeft / 720));
          styles.push(`margin-left: ${px}px`);
          attrs.push(`data-indent="${level}"`);
        }
      }
    }

    // Direct indentation (overrides style)
    const ind = findChild(pPr, 'ind');
    if (ind) {
      const left = parseIntVal(ind, 'left') ?? parseIntVal(ind, 'start');
      if (left && left > 0) {
        const px = twipsToPx(left);
        const level = Math.max(1, Math.round(left / 720));
        // Replace any style-inherited indent
        const existingIdx = styles.findIndex(s => s.startsWith('margin-left'));
        if (existingIdx >= 0) styles.splice(existingIdx, 1);
        styles.push(`margin-left: ${px}px`);
        // Replace existing data-indent
        const attrIdx = attrs.findIndex(a => a.startsWith('data-indent'));
        if (attrIdx >= 0) attrs.splice(attrIdx, 1);
        attrs.push(`data-indent="${level}"`);
      }
      const firstLine = parseIntVal(ind, 'firstLine');
      if (firstLine && firstLine > 0) {
        styles.push(`text-indent: ${twipsToPx(firstLine)}px`);
      }
    }

    // Alignment
    const jc = findChild(pPr, 'jc');
    if (jc) {
      const val = getWAttr(jc, 'val');
      if (val === 'center') styles.push('text-align: center');
      else if (val === 'right') styles.push('text-align: right');
      else if (val === 'both' || val === 'distribute') styles.push('text-align: justify');
    }
  }

  const inner = convertRuns(p, ctx);
  const styleAttr = styles.length > 0 ? ` style="${styles.join('; ')}"` : '';
  const extraAttrs = attrs.length > 0 ? ` ${attrs.join(' ')}` : '';

  return `<${tag}${extraAttrs}${styleAttr}>${inner}</${tag}>`;
}

// --- Table conversion ---

interface CellInfo {
  el: Element;
  colspan: number;
  rowspan: number;
  skip: boolean;
  gridCol: number;
  bgColor?: string;
  isHeader: boolean;
}

function convertTable(tbl: Element, ctx: ConvertContext): string {
  // Column widths from tblGrid
  const tblGrid = findChild(tbl, 'tblGrid');
  const gridColWidths: number[] = [];
  if (tblGrid) {
    for (const gc of findChildren(tblGrid, 'gridCol')) {
      const w = parseIntVal(gc, 'w');
      if (w) gridColWidths.push(w);
    }
  }

  const trEls = findChildren(tbl, 'tr');
  if (trEls.length === 0) return '';

  // Build cell grid
  const grid: CellInfo[][] = [];

  for (let rowIdx = 0; rowIdx < trEls.length; rowIdx++) {
    const tr = trEls[rowIdx];
    const trPr = findChild(tr, 'trPr');
    const isHeaderRow = rowIdx === 0 || !!(trPr && findChild(trPr, 'tblHeader'));

    const tcEls = findChildren(tr, 'tc');
    const row: CellInfo[] = [];
    let gridCol = 0;

    // Skip columns occupied by rowspans from previous rows
    const isOccupied = (col: number): boolean => {
      for (let r = 0; r < rowIdx; r++) {
        for (const cell of grid[r]) {
          if (cell.skip) continue;
          if (col >= cell.gridCol && col < cell.gridCol + cell.colspan && r + cell.rowspan > rowIdx) {
            return true;
          }
        }
      }
      return false;
    };

    for (const tc of tcEls) {
      while (isOccupied(gridCol)) gridCol++;

      const tcPr = findChild(tc, 'tcPr');
      let colspan = 1;
      let isVMergeRestart = false;
      let isVMergeContinue = false;
      let bgColor: string | undefined;

      if (tcPr) {
        const gs = findChild(tcPr, 'gridSpan');
        if (gs) colspan = parseInt(getWAttr(gs, 'val') || '1') || 1;

        const vm = findChild(tcPr, 'vMerge');
        if (vm) {
          const val = getWAttr(vm, 'val');
          if (val === 'restart') isVMergeRestart = true;
          else isVMergeContinue = true;
        }

        const shd = findChild(tcPr, 'shd');
        if (shd) {
          const fill = getWAttr(shd, 'fill');
          if (fill && fill !== 'auto') bgColor = fill;
        }
      }

      row.push({
        el: tc,
        colspan,
        rowspan: 1,
        skip: isVMergeContinue,
        gridCol,
        bgColor,
        isHeader: isHeaderRow,
      });

      gridCol += colspan;
    }

    grid.push(row);
  }

  // Compute rowspans: for each vMerge restart, count continuation cells below
  for (let rowIdx = 0; rowIdx < grid.length; rowIdx++) {
    for (const cell of grid[rowIdx]) {
      if (cell.skip) continue;
      const tcPr = findChild(cell.el, 'tcPr');
      const vm = tcPr ? findChild(tcPr, 'vMerge') : null;
      if (!vm || getWAttr(vm, 'val') !== 'restart') continue;

      let span = 1;
      for (let r = rowIdx + 1; r < grid.length; r++) {
        const below = grid[r].find(c => c.gridCol === cell.gridCol);
        if (below && below.skip) {
          span++;
        } else {
          break;
        }
      }
      cell.rowspan = span;
    }
  }

  // Render HTML
  let html = '<table>';

  for (const row of grid) {
    html += '<tr>';
    for (const cell of row) {
      if (cell.skip) continue;

      const tag = cell.isHeader ? 'th' : 'td';
      const cellAttrs: string[] = [];

      if (cell.colspan > 1) cellAttrs.push(`colspan="${cell.colspan}"`);
      if (cell.rowspan > 1) cellAttrs.push(`rowspan="${cell.rowspan}"`);

      // Column widths for TipTap
      if (gridColWidths.length > 0) {
        const widths: number[] = [];
        for (let c = cell.gridCol; c < cell.gridCol + cell.colspan && c < gridColWidths.length; c++) {
          widths.push(twipsToPx(gridColWidths[c]));
        }
        if (widths.length > 0) cellAttrs.push(`colwidth="${widths.join(',')}"`);
      }

      if (cell.bgColor) cellAttrs.push(`style="background-color: #${cell.bgColor}"`);

      // Cell content: paragraphs
      const paragraphs = findChildren(cell.el, 'p');
      let content = paragraphs.map(p => convertParagraph(p, ctx)).join('');
      if (!content) content = '<p></p>';

      const attrStr = cellAttrs.length > 0 ? ' ' + cellAttrs.join(' ') : '';
      html += `<${tag}${attrStr}>${content}</${tag}>`;
    }
    html += '</tr>';
  }

  html += '</table>';
  return html;
}

// --- List conversion ---

function convertListRun(
  elements: Element[],
  startIdx: number,
  ctx: ConvertContext
): { html: string; nextIdx: number } {
  const firstInfo = getListInfo(elements[startIdx], ctx);
  if (!firstInfo) return { html: '', nextIdx: startIdx + 1 };

  const tag = firstInfo.isBullet ? 'ul' : 'ol';
  let html = `<${tag}>`;

  let i = startIdx;
  while (i < elements.length) {
    const el = elements[i];
    if (el.localName !== 'p') break;

    const info = getListInfo(el, ctx);
    if (!info || info.numId !== firstInfo.numId) break;

    // Handle nested lists: if ilvl increases, recurse
    if (info.ilvl > firstInfo.ilvl) {
      const nested = convertListRun(elements, i, ctx);
      // Append nested list to the last <li>
      html += nested.html;
      i = nested.nextIdx;
      continue;
    }
    if (info.ilvl < firstInfo.ilvl) break;

    html += `<li>${convertRuns(el, ctx)}</li>`;
    i++;
  }

  html += `</${tag}>`;
  return { html, nextIdx: i };
}

// --- Blockquote detection ---

function isBlockquote(p: Element, ctx: ConvertContext): boolean {
  const pPr = findChild(p, 'pPr');
  if (!pPr) return false;
  const pStyle = findChild(pPr, 'pStyle');
  if (!pStyle) return false;
  const styleId = getWAttr(pStyle, 'val');
  if (!styleId) return false;
  const styleDef = ctx.styles.get(styleId);
  if (!styleDef?.name) return false;
  return /^(quote|block\s*quote|intense\s*quote)/i.test(styleDef.name);
}

// --- Main export ---

async function buildContext(arrayBuffer: ArrayBuffer): Promise<{ ctx: ConvertContext; doc: Document; zip: JSZip }> {
  const zip = await JSZip.loadAsync(arrayBuffer);

  // Read required files
  const documentXml = await zip.file('word/document.xml')?.async('string');
  if (!documentXml) throw new Error('Invalid DOCX: missing word/document.xml');

  const stylesXml = await zip.file('word/styles.xml')?.async('string');
  const numberingXml = await zip.file('word/numbering.xml')?.async('string');
  const relsXml = await zip.file('word/_rels/document.xml.rels')?.async('string');
  const commentsXml = await zip.file('word/comments.xml')?.async('string');

  const parser = new DOMParser();
  const doc = parser.parseFromString(documentXml, 'application/xml');

  const styles = stylesXml
    ? parseStyles(parser.parseFromString(stylesXml, 'application/xml'))
    : new Map<string, StyleDef>();

  let abstractNums = new Map<string, Map<number, NumberingLevel>>();
  let numToAbstract = new Map<string, string>();
  if (numberingXml) {
    const parsed = parseNumbering(parser.parseFromString(numberingXml, 'application/xml'));
    abstractNums = parsed.abstractNums;
    numToAbstract = parsed.numToAbstract;
  }

  const relationships = relsXml
    ? parseRelationships(parser.parseFromString(relsXml, 'application/xml'))
    : new Map<string, string>();

  const images = await loadImages(zip, relationships);

  const comments = commentsXml
    ? parseComments(parser.parseFromString(commentsXml, 'application/xml'))
    : new Map<string, DocxComment>();

  const ctx: ConvertContext = {
    styles, abstractNums, numToAbstract, relationships, images,
    comments,
    activeCommentIds: new Set(),
    commentTextMap: new Map(),
    suggestionIdCounter: 1,
  };

  return { ctx, doc, zip };
}

function convertBody(doc: Document, ctx: ConvertContext): string {
  // Find body
  let body = doc.getElementsByTagNameNS(W_NS, 'body')[0];
  if (!body) {
    body = doc.querySelector('body') as Element;
  }
  if (!body) throw new Error('Invalid DOCX: no body element found');

  const children = Array.from(body.children);
  let html = '';
  let i = 0;

  while (i < children.length) {
    const el = children[i];

    if (el.localName === 'p') {
      // Check if it's a list paragraph
      if (isListParagraph(el)) {
        const result = convertListRun(children, i, ctx);
        html += result.html;
        i = result.nextIdx;
        continue;
      }

      // Check for blockquote
      if (isBlockquote(el, ctx)) {
        let bqContent = '';
        while (i < children.length && children[i].localName === 'p' && isBlockquote(children[i], ctx)) {
          bqContent += convertParagraph(children[i], ctx);
          i++;
        }
        html += `<blockquote>${bqContent}</blockquote>`;
        continue;
      }

      html += convertParagraph(el, ctx);
    } else if (el.localName === 'tbl') {
      html += convertTable(el, ctx);
    } else if (el.localName === 'ins') {
      // Body-level insertion (entire paragraphs inserted)
      const suggId = ctx.suggestionIdCounter++;
      const innerChildren = Array.from(el.children);
      let innerHtml = '';
      for (const ic of innerChildren) {
        if (ic.localName === 'p') innerHtml += convertParagraph(ic, ctx);
        else if (ic.localName === 'tbl') innerHtml += convertTable(ic, ctx);
      }
      // Wrap each paragraph-level insertion — mark is applied inline by Tiptap
      html += innerHtml ? `<div data-suggestion-insert="${suggId}">${innerHtml}</div>` : '';
    } else if (el.localName === 'del') {
      // Body-level deletion (entire paragraphs deleted)
      const suggId = ctx.suggestionIdCounter++;
      const innerChildren = Array.from(el.children);
      let innerHtml = '';
      for (const ic of innerChildren) {
        if (ic.localName === 'p') innerHtml += convertParagraph(ic, ctx);
      }
      html += innerHtml ? `<div data-suggestion-delete="${suggId}">${innerHtml}</div>` : '';
    }
    // Skip sectPr and other structural elements

    i++;
  }

  return html || '<p></p>';
}

export async function docxToHtml(arrayBuffer: ArrayBuffer): Promise<string> {
  const { ctx, doc } = await buildContext(arrayBuffer);
  return convertBody(doc, ctx);
}

/**
 * Convert DOCX to HTML with annotation metadata (comments + tracked changes).
 * Comments are preserved as inline marks (<span data-comment-id="...">) in the HTML,
 * and also returned as a structured array for the comments panel.
 */
export async function docxToHtmlWithAnnotations(arrayBuffer: ArrayBuffer): Promise<DocxAnnotationResult> {
  const { ctx, doc } = await buildContext(arrayBuffer);
  const html = convertBody(doc, ctx);

  // Build comments array from parsed comment metadata + accumulated selected text
  const comments: DocxAnnotationResult['comments'] = [];
  for (const [id, comment] of ctx.comments) {
    comments.push({
      id: `docx-comment-${id}`,
      author: { username: comment.author, isAI: false },
      text: comment.text,
      replies: [],
      resolved: false,
      severity: 'moderate',
      createdAt: comment.date || new Date().toISOString(),
      from: 0, // Accurate positions need editor context; marks handle visual placement
      to: 0,
      selectedText: ctx.commentTextMap.get(id) || '',
    });
  }

  return { html, comments };
}

// --- Highlight color mapping ---

function highlightToHex(color: string | null): string | null {
  if (!color) return null;
  const map: Record<string, string> = {
    yellow: '#FFFF00',
    green: '#00FF00',
    cyan: '#00FFFF',
    magenta: '#FF00FF',
    blue: '#0000FF',
    red: '#FF0000',
    darkBlue: '#000080',
    darkCyan: '#008080',
    darkGreen: '#008000',
    darkMagenta: '#800080',
    darkRed: '#800000',
    darkYellow: '#808000',
    darkGray: '#808080',
    lightGray: '#C0C0C0',
    black: '#000000',
    white: '#FFFFFF',
  };
  return map[color] ?? null;
}
