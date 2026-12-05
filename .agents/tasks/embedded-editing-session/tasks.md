# Tasks

- [x] Stage a packaged browser entry for the existing workbench. A clean workspace install resolves it.
- [x] Open a workspace draft with its chosen view and assets and return the edited RDF.
- [x] Verify model loading, native Undo/Redo, Apply, Cancel and standalone file handoff.

## Qualification on 2026-11-28

- The isolated source was `b44d82d` with the staged protocol, browser-entry and toolbar refinements.
  The embedded bundle and standalone build used the workspace archive of kernel `0.1.5`
  (SHA-256 `1f25f02a1537d48be1012bae44d08a13d19f8d617d1ec13faa45c1da3a03249c`).
- Typecheck, session package build, production web, Electron and CLI builds, 2,168 unit tests across
  127 files, 100 browser tests with two configured skips, the la-gram-git shop smoke check and strict
  docs build passed.
- The workspace passed 23 strict-CSP host checks and 49 browser interoperability checks. These run the
  packaged workbench, refuse Apply with a native dialog open, exercise native diagram Undo/Redo and
  membership edits, and reopen the applied TriG in standalone la-gram. The TriG download from the
  editor matches the workspace save byte for byte.

## Files and reasons

| File | Reason |
| --- | --- |
| `src/app.ts` | Adopt a snapshot in a fresh app store and use the asset source supplied by the host. The snapshot retains the model's RDF term identities and stored geometry. |
| `src/editing-session.ts` | Run the standard workbench from the selected view, check the exact RDF and loaded metamodel identities, and return the edited snapshot over the host's port. Allow dialogs and running edits to finish before collecting. |
| `src/ui/mount-ui.ts` | Mount the native editing tools with in-memory checkpoints, the host's label language and session-scoped file commands. |
| `src/ui/panels/app-toolbar.ts` | Offer a TriG recovery download and show the controls that apply to a staged workbench. |
| `packages/la-gram-session/package.json` | Give the browser bundle a versioned package identity and declare its kernel peer. |
| `packages/la-gram-session/protocol.d.ts` | Define the draft, selected view, requested and resolved metamodels, exact assets and reply messages. |
| `webpack.config.js` | Produce the same workbench UI as a packaged site and include its static assets and licence. |
| `package.json` | Expose `npm run build:session`. |
| `.gitignore` | Track the L02 task files in this repository. |
| `.agents/tasks/embedded-editing-session/README.md` | Give the change a dedicated task entry point. |
| `.agents/tasks/embedded-editing-session/requirements.md` | Record the host inputs, native editing scope and returned RDF. |
| `.agents/tasks/embedded-editing-session/design.md` | Describe the snapshot, private store, asset resolution and message port. |
| `.agents/tasks/embedded-editing-session/tasks.md` | Record qualification and the reason for each file change. |
| `.agents/specs/la-gram/requirements.md` | Record the workbench session as Req 26. |
| `.agents/specs/la-gram/design.md` | Describe same-origin workbench reuse as DD-56. |
| `.agents/specs/la-gram/tasks.md` | Link the L02 evidence from the la-gram spec and change log. |
| `README.md` | Describe how the workspace uses the workbench package. |
| [Building the session package](../../../DEVELOPING.md#npm-run-buildsession) | Document the package build, packing and host use. |
