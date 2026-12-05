# Copy and paste on the canvas

Implemented on 2026-11-12. [Req 3.22 and 10.17](../../specs/la-gram/requirements.md) describe the acceptance
criteria, [design decision 19](../../specs/la-gram/design.md#key-design-decisions) explains how the clipboard
works, and the [canvas guide](../../../docs-site/guide/canvas.md#copy-and-paste) records the current commands.

The kernel's clipboard carries RDF for copied concepts and their placements. Paste and *Duplicate view*
share the placement-copy code, including copying routes and remapping their links. The workbench tests
exercise copying within a view, pasting into another view or model, undo, and copying from the model tree.
The canvas clipboard tests also cover DOM clipboard events and the plain-text Turtle representation.
