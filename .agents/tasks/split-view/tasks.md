# Tasks: split view

## For 0.4.0 — done 2026-11-26

- [x] `split-view.ts`: `SplitLayout` — panes, divider, drag and keys, remembered (SV-1, SV-2) — *split-view.test*
      (`src/ui/__tests__/`)
- [x] `DiagramCanvas.setInUse`: keys, clipboard, context pad and the open view's events; its listeners taken off the
      app's event bus when destroyed (SV-DD-2) — *view-canvas.test*
- [x] `app-toolbar.ts`: *Split* and its menu — *split-view.test* (`src/__tests__/`)
- [x] `model-explorer.ts` and the canvas's right-click menu: *Open beside* (SV-5) — *model-explorer.test*,
      *view-canvas.test*
- [x] `mount-ui.ts`: panes, the pane in use and what follows it (SV-3, SV-4, SV-6), *Open beside*, kept up to date
      (SV-7), *Sync selection* (SV-8), closing (SV-9), the loader (SV-10) — *split-view.test* (`src/__tests__/`),
      *mount-ui.test*
- [x] Collaboration: what others hold marked and locked in both panes (`setCanvasMarkers`, `setLockedIris`)
- [x] Browser suite: split from the menu, two panes side by side, Delete in the pane in use only, the selection
      outlined in the other, one context pad, the divider dragged, closed by × — *workbench.spec*
- [x] Specs: Requirement 24; design (*Split view*, key design decision 48); tasks change log, known limitation 15
- [x] `README.md`; docs-site: *Models and views* (*Two views at once*, *Back and forward*), *Keyboard and mouse*
      (*Views*), *Not yet in la-gram*
- [x] `npm run typecheck`, `npm test` (127 files, 2116 tests), `npm run build`, `npm run test:browser` (100),
      `npm run docs:build` — 2026-11-26

Checked by eye on the suite's screenshot (`split-view`): the panes side by side, the pane in use outlined and its
header blue, the selection outlined dashed in the other pane, one context pad.

## Later

- [ ] Dragging an element from one pane into the other — recorded (2026-11-26), not started
- [ ] A palette entry or a tree row dragged onto the pane not in use — recorded (2026-11-26), not started: the drag
      is diagram-js's, begun on the canvas in use, which the other pane's canvas cannot take over
- [ ] More than two panes — recorded (2026-11-26), not started
- [ ] The split and its views restored after a reload — recorded (2026-11-26), not started
