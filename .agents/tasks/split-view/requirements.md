# Requirements: split view

In la-gram's specification: Requirement 24, *Split view*.

**SV-1. Splitting.** The top bar's *Split* button, beside the *View* list's ＋, opens a menu: *Side by side* (the
panes left and right of a divider), *One above the other* (above and below one), *Close split*, and *Sync selection*
(SV-8). Splitting, the new pane shows the view in use and is the pane in use. Split, the other orientation turns the
panes; *Close split* closes the pane not in use. The menu marks the orientation in force.

**SV-2. The divider.** Dragged, it shares the room between the panes, neither less than 15% of it; with the keyboard
on the focused divider, ← → (or ↑ ↓) move it by 5%. A double-click shares the room equally. The orientation and the
divider's place are remembered per browser.

**SV-3. The pane in use.** The pane last pressed or focused is the pane in use; it is marked (its
header and an outline in the accent colour). Everything about the open view follows it: the *View* list, the
viewpoint, *Back* and *Forward* (each pane its own history), undo and redo (each pane its own steps), the keys
(Delete, copy, paste, arrows), the canvas toolbar, the palette (its viewpoint and where it places), the model tree's
*In the open view*, the property panel, the RDF panel's view scope, the Validation tab's open-view scope, search on
the canvas, *Export*, and the view collaborators see one in. Opening a view — from the *View* list, the model tree,
a reference, *Back*/*Forward*, a concept revealed — opens it in the pane in use.

**SV-4. Headers.** Split, each pane has a header: the view's name — a catalogue's or a matrix's with its kind — and
× (*Close this pane*). Closing a pane leaves the other, in use, as the one pane. One pane has no header: the canvas
looks as it does unsplit.

**SV-5. Open beside.** *Open beside* in the right-click menu of a view in the model tree and of a view reference on
the canvas opens the view in the pane not in use, and puts that pane in use; not split, it splits first — the
orientation last used, side by side at first.

**SV-6. Any view, either pane.** A diagram, a catalogue or a matrix in either pane, and one view in both — each pane
with its own zoom, scroll and selection.

**SV-7. Kept up to date.** A change — made in either pane, from a panel, by a collaborator, by undo, from Git — shows
in both panes at once. A view renamed renames its header. A view deleted closes the pane that showed it; in the pane
in use, another view opens as it does unsplit.

**SV-8. Sync selection.** On (the default), what is selected in the pane in use is outlined in the other pane where
it is drawn — every placement of an element, every line of a relationship — and a catalogue there marks its row. Off,
nothing is outlined. Remembered per browser.

**SV-9. When it closes.** Another model opened — a file, a new model, from Git, a link, a room — closes the split,
leaving one pane. The model moved to another namespace keeps both panes, on their views under their new IRIs. A
reload opens one pane.

**SV-10. Large views.** A large diagram opened in a pane opens under the loader (Req 11.13).
