# Tasks

- [x] `arrange-geometry.ts`: align, distribute, grid, sizes — pure, tested (*arrange-geometry.test*)
- [x] `la.arrange.apply`: one command — moves, resizes, routes — one undo step; canvas methods for each option
      (*canvas-arrange.test*)
- [x] Quick actions in the canvas toolbar, enabled by the selection (*canvas-toolbar.test*)
- [x] The arrange menu and the dialogs: *Arrange relationships…*, *Align to grid…*, *Sizes…*; right-click menu
      (*workbench.test*)
- [x] Settings remembered: grid and axis, sizes' reference and dimension
- [x] `orthogonal-router.ts`: the router — tested (*orthogonal-router.test*); measured: 200 lines among 100 boxes
      40 ms, 1 000 among 500 0.35–1.8 s, 4 000 among 2 000 4.4 s, none through a box
- [x] Specs: Req 22, key design decision 23, change log, limitation 14; README; docs-site (*Tidy a diagram*, stored
      data); build

## Where it stopped

2026-11-15: done. The router revised the same day — fewest bends first, straight between facing elements, bends
clear of the elements in the middle of their gap, fewer crossings; measured with every pair of a dense grid and of
ELK's layout of 500 elements: 0 segments through an element, crossings 21% fewer for 5–15% more bends. Then:
a small element beside a large one docks at its middle (the shared straight dock is the smaller's middle, within the
middle half of its side); ends and channel segments ordered by which way and how soon each turns off; a bend
within 24 px of the line's own element costs a second bend; *Arrange view* routes with the router up to 500
elements; a U only comes nearer its ends, and one returning to its level is flattened; every line on a side ordered to
cross least — one turning up docks above the straight ones — before docking near the middle; then (same day) a
turning line placed only against the straight lines its turn would cross, the lines placed in one order by least
squares, 12, 6 or 4 px apart, docked again after the channels: on one tall element's lines to four others, 1 case in
242 crosses (15 before); over 150 random diagrams 3% fewer crossings, no two lines on one dock (38 before). Left: a
line whose first turn is a short jog and whose next turns the other way is placed by the jog. Not done: the router in the layout worker (it pauses the canvas up to 2 s per 1 000 lines);
a benchmark row for *Arrange relationships* in `npm run bench -- --layout`.
