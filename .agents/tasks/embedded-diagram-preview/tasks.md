# Tasks

- [x] Expose a read-only diagram preview using the existing saved-view renderer (EDP-1, EDP-2).
- [x] Qualify the local `@linked-archi/la-gram-canvas@0.1.0` artifact with a diagram saved in la-gram.
  The workspace host and two-tool tests cover geometry, appearance, figures, routes, drawing order and
  Studio-authored notation. The exported TriG stays byte-identical after viewing. Two workspace instances
  in the same HTML host drew the view with separate SVG definitions.
- [x] Typecheck, 2,159 unit tests and 102 browser tests passed on 2026-11-28. Web, Electron and la-gram-git
  builds passed. la-gram-git `check` accepted the bundled smoke model with its existing advisory findings.
  The strict docs build passed. The canvas package resolves the same kernel `0.1.5` and N3 as the workspace.
- [x] Qualify editing through the [embedded editing session](../embedded-editing-session/tasks.md).
  It uses a private draft and native undo/redo before applying one edit to the workspace.

## File changes

| File | Reason |
|---|---|
| `.gitignore` | Track the L02 preview task so reviewers can see its scope and checks. |
| `.agents/tasks/embedded-diagram-preview/README.md` | State the preview's goal and handoff to editable L02. |
| `.agents/tasks/embedded-diagram-preview/requirements.md` | Specify the saved view, notation and read-only session contract. |
| `.agents/tasks/embedded-diagram-preview/design.md` | Record how the preview reuses the canvas and kernel. |
| `.agents/tasks/embedded-diagram-preview/tasks.md` | Record qualification, file-level reasons and work still due. |
| `src/ui/canvas/diagram-canvas.ts` | Share the SVG DOM export and accept a per-canvas asset resolver. |
| `src/ui/canvas/rdf-renderer.ts` | Resolve symbols against the embedding application's asset base. |
| `src/ui/canvas/canvas-model-readers.ts` | Share RDF types, names, pictures and label-expression reads. |
| `src/ui/canvas/embedded-diagram-preview.ts` | Draw in a short-lived canvas with a store adapter that refuses writes. |
| `src/ui/mount-ui.ts` | Use the shared readers from the standalone canvas. |
| `packages/la-gram-canvas/index.d.ts` | Type the preview's inputs and host API. |
| `packages/la-gram-canvas/package.json` | Declare the local preview package and its shared dependencies. |
| `package.json` | Expose the opt-in canvas build command. |
| `webpack.config.js` | Build the browser ES module and package its types and licences. |
| `README.md` | Make the preview and its build instructions discoverable. |
| [Building the canvas package](../../../DEVELOPING.md#npm-run-buildcanvas) | Document how to build, pack and mount the component. |
| `.agents/specs/la-gram/requirements.md` | Add the browser preview acceptance criteria. |
| `.agents/specs/la-gram/design.md` | Record the shared renderer and read-only store design. |
| `.agents/specs/la-gram/tasks.md` | Record the preview deliverable and its verified checks. |
