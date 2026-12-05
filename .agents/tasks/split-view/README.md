# Split view

Implemented on 2026-11-26 for la-gram 0.4.0. See [Two views at once](../../../docs-site/guide/models-and-views.md#split-view)
for current behavior.

## Goal

A modeller can work in either pane while looking at a pair of views or two parts of one large diagram.

## What was decided

Decision confirmed on 2026-11-26:

1. **Ways in**: a *Split* button beside the *View* list's ＋ in the top bar, its menu *Side by side*, *One above the
   other* and *Close split*; and *Open beside* in the right-click menu of a view in the model tree and of a view
   reference on the canvas, which opens that view in the other pane, splitting first if need be. No keyboard
   shortcut.
2. **The new pane shows the same view**, and is the pane in use; another view is then opened in it as views are
   opened now.
3. **Any kind of view in either pane**: diagrams, catalogues, matrices — and one view in both.
4. **The selection in one pane is outlined in the other**, where it is drawn; *Sync selection* in the *Split* menu
   switches that off. On by default, remembered per browser.
5. **Remembered per browser**: the orientation and where the divider is. The split closes when another model opens;
   a reload opens one pane, as now.

The [follow-up checklist](tasks.md#later) records cross-pane drag and drop, more than two panes, and restoring
the split after reload.

## Files

- [Requirements](requirements.md) for what the split does (SV-n).
- [Design](design.md) for the pane and selection decisions (SV-DD-n).
- [Implementation record](tasks.md) for the tests and open work.
