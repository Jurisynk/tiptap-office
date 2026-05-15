import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { NODE_ID_ATTR } from './nodeIdUtils';

export interface DocumentSection {
  /** Section identifier, e.g. 'synk-section-0' for preamble, 'synk-section-1' etc. */
  id: string;
  /** Heading text, 'Preamble', or 'Full Document' */
  title: string;
  /** Heading level (0 for preamble, 1-6 for headings) */
  level: number;
  /** ProseMirror position of the first node in this section */
  startPos: number;
  /** ProseMirror position of the end of the last node in this section */
  endPos: number;
  /** synkId of the heading node, null for preamble */
  headingSynkId: string | null;
  /** Parent section ID for hierarchy, null for top-level */
  parentId: string | null;
}

/**
 * Detect sections in the document by walking top-level nodes for headings.
 *
 * Rules (from ADR-014):
 * 1. Every heading node starts a new section.
 * 2. Content before the first heading is the preamble (synk-section-0, level 0).
 * 3. No headings at all → single section (synk-section-1, "Full Document").
 * 4. Hierarchy: heading level N is a child of the nearest preceding heading with level < N.
 */
export function detectSections(doc: ProseMirrorNode): DocumentSection[] {
  const sections: DocumentSection[] = [];

  // Collect top-level nodes with their positions
  const topLevelNodes: { node: ProseMirrorNode; pos: number }[] = [];
  doc.forEach((node, offset) => {
    topLevelNodes.push({ node, pos: offset + 1 });
  });

  if (topLevelNodes.length === 0) return [];

  let sectionCounter = 0;
  let currentSection: DocumentSection | null = null;

  for (const { node, pos } of topLevelNodes) {
    if (node.type.name === 'heading') {
      // Close the current section
      if (currentSection) {
        currentSection.endPos = pos;
        sections.push(currentSection);
      }

      sectionCounter++;
      currentSection = {
        id: `synk-section-${sectionCounter}`,
        title: node.textContent || `Section ${sectionCounter}`,
        level: node.attrs.level || 1,
        startPos: pos,
        endPos: 0,
        headingSynkId: node.attrs[NODE_ID_ATTR] || null,
        parentId: null,
      };
    } else {
      if (!currentSection && sectionCounter === 0) {
        // Preamble: content before the first heading
        currentSection = {
          id: 'synk-section-0',
          title: 'Preamble',
          level: 0,
          startPos: pos,
          endPos: 0,
          headingSynkId: null,
          parentId: null,
        };
      }
    }
  }

  // Close the last section
  if (currentSection) {
    currentSection.endPos = doc.content.size;
    sections.push(currentSection);
  }

  // Special case: no headings at all → single "Full Document" section
  if (sections.length === 0) {
    sections.push({
      id: 'synk-section-1',
      title: 'Full Document',
      level: 1,
      startPos: 1,
      endPos: doc.content.size,
      headingSynkId: null,
      parentId: null,
    });
    return sections;
  }

  // If only preamble (no headings), no hierarchy to build
  if (sections.length === 1 && sections[0].id === 'synk-section-0') {
    return sections;
  }

  return buildHierarchy(sections);
}

/**
 * Assign parentId to each section based on heading levels.
 * A heading with level N is a child of the nearest preceding heading with level < N.
 */
function buildHierarchy(sections: DocumentSection[]): DocumentSection[] {
  // Stack tracks the current ancestor chain
  const stack: DocumentSection[] = [];

  for (const section of sections) {
    // Preamble is always top-level
    if (section.level === 0) {
      section.parentId = null;
      stack.length = 0;
      stack.push(section);
      continue;
    }

    // Pop stack until we find a section with level < current
    while (stack.length > 0 && stack[stack.length - 1].level >= section.level) {
      stack.pop();
    }

    if (stack.length > 0) {
      section.parentId = stack[stack.length - 1].id;
    } else {
      section.parentId = null;
    }

    stack.push(section);
  }

  return sections;
}

/**
 * Get a section by its ID.
 */
export function findSectionById(
  sections: DocumentSection[],
  sectionId: string
): DocumentSection | undefined {
  return sections.find((s) => s.id === sectionId);
}

/**
 * Get child sections of a given parent.
 */
export function getChildSections(
  sections: DocumentSection[],
  parentId: string
): DocumentSection[] {
  return sections.filter((s) => s.parentId === parentId);
}
