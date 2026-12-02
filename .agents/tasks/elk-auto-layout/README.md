# Automatic layout with ELK

Implemented on 2026-11-15. [Req 21](../../specs/la-gram/requirements.md#requirement-21-automatic-layout-la-gram),
the [layout design](../../specs/la-gram/design.md#automatic-layout), and the
[canvas guide](../../../docs-site/guide/canvas.md#arrange-view) describe the current behavior.

The metamodel manifest names the layout bands with `arch:diagramGroupOrder` (meta DD-36). This lets the
ArchiMate 3.2 layout combine the Motivation aspect with layers while keeping the palette's grouping independent.
Elements without a band take the most frequent band among their children or neighbors. ELK returns bounds and
routes relative to the root, so deeply nested placements are written using the same coordinate system as the view.

Run `npm run bench -- --layout` to qualify large diagrams. The benchmark covers 100, 500, and 2,000 elements.
The initial 500-element case spent 14.5 seconds preserving input order inside bands. The layout now chooses its
effort by diagram size. Minimizing the time spent writing layout results and redrawing the canvas is recorded in
[Queued next](../../specs/la-gram/tasks.md#queued-next-2026-10-10).
