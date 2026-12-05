# Narrow windows

Implemented on 2026-11-29. See the [narrow windows guide](../../../docs-site/guide/index.md#narrow-windows)
for current behavior.

## Goal

Keep commands reachable on a narrow window and leave room for the canvas when side panels are open.

## What was decided

Decision confirmed on 2026-11-29:

1. **The top toolbar cuts nothing off.** What does not fit goes into a *More* menu (⋯) at its right end, in the bar's
   order: the selectors as sections (*Viewpoint*, *Presentation*), the panel toggles as entries ticked while the panel
   is shown. The bar measures what fits as it is resized, rather than at set widths; its steps at set widths stay as
   its first steps. la-gram's menu, *File*, undo and redo, the view selector, ⋯ and *Share* always stay — la-gram's
   menu as its icon and *Share* as its dot when room is short. Menus near the right edge open within the window.
2. **The canvas toolbar keeps one row** as long as it can: what does not fit folds into the ▾ beside *Arrange view*,
   in steps — align and distribute first, then the sizes, the grid and relationships, then line shape and order.
   Narrower still, it wraps rather than cut anything off.
3. **Below 1100 px the side panels lie over the canvas**, not beside it: the canvas keeps the window's width, and the
   model tree, the palette and the RDF panel open over its edges when toggled. Narrowing the window to that closes
   them, widening it again opens those that were open.
4. **The bottom panel's tabs stay on one line** and scroll sideways when they do not fit.
5. la-gram only: no kernel change.

## Files

- [Requirements](requirements.md) for what each part does (NW-n).
- [Design](design.md) for decisions NW-DD-1–NW-DD-5.
- [Implementation record](tasks.md) for qualification and the remaining Properties tab limitation.
