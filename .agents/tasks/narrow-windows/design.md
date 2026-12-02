# Narrow windows — design

## NW-DD-1 The bar measures what fits (NW-1–NW-4)

`AppToolbar` has a step, 0 to 7 (`STEPS`): 0 everything; 1 compact (la-gram's icon alone, *Share*'s dot); 2
*Presentation* in ⋯; 3 *Viewpoint*; 4 the panel toggles; 5 back, forward, *New view*, *Split*; 6 *Metamodels*;
7 the model's name. `fit()` draws step 0, then the next while the bar's content is wider than the bar
(`scrollWidth > clientWidth`), each step awaited in a microtask, so nothing is painted between them. It runs when a
`ResizeObserver` sees the bar change size — the bar is 40 px high and as wide as the window, so what `fit` draws
never changes the size observed — and after an update of anything but the step and the open menus. Without a
`ResizeObserver` (jsdom) it runs after updates, and the bar never overflows there.

Why measured: what the bar shows varies — *Presentation* comes with some metamodels only, a model's or a room's name
is long or short — so set widths either cut off or give up room for nothing. Why steps in a fixed order: the bar
keeps its shape, and what goes last is what is used most. The window-width steps of Req 15.7 become steps of the
bar's own width (`container-type: inline-size`), so a host that gives la-gram part of a window gets them too.

## NW-DD-2 ⋯ is one menu, its sections opening in place (NW-5, NW-6)

Its sections expand under their entry, not beside it: at the right edge, and in a window of 400 px, a submenu
beside would leave the window. Each section's entries are the bar's own (`_metamodelEntries`, `_newViewEntries`,
`_splitEntries`), so a pick sends the same `toolbar-command`. A top-level menu, or a File submenu, is moved inside
the window after it opens (`_keepInView`): leftwards from its right edge, or under its entry.

## NW-DD-3 The canvas toolbar folds into Arrange (NW-7, NW-8)

`CanvasToolbar` has a fold, 0 to 3. `fit()` draws fold 0, then the next while the toolbar's last button is on a
lower row than its first. The width is observed on a zero-high ruler across the toolbar, not the toolbar itself:
folding changes the toolbar's height, and a `ResizeObserver` that sees the size it reacts to change again in the same
frame reports a loop. Folded groups are sections of the ▾ menu beside *Arrange view*, after its dialogs, their
entries the buttons' (glyph, name, title, enabled by the same counts), sending the same events.

## NW-DD-4 The side panels lie over the canvas below 1100 px (NW-9–NW-11)

`AppShell` observes its own width and sets `narrow` below 1100 px (`NARROW_SHELL`), announcing a change
(`shell-narrow`). Narrow, the side columns are 0 wide and each shown side panel is placed over rows 2–3 of the grid,
against its edge (`justify-self`), as wide as its width, with a shadow; the palette steps in from the right by the
RDF panel's width when both are shown, as it sits beside it otherwise. `mount-ui` closes the panels when the shell
becomes narrow, keeping which were shown, and shows them again when it becomes wide — the toolbar's toggles follow,
as `setExplorerOpen`, `setPaletteOpen` and `setRdfPanelOpen` set both.

Why over and not beside: the canvas keeps its width and the diagram does not move when a panel opens. Why closed on
narrowing: at 900 px the tree and the palette leave the canvas 390 px. Why no closing on a click elsewhere: the tree
and the RDF panel follow what is selected on the canvas, so a click there is how they are used.

## NW-DD-5 The tabs scroll (NW-12)

The tabs are in a strip of their own (`role="tablist"`), each `white-space: nowrap`, the strip scrolling sideways;
*Maximize* and *Fold* stay outside it. The open tab is scrolled into view when it changes.
