---
title: User guide
description: A tour of la-gram's workbench, with its panels docked, floated and remembered, the toolbar, the la-gram menu and its messages.
---
# User guide

The workbench, part by part. This page is the tour: the panels and how to arrange them, the toolbar, la-gram's own
menu and its messages. The pages after it each take one part.

<figure markdown="span">
  ![The la-gram workbench with the Acme online shop open, its panels as they are at first: the toolbar at the top; on the left the model tree under its tab, Model, with the About panel under it; in the middle the canvas toolbar, under it the view's tab, How the shop serves its customers, with ＋ after it and full screen at its row's right end, and under that the diagram, Linked.Archi's mark at its bottom right; on the right the palette under its tab, Palette; and under the canvas a row of five tabs, Properties open, with maximize, fold and float at its right end, as the tree's and the palette's tabs have maximize and float.](../assets/screenshots/guide/index/workbench.png)
  <figcaption>The workbench with the example model open.</figcaption>
</figure>

## Panels {#panels}

At first, la-gram lays the panels out so:

| Where | What | Page |
|---|---|---|
| Top | the toolbar: la-gram's menu, the model's name, *File*, *Metamodels*, undo and redo, back and forward, *Split*, the view's viewpoint and presentation, the panel toggles, *Share* | this one |
| Left | the model tree, *Model*, with *About ‹type›* under it | [Model tree](model-tree.md), [Palette and About ‹type›](palette.md) |
| Middle | the views: the canvas toolbar, then a tab for each view open, ＋ after them and ⤢ at the row's right end ([Full screen](models-and-views.md#full-screen)), then the open one, a diagram, a catalog or a matrix | [Models and views](models-and-views.md#open-a-view), [Canvas](canvas.md), [Catalog and matrix](catalog-and-matrix.md) |
| Under the view | the tabs: *Properties*, *Validation*, *SPARQL Query*, *Graph*, *History* | [below](#bottom-tabs) |
| Right | the palette; at the far right, the RDF panel when it is shown | [Palette](palette.md), [RDF panel](rdf-panel.md) |

The toolbar stays at the top, and the view is never moved: the panels go around it. Every other panel can be
docked elsewhere ([Docking](#docking)), floated over the workspace ([Floating](#floating)), folded or maximized
([Folding and maximizing](#folding-and-maximizing)), and la-gram keeps the arrangement for next time
([Remembered, and reset](#arrangement)).

Three toggles at the right of the toolbar show and hide the side panels, wherever they are:

| Toggle | Panel | At first |
|---|---|---|
| ☰ Model | the model tree | **shown** |
| ▦ Palette | the palette | **shown** |
| { } RDF | the RDF panel | **hidden** (shown with [`?rdf=1`](../reference/url-parameters.md)) |

Each toggle is pressed while its panel shows. A hidden panel keeps its place: shown again, it is back there, at
the size it had, beside the view, among other tabs or floating. Which panels are shown is kept with the rest.

1. Click { } *RDF* in the toolbar: the RDF panel opens at the right, beside the palette.
2. Click ▦ *Palette*: the palette hides, and the canvas takes its room.
3. Click both again to put them back as they were.

## Tabs {#bottom-tabs}

Every panel but the views has a tab, and panels docked together share a row of tabs; the views have tabs of their
own, each naming the view it shows ([Open a view](models-and-views.md#open-a-view)). At first the row under the
canvas has five: *Properties*, *Validation* (with the number of violations on it), *SPARQL Query*, *Graph* and
*History*. A module adds its own there: Git storage adds *Git* for a model in Git, and *Conflicts* while a merge
has any left to choose. A panel's tab cannot be closed.

Click a tab to open its panel. Each row keeps its open tab, the next time too. At the row's right end are its
buttons, each saying what it does when you point at it:

| Button | Does |
|---|---|
| ⤢ / ⤡ | maximizes the panel over the workspace, and restores it ([Folding and maximizing](#folding-and-maximizing)) |
| ▾ / ▴ | folds the panel to its tabs, and unfolds it, where it lies above or under another |
| ⧉ | floats the open panel over the workspace ([Floating](#floating)) |

When a row's tabs do not fit, the ones left over go into ∨ at its end, with their number: choose one there to open
it. From a tab, ++left++ and ++right++ (or ++up++ and ++down++), ++home++ and ++end++ move along the row, and
++enter++ or ++space++ opens the tab. A screen reader reads a tab's mark with its name: *Validation, 3 violations*.

1. Select an element on the canvas.
2. Click *Graph*: its relationships are drawn around it.
3. Click *Properties* to go back to its properties.

## Docking {#docking}

Drag a panel by its tab to dock it elsewhere. While you drag, a shaded area shows where it will land:

| Drop it on | It becomes |
|---|---|
| another row of tabs | a tab there, open |
| the left, right, top or bottom part of a panel, or of the view | a panel of its own on that side, sharing that one's room |
| the very edge of the workspace | a panel of its own along that whole edge |

Drag the empty part of a row, right of its tabs, to move all of its panels together. The view takes no tabs:
dropped on its middle, a tab goes back where it was. The other panels keep their sizes, and the view takes the
difference.

Docked at the workspace's top or bottom edge, a panel keeps the height it had above or under the canvas, or
floating; at its left or right edge, the width it had beside the canvas, or floating. Otherwise it takes an equal
share of the workspace.

1. Drag the *SPARQL Query* tab onto the right part of the canvas: it docks beside the canvas, the two sharing its
   room.
2. Drag the *Palette* tab onto the row of tabs under the canvas: the palette is a tab there.
3. Choose [*Reset the panels…*](#arrangement) in la-gram's menu to put them back.

## Resizing {#resizing}

Drag the line between two panels to resize them; the pointer changes over it. The view takes what the others give
or take, and keeps at least 240 × 160 px. The model tree keeps at least 160 px of its width, the palette 180, the
RDF panel 280, and a row of tabs 120 px of its height. When the window is resized, the panels keep their sizes and
the view takes the difference. *About ‹type›* is resized by its top edge, under the tree.

1. Point at the line between the model tree and the canvas; the pointer changes.
2. Drag it right to widen the tree.

## Folding and maximizing {#folding-and-maximizing}

| To | Do |
|---|---|
| fold a panel to its tabs | click its open tab, or ▾ at its row's right end (*Fold the panel*) |
| unfold it | click any of its tabs, or ▴ |
| maximize it over the workspace | ⤢, or double-click the empty part of its row |
| restore it | ⤡, ++esc++, double-click the row again, or fold it |

A panel folds where it lies above or under another; panels side by side in its row fold with it. At first the
model tree, the palette and the RDF panel take the workspace's whole height, so they have no ▾. Folding is
remembered; a maximized panel is not, so la-gram starts with none.

One panel is maximized at a time, the views' [full screen](models-and-views.md#full-screen) included. Showing or
hiding a side panel restores it, and so does opening a view, unless the RDF panel is the one maximized or the views
are full screen. A floating panel stays over a maximized one.

1. Click *Properties* while it is open: the tabs fold to their row.
2. Click it again: they unfold.
3. Double-click the empty part of their row: they fill the workspace. Press ++esc++ to restore them.

## Floating {#floating}

| To | Do |
|---|---|
| float a panel over the workspace | ⧉ at its row's right end (*Float the panel over the workspace*), or drag its tab out with ++shift++ held |
| move it | drag the empty part of its row |
| resize it | drag its edges or corners |
| dock it again | drag its tab onto a row of tabs, or a part of a panel, as in [Docking](#docking) |

⧉ floats the open panel at the size it had, at least 320 × 240 px; its row's other panels stay docked. A floating
panel stays inside the window, and over the rest of the workspace. It has no ⤢, and the view does not float. Hidden
and shown again, it floats where it was; after a reload too.

1. Click *Graph*, then ⧉: the Graph tab floats over the canvas.
2. Drag the empty part of its row to move it, and a corner to resize it.
3. Drag its tab onto the row of tabs under the canvas: it is docked there again.

## Remembered, and reset {#arrangement}

la-gram keeps the arrangement in this browser and puts it back next time: where each panel is docked or floats, its
size, the tab open in each row, what is folded, and which side panels are shown. It does not keep a maximized panel.
While the window is narrow ([Side panels](#narrow-side-panels)), it keeps the arrangement as it was wide: what you
change then is kept once the window is wide again.

- A module's tab goes back to its place when the module is on. While the module is off, the rest is put back
  without it.
- An arrangement that cannot be put back gives way to the first one, and a message says so once: *The panels were
  put back as they are at first: the arrangement kept could not be restored.*
- The desktop app keeps its own, as each browser does ([Data kept on your machine](../reference/stored-data.md#arrangement)).

*Reset the panels…* in la-gram's menu puts the first arrangement back: the model tree and the palette shown, the
tabs under the canvas, nothing floating, and every size the first one. It cannot be undone, so it asks first.

1. Choose *la-gram › Reset the panels…*.
2. Choose *Reset the panels*: the panels are as at first.

## The la-gram menu {#la-gram-menu}

The icon and name at the top left, la-gram ▾, open la-gram's menu. Its pages open in a new tab (in the
desktop app, in your web browser).

| Part | Entries |
|---|---|
| la-gram | *About la-gram*, *Keyboard shortcuts*, *Reset the panels…* ([Remembered, and reset](#arrangement)) |
| Guides | *la-gram documentation*, *Linked.Archi documentation*, *Quick start*, *Modelling guide*, *ArchiMate 4.0 primer*, *Names, labels and pictures per audience*, *Metamodel catalogue* |
| la-gram's pages | *Download the desktop app…* (a dialog), *la-gram: what it does (README)*, *Source code*, *Report a problem or an idea* (the issue tracker; reporting needs a GitHub account) |

*la-gram documentation* opens these pages, as published on app.linked.archi, wherever la-gram runs —
another installation, the desktop app or your own machine: https://app.linked.archi/la-gram/docs/, and
from the alpha (https://app.linked.archi/la-gram-alpha/) the alpha's,
https://app.linked.archi/la-gram-alpha/docs/. So does the link at the end of *Keyboard shortcuts*.
The other guides are Linked.Archi's, on [meta.linked.archi](https://meta.linked.archi/docs/): how to model,
and the languages.

*Download the desktop app…* opens a dialog with a link to each platform's app of the latest release,
those for this computer first (on a Mac, *For this computer*: *macOS (Apple silicon)*, *macOS (Intel)*),
then *The first time* — how to open an app that is not signed — and links to *Opening it, in the
documentation*, *SHA-256 checksums* and *Every release, on GitHub*
([Desktop app](../getting-started/desktop.md#download)).

1. Click la-gram ▾ at the top left.
2. Choose *Quick start*: Linked.Archi's quick start opens in a new tab.
3. Choose *Download the desktop app…*, then your platform's: the app downloads.

## About la-gram {#about-la-gram}

*About la-gram* shows the version (*Development build* for a build from a checkout), where it runs
(*Web — Chrome 156*, say, or *Desktop app — Electron* and its version), the metamodels loaded, the snapshot of the
bundled metamodels, the licence and the open-source components it is built with. *Third-party licences*
opens the licences of every package built into la-gram, with their texts: in the web app, the copy beside
it; in the desktop app, the published web app's, in your browser. *Copy version info* copies one line of it
for a problem report.

1. Choose *la-gram › About la-gram*.
2. Choose *Copy version info*, and paste the line into your report:

```text
la-gram 0.1.0 · Web — Chrome 156 · metamodels: ArchiMate 4.0 Metamodel · bundled metamodels: e4882df07d49
```

In the desktop app, the menu bar has an About panel of the system's too
([Desktop app](../getting-started/desktop.md#menu-bar)).

## Keyboard shortcuts {#keyboard-shortcuts}

*Keyboard shortcuts* lists the keys and mouse gestures by where they work, with ⌘, ⌥ and ⇧ on a Mac and
Ctrl, Alt and Shift elsewhere. Every key is in [Keyboard and mouse](../reference/keyboard.md), which the
dialog's last line, *Keyboard and mouse, in the documentation*, opens.

=== "Windows and Linux"

    | Keys | Does |
    |---|---|
    | ++ctrl+z++ | undo |
    | ++ctrl+y++ or ++ctrl+shift+z++ | redo |
    | ++f2++ or double-click | rename the selected element or relationship |
    | ++alt+left++ / ++alt+right++ | the view before, the view after |
    | ++ctrl+enter++ | run the SPARQL query |

=== "macOS"

    | Keys | Does |
    |---|---|
    | ++cmd+z++ | undo |
    | ++cmd+y++ or ++shift+cmd+z++ | redo |
    | ++f2++ or double-click | rename the selected element or relationship |
    | ++option+left++ / ++option+right++ | the view before, the view after |
    | ++cmd+enter++ | run the SPARQL query |

1. Choose *la-gram › Keyboard shortcuts*.
2. Press ++esc++ to close it.

## Narrow windows {#narrow-windows}

In a narrow window la-gram cuts nothing off: what has no room goes where you can still reach it.

### The toolbar {#narrow-toolbar}

The toolbar holds everything from **960 px** wide. As it narrows, it makes room in steps:

| Toolbar width | The toolbar |
|---|---|
| 1680 px or less | the *Viewpoint* and *Presentation* selectors narrow |
| 1500 px or less | the selectors lose their names (*Viewpoint*, *Presentation*) |
| 1340 px or less | the panel toggles lose their words: ☰, ▦ and { } alone, and the selectors narrow again |
| 1150 px or less | the selectors narrow once more |

Narrower still, it takes the next step whenever what it shows does not fit. At what width depends on the room's name
and whether the loaded metamodels have presentations; a long model name is cut short first:

| Step | The toolbar |
|---|---|
| 1 | la-gram's menu shows its icon alone, and *Share* its dot — with who is in the room |
| 2 | *Presentation* moves into ⋯ |
| 3 | *Viewpoint* moves into ⋯ |
| 4 | the panel toggles move into ⋯ |
| 5 | ← and → and the split button move into ⋯ |
| 6 | *Metamodels* moves into ⋯ |
| 7 | the model's name goes; its ● for unsaved changes stays |

la-gram's menu, *File*, undo and redo, ⋯ and *Share* always stay. Widening gives each step back. Each control says
what it is when you point at it.

In a room, the words after the room's name, such as *offline, changes not sent*, never cost the toolbar a step.
Where they do not fit, the toolbar leaves out *changes not sent* first, then the rest. The indicator's dot and
its tooltip say the same at every width ([Collaboration](collaboration.md#share)).

⋯ (*More*), at the toolbar's right end, lists what the toolbar has no room for, in the toolbar's order: *Metamodels*;
*Back to ‹view›* and *Forward to ‹view›*; *Split*, *Viewpoint* and *Presentation*; then *Model tree*, *Palette* and
*RDF panel*, ✓ while shown. *Metamodels*, *Split*, *Viewpoint* and *Presentation* are each a section that opens under
its entry, ✓ by *Sync selection* while it is on and by the viewpoint and the presentation in force. → or ++enter++
opens a section, ← or ++esc++ closes it, and ++esc++ closes ⋯. A menu opened near the window's right edge opens
leftwards, inside the window.

!!! example "On a laptop screen"

    At 1280 px wide, the toolbar shows ☰, ▦ and { } without *Model*, *Palette* and *RDF*, and the
    selectors without their names. Pointing at { } says *Show the model as RDF (Turtle) on the right*.
    At 760 px, with ArchiMate 4.0 loaded, *Presentation* and *Viewpoint* are in ⋯: choose ⋯, then
    *Viewpoint*, then a viewpoint.

### Side panels {#narrow-side-panels}

Narrower than **1100 px**, the model tree, the palette and the RDF panel lie over the workspace instead of in it, each
against its own edge, wherever they are docked when it is wide: the tree on the left, the palette and the RDF panel on
the right. The other panels stay as they are docked, and the view takes the room the side panels leave. Narrowing the
window to that closes them; ☰, ▦ and { }, or their entries in ⋯, open them over the workspace and close them. A
maximized panel, and the views' [full screen](models-and-views.md#full-screen), cover them too: opening or closing one
restores it. Widening the window again puts back where they are docked the panels that were shown before. A panel over
the workspace is resized by its inner edge, up to the window's width less 48 px.

1. Make the window 1000 px wide: the model tree and the palette close, and the canvas takes their room.
2. Click ☰: the model tree opens over the canvas's left edge.
3. Make the window wide again: the tree and the palette are back where they were docked.

### Canvas toolbar and tabs {#narrow-canvas}

The canvas toolbar keeps to one row, moving the buttons it has no room for into ▾ beside *Arrange view…*
([When it is narrow](canvas.md#toolbar-narrow)). A row of tabs keeps to one line, the tabs it has no room for in ∨ at
its end ([Tabs](#bottom-tabs)), and its buttons at its right end. So does a row of the views' tabs, ＋ staying after
the tabs it shows, and ⤢ at its right end.

## Window title {#window-title}

The browser tab and the window are titled by the open model: `Acme online shop — la-gram`, with a • in
front while it has unsaved changes (`• Acme online shop — la-gram`). Before the app has started, the
title is `la-gram — Semantic Modeller for Enterprise and IT Architecture`.

## Messages {#messages}

What la-gram did, or could not do, it says in a short message in the bottom right corner of the window: an
info, warning or error. Info and warning messages go after 4 seconds, errors after 8, and need not be
dismissed. What a [Git action did](git.md#messages), and what an
[import or an export of an ArchiMate exchange file](files.md#import-archimate-exchange) says, stays until
you close it with its ×.

Several messages stack, the newest last. Together they take at most two fifths of the window's height, so
that what is under them shows above them: past that the stack scrolls, to the newest as one is added, and a
message's × stays in view while any of the message is.

| Level | For example |
|---|---|
| info | *Checkpoint saved*, *IRI copied*, *Loaded ArchiMate 3.2* |
| warning | *Open a diagram view to export it.* |
| error | a deployment configuration that failed its check, with *Git storage is off until it is fixed.* |

1. Right-click an element on the canvas and choose *Copy IRI*.
2. The message *IRI copied* shows, and goes.
