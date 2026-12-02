# View references (VR)

Recorded 2026-11-21. **Done** (2026-11-21): see `tasks.md` for what was made and its notes. Files here:
`requirements.md` (VR-n), `design.md` (VR-DD-n) and `tasks.md`, the checklist.

This handoff records the first implementation. [Views as model concepts](../views-as-concepts/README.md)
records the subsequent changes to selection, connections and nesting. Requirement 3.23 and
design decision 42 in the la-gram spec describe the current behaviour.

## Goal

A modeller puts a reference to another view on a diagram, nests it in an element's box, a group or a shape, draws a
line from it or to it, and opens the view it references from it. la-gram already reads, draws, copies and deletes the
references that come with a file (Req 3.23, DD-42); this task lets a modeller make them, change them and use them.

## Direction (confirmed 2026-11-21)

1. **Made from the model tree.** A view dragged from the tree onto the open diagram, or its right-click
   *Reference in the open view*, makes a reference to it — inside the element, group or shape it is let go on.
2. **Its text follows the view.** A reference with no text of its own shows the name of the view it opens, as that
   name changes; F2 gives it text of its own.
3. **Double-click opens the view.** So do its pad's and its right-click menu's *Open view*.
4. **The panel says what it opens**, with *Open* and *Change…* to point it at another view.
5. **Nesting and lines are a figure's.** It goes inside what holds it and moves with it; *Draw a line to…* draws
   a line standing for no relationship from it or to it; no relationship ends on it; it holds nothing.
6. **Deleting a view says what goes with it**: the references to it in other views, counted, before it is deleted.
7. **A view's panel lists the views that reference it**, each opening that view.

## Decisions (2026-11-21)

- **VR-DD-6 was the original ownership decision.** The model-manager changes were
  mirrored while la-gram still had a local copy. The [kernel migration](../kernel-migration/README.md)
  moved ownership to the shared package.
- **The open view's own row makes nothing on its own diagram** (VR-1), and a toast says why.

## Where to start

- **The code:**
  - the tree's drag and menu: `src/ui/panels/model-explorer.ts` (`explorer-drag-start`, the row menus);
  - wiring, the delete-view dialog and panel headings: `src/ui/mount-ui.ts` (`onExplorerDrag`, `delete-view`,
    `headingFor`);
  - the canvas: `src/ui/canvas/diagram-canvas.ts` (`startPlaceExisting`, `placeExisting`, `startCreateFigure`);
  - its pad, double-click editing, rules and drawing: `rdf-context-pad-provider.ts`, `rdf-label-editing.ts`,
    `rdf-rule-provider.ts`, `rdf-renderer.ts`;
  - the panel: `src/ui/panels/property-panel.ts`;
  - the model manager: `@linked.archi/kernel/model-manager/view-manager.js`.

## Relationship to other work

| Work | Where | How it bears on this |
|---|---|---|
| Req 3.23, DD-42 | `.agents/specs/la-gram/` | What a reference is and how la-gram reads, draws, copies and deletes it. Done 2026-11-21 |
| L01, the kernel migration | [Kernel migration](../kernel-migration/README.md) | The shared package now owns the model-manager part |
| core-vis 0.9, core-vis-shapes 0.5.0 | `linked-archi-meta/core/` | `arch-vis:ViewReferenceNode`, `arch-vis:referencesView`; a reference opens exactly one view and carries no element |
