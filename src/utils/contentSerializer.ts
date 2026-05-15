import type { Node as ProseMirrorNode } from '@tiptap/pm/model';

/**
 * Metadata about the document's dominant styles.
 * Surfaced to the agent via the `read_document_styles` tool so generated
 * content can match the doc's prevailing font + alignment.
 */
export interface DocumentStyles {
  fontFamily: string | null;
  textAlign: string | null;
}

/**
 * Collect dominant document styles from the first few paragraphs.
 */
export function collectDocumentStyles(doc: ProseMirrorNode): DocumentStyles {
  const styles: DocumentStyles = {
    fontFamily: null,
    textAlign: null,
  };

  let sampled = 0;
  const fontCounts: Record<string, number> = {};
  const alignCounts: Record<string, number> = {};

  doc.descendants((node) => {
    if (sampled >= 10) return false;
    if (node.type.name === 'paragraph' || node.type.name === 'heading') {
      sampled++;

      node.forEach((child) => {
        if (child.isText) {
          const fontMark = child.marks.find((m) => m.type.name === 'textStyle');
          if (fontMark?.attrs.fontFamily) {
            const font = fontMark.attrs.fontFamily;
            fontCounts[font] = (fontCounts[font] || 0) + 1;
          }
        }
      });

      const align = node.attrs.textAlign;
      if (align) {
        alignCounts[align] = (alignCounts[align] || 0) + 1;
      }
    }
  });

  const topFont = Object.entries(fontCounts).sort((a, b) => b[1] - a[1])[0];
  const topAlign = Object.entries(alignCounts).sort((a, b) => b[1] - a[1])[0];

  if (topFont) styles.fontFamily = topFont[0];
  if (topAlign) styles.textAlign = topAlign[0];

  return styles;
}
