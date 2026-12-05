# Design: split view

## Pieces

- **`ui/split-view.ts`**: `SplitLayout`, the panes' frame — one pane, or two with a divider between them, side by
  side or one above the other; dragging and the keys on the divider; the orientation and the divider's place
  remembered per browser. It knows nothing of views: mount-ui puts a pane's contents in it.
- **`mount-ui.ts`**: a *pane* — its header, its diagram host with its `DiagramCanvas`, its catalogue and its matrix,
  its view, its history of views. The pane in use, and what follows it; *Open beside*; keeping the other pane up to
  date; *Sync selection*; closing.
- **`DiagramCanvas.setInUse`**: whether a canvas takes the keys and the clipboard and follows the events aimed at the
  open view.
- **`app-toolbar.ts`**: the *Split* button and its menu (`split` command: `side-by-side`, `stacked`, `close`,
  `sync-selection`). **`model-explorer.ts`** and the canvas's right-click menu: *Open beside*.

## Key design decisions

**SV-DD-1. The pane in use is the kernel's open view.** The session has one open view (`activeViewIri`), and
everything that acts on "the open view" reads it — the panels, the toolbar, validation's scope, export, the
collaborators' presence. Putting a pane in use opens its view in the session (`openView`), with the pane's drawing,
zoom, selection and undo steps kept; the rest follows without knowing there are two. No kernel change.

**SV-DD-2. One canvas per pane, the other kept from the store.** Each pane has its own `DiagramCanvas`, its own
diagram-js. The events the app sends about the open view (`element-created` with bounds, `element-deleted` from a
view) carry no view: followed by both canvases, an element would be drawn in, or taken out of, the wrong view. So the
canvas not in use ignores them, and is brought up to date from the store (`syncFromStore`) after each change — once
for a burst of events, after the task that made them. diagram-js binds its keys to the document: the canvas not in
use has them unbound (`Keyboard.unbind`), and does not take copy and paste, or Delete and Ctrl+Z would act in both.

**SV-DD-3. Each pane its own undo and history.** Undo takes back the steps made in the pane in use, as each view had
its own steps already (opening a view starts afresh). A step may change what the other pane shows — an element
renamed — and undone, its inverse diff is replayed as a collaborator's change is, and the other pane follows from
the store. *Back* and *Forward* walk the pane's own history.

**SV-DD-4. The second pane is made when split and destroyed when closed.** A canvas drawing thousands of shapes
holds a diagram-js, its SVG and its indexes; closing the pane frees them.

**SV-DD-5. The synced selection is a marker.** `la-selected-elsewhere` on the other pane's shapes and lines
(`setMarkers`), drawn on their outline as search's matches are, so it never selects anything there and leaves
its zoom where it is.
