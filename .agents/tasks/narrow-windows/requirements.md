# Narrow windows — requirements

See [Req 15.7 and 15.13–15.15](../../specs/la-gram/requirements.md) for the corresponding la-gram requirements.

## The top toolbar

- **NW-1** Nothing in the toolbar is cut off at any width down to 360 px, and every command it offers stays
  reachable: in the bar, or in *More* (⋯) at its right end, which is shown only while something is in it.
- **NW-2** The bar makes room in steps, in this order, each kept by those after it: the selectors narrow, lose their
  names, and the panel toggles their words (as before, by the bar's own width); la-gram's menu shows its icon alone
  and *Share* its dot and the collaborators' initials (each still named on hover and to assistive technology);
  *Presentation*, then *Viewpoint*, go into ⋯; then the panel toggles; then back, forward, *New view* and *Split*;
  then *Metamodels*; then the model's name, its unsaved-changes dot staying.
- **NW-3** The bar takes the first step that makes it fit, measured as the bar is resized and as what it shows
  changes (a longer model name, a room), not at set window widths.
- **NW-4** Always in the bar: la-gram's menu, *File*, undo and redo, the view selector (narrowing to what is left),
  ⋯ when it has anything, and *Share* — a button, reached with the keyboard too.
- **NW-5** In ⋯, in the bar's order: *Metamodels*, *Back to …*, *Forward to …*, *New view*, *Split*, *Viewpoint*,
  *Presentation* — each a section that opens in place, its entries what the bar's menu or selector has, the one in
  force ticked — then *Model tree*, *Palette* and *RDF panel*, ticked while shown. Each does what the bar's does.
  Esc or ← closes an open section; Esc closes the menu.
- **NW-6** A menu opened near the window's right edge opens leftwards, inside the window; a submenu with room on
  neither side opens under its entry.

## The canvas toolbar

- **NW-7** The canvas toolbar keeps to one row while it can: what does not fit goes into the ▾ beside *Arrange
  view*, in steps — the align and distribute buttons; then the size buttons, *Fit to text* with its ways, *Align to
  grid* and *Arrange relationships*; then *Line shape* and *Order*, as sections of the menu. Each entry does what its
  button does and is enabled as it is. Narrower than its smallest step, the toolbar wraps.
- **NW-8** The step is measured as the toolbar's width changes — the window, the side panels, the split.

## The side panels

- **NW-9** While la-gram is narrower than 1100 px, the model tree, the palette and the RDF panel lie over the canvas,
  each against its own edge with a shadow, instead of taking columns beside it: the canvas keeps la-gram's width.
- **NW-10** Becoming narrower than 1100 px closes the side panels; becoming wider again opens those that were open
  before. A side panel opened meanwhile stays open until closed with its toggle.
- **NW-11** A side panel lying over the canvas is resized by its inner edge as before, up to la-gram's width less
  48 px.

## The bottom panel

- **NW-12** The bottom panel's tabs keep each label on one line. When they do not fit, the tab strip scrolls
  sideways, the open tab scrolled into view; *Maximize* and *Fold* stay at its right end.
