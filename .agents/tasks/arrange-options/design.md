# Design

## One command for all of them

Each option computes, from the shapes on the canvas, moves (a delta per shape), resizes (new bounds per shape) and
routes (waypoints per line), then runs them as one diagram-js command, `la.arrange.apply`, whose `preExecute` calls
`modeling.moveShape`, `modeling.resizeShape` and `modeling.updateWaypoints`. So:

- **one undo step** — nested commands share the outer command's id;
- **the model is written as a drag writes it** — the canvas's `shape.move` / `shape.resize` /
  `connection.updateWaypoints` hooks record the bounds and routes in the store, nested in the same step;
- **lines follow as after a drag** — moving or resizing an element keeps its lines' bends and re-docks their ends
  (`connection-docking.ts`).

The geometry is pure functions (`src/layout/arrange-geometry.ts`), tested apart from the canvas; the router too
(`src/layout/orthogonal-router.ts`).

## What is acted on

Geometry commands act on selected elements and figures. A placement whose container is selected moves with
the container. With no selection, *Align to grid*, *Default size* and *Fit to text* act on the whole view.
Align and match require at least two placements and distribute requires at least three. Geometry commands
skip placements held by a collaborator.

## Align and distribute

- Left: every box's left edge to the leftmost; centre: every centre to the bounding box's centre; right, top,
  middle, bottom likewise.
- Distribute: sorted by centre along the axis, the first and the last stay, the gaps between neighbours made equal;
  where the boxes are wider together than the span, they are spaced by equal centre distances instead.
- Grid: each box's top-left corner to the nearest multiple of the grid, on x, y or both; a container first, then
  what is in it, from where moving the container put it.

## Sizes

- Largest, smallest, median (of an even number, the mean of the middle two, rounded) of the boxes' widths, heights
  or both; each box keeps its centre. A container is never made smaller than the bounding box of what it holds,
  with its padding.
- Default: each element to its type's default (`arch-vis:defaultWidth` / `defaultHeight`, else 120 × 55), each
  figure to its kind's (`FIGURE_SIZES`).

## Relationships only — the router

*Arrange relationships* routes selected lines and lines touching selected placements. With no selection or
an explicit whole-view request, it routes all eligible lines. It routes lines between placements, including
connectors from figures. It skips locked lines and keeps the existing routes between overlapping or nested
placements. When routing part of a view, the other lines are obstacles for crossings, docking and channels.

The orthogonal router searches a visibility graph around inflated placement bounds. Its costs favor fewer
bends, clearance at bends, fewer crossings, and docking near the middle of a side. Straight lines can share
a docking level on facing sides. The router spreads lines sharing a docking point or channel and keeps each
adjustment only if it preserves clearance. Fixed ordering and bounded search keep repeat runs predictable.

See [Arrange options](../../specs/la-gram/design.md#arrange-options) for routing costs, kept lines, and the
placement threshold at which *Arrange view* keeps the ELK routes.

## Where

- Canvas toolbar: the arrange menu (four dialogs) replaces *Arrange view…*'s button; then the quick actions, each
  disabled while the selection is too small for it.
- Right-click on the empty canvas: the four dialogs, after *Arrange view…*.
- Settings: `la-gram:arrange-grid` (grid, axis), `la-gram:arrange-sizes` (reference, dimension).
