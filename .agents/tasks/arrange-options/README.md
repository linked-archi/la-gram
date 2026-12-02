# Arrange options: relationships only, align and distribute, sizes, the grid

Implemented on 2026-11-15. See [Req 22](../../specs/la-gram/requirements.md#requirement-22-align-size-and-route-la-gram)
and the [canvas guide](../../../docs-site/guide/canvas.md#arrange-relationships) for the current controls.

## Goal

*Arrange view…* lays out a whole diagram. These commands tidy the existing placement in one undo step.

1. **Arrange relationships.** Route the selected lines and lines touching selected placements, or the whole view.
   The placements and any other lines stay where they are.
2. **Align and distribute.** Align left, centre, right, top, middle, bottom — to the selection's bounding box;
   distribute horizontally or vertically — equal gaps, the outermost two staying. And align to a grid: the top-left
   corner to the nearest grid line, on x, y or both.
3. **Sizes.** Match width, height or both to the largest, smallest, or median of the selection. A placement
   can also be resized to its default or fitted to its text. Each keeps its centre and a container keeps enough
   room for its contents.

## Decided (2026-11-15)

- **Two ways in.** Dialogs, one per kind — *Arrange view…*, *Arrange relationships…*, *Align to grid…*,
  *Sizes…* — from the toolbar's arrange menu and the canvas's right-click menu; and quick actions, a row of buttons
  in the canvas toolbar acting at once on the selection: align ×6, distribute ×2, match width, height and size,
  default size, align to grid, arrange relationships.
- **Quick actions use the dialogs' last settings**, remembered per browser as *Arrange view…*'s are: match size to
  what *Sizes…* last chose (largest at first), align to grid with *Align to grid…*'s grid and axis (20 px, both, at
  first).
- **"Somewhere in the middle" is the median.**
- **The router is la-gram's own**, an orthogonal router around the elements, deterministic, no new dependency —
  ELK cannot route without placing, and libavoid would bring an LGPL licence and a large WebAssembly file.

## Files

- [Design](design.md) for the command and router.
- [Implementation record](tasks.md) for qualification and open work.
