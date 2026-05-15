import { Extension } from '@tiptap/core';

// Adds a `sectionId` attribute to block nodes (paragraph, heading, listItem)
// that round-trips to a `data-section="..."` attribute on the rendered HTML.
// Used by CLM (clause anchors / jump-to-section) and harmless when nodes
// don't carry a sectionId. Independent of NodeId — NodeId mints synthetic
// IDs for AI ops; SectionId preserves business identifiers from the BE.
export const SectionId = Extension.create({
  name: 'sectionId',

  addGlobalAttributes() {
    return [
      {
        types: ['paragraph', 'heading', 'listItem'],
        attributes: {
          sectionId: {
            default: null,
            parseHTML: (element) => element.getAttribute('data-section'),
            renderHTML: (attrs) =>
              attrs.sectionId ? { 'data-section': attrs.sectionId as string } : {},
          },
        },
      },
    ];
  },
});
