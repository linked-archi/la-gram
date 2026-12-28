---
title: Desktop app
description: How to download, open and use la-gram's desktop app on macOS, Windows and Linux.
---
# Desktop app

The same app as the web one, as a desktop application (Electron). It carries everything it needs, the
bundled metamodels included, so it works offline and needs nothing installed, not even Node.

## Download {#download}

The latest release's apps:

| Platform | Download | Inside it |
|---|---|---|
| macOS, Apple silicon | [la-gram-darwin-arm64.zip](https://app.linked.archi/la-gram/downloads/la-gram-darwin-arm64.zip) | `la-gram-darwin-arm64/la-gram.app` |
| macOS, Intel | [la-gram-darwin-x64.zip](https://app.linked.archi/la-gram/downloads/la-gram-darwin-x64.zip) | `la-gram-darwin-x64/la-gram.app` |
| Windows x64 | [la-gram-win32-x64.zip](https://app.linked.archi/la-gram/downloads/la-gram-win32-x64.zip) | `la-gram-win32-x64/la-gram.exe` |
| Linux x64 | [la-gram-linux-x64.tar.gz](https://app.linked.archi/la-gram/downloads/la-gram-linux-x64.tar.gz) | `la-gram-linux-x64/la-gram` |
| Linux arm64 | [la-gram-linux-arm64.tar.gz](https://app.linked.archi/la-gram/downloads/la-gram-linux-arm64.tar.gz) | `la-gram-linux-arm64/la-gram` |

Unzip it (on Linux, `tar -xzf` it) and open the app. On macOS, `la-gram.app` can be moved to
Applications first. *About la-gram* says which version it is.

The same links are in la-gram's menu: *Download the desktop app…* lists them, this computer's first
([The la-gram menu](../guide/index.md#la-gram-menu)). Each release replaces these files, so the links
always give the latest. [SHA256SUMS.txt](https://app.linked.archi/la-gram/downloads/SHA256SUMS.txt) has their SHA-256 sums; check a download
with it, in the folder you downloaded to:

```bash
curl -fsSO https://app.linked.archi/la-gram/downloads/SHA256SUMS.txt
sha256sum --check --ignore-missing SHA256SUMS.txt   # on macOS: shasum -a 256 --check --ignore-missing SHA256SUMS.txt
```

Every release's apps, named with their versions (`la-gram-0.2.0-darwin-arm64.zip`), pre-releases too,
are on the project's
[Releases page](https://github.com/linked-archi/la-gram/releases).

## The first time you open it

The apps are not signed by a developer, so the system stops one downloaded from the web the first time
it is opened. Allow it once; after that it opens as any other app. An app you package yourself
([Building](https://github.com/linked-archi/la-gram/blob/main/DEVELOPING.md#building)) opens as it is.

=== "macOS"

    1. Open `la-gram.app`. macOS does not open it the first time, and says why.
    2. Open *System Settings › Privacy & Security*.
    3. Choose *Open Anyway* for la-gram, and confirm.

=== "Windows"

    1. Open `la-gram.exe`. Windows SmartScreen stops it the first time.
    2. Choose *More info*, then *Run anyway*.

=== "Linux"

    1. Run `la-gram` from the folder you unpacked. Nothing asks first.

## Help, online

The desktop app does not include this documentation. Its Help menu and la-gram's own menu open each
guide in your web browser, so reading them needs the network. These pages are at
https://app.linked.archi/la-gram/docs/.

## Menu bar {#menu-bar}

The desktop app's menu bar has Electron's standard **File, Edit, View, Window and Help** menus, with
la-gram's pages in Help in place of Electron's own links, and the views' tabs' commands in File and View. On
macOS the app menu, named la-gram, comes first.

| Menu | What is in it |
|---|---|
| la-gram (macOS only) | *About la-gram*, hiding, and quitting |
| File | *Close tab*; on macOS *Close window*, on Windows and Linux quitting |
| Edit | undo, cut, copy and paste in text fields |
| View | *Next tab* and *Previous tab*, then reloading, zoom and full screen |
| Window | minimizing and the window list; on Windows and Linux, *Close window* |
| Help | *la-gram documentation* (https://app.linked.archi/la-gram/docs/), the Linked.Archi guides (*Linked.Archi documentation*, *Quick start*, *Modelling guide*, *ArchiMate 4.0 primer*, *Names, labels and pictures per audience*, *Metamodel catalogue*), then *la-gram: what it does (README)*, *Source code* and *Report a problem or an idea*; on Windows and Linux, *About la-gram* last |

la-gram's own menu, under its icon at the top left of the window, is there too, with
*Download the desktop app* besides. Help leaves that one out: this is it.

The **About panel** is the system's own. la-gram gives it its name, its version, the tagline
*Semantic Modeller for Enterprise and IT Architecture* with the licence (Apache License 2.0), the source
code's address and the icon; each system shows what its About panel has room for. The la-gram menu's *About la-gram* dialog says more: where it runs, the
metamodels loaded, the components it is built with.

The tabs' commands act on the [views' tabs](../guide/models-and-views.md#split-view) of the place in use, and
take the keys a browser keeps for its own tabs; in the web app the browser keeps them.

=== "Windows and Linux"

    | Menu entry | Keys | Does |
    |---|---|---|
    | *File › Close tab* | ++ctrl+w++ | closes the tab in use; the last tab stays |
    | *View › Next tab* | ++ctrl+tab++ | opens the next tab of the place in use, the last tab's next being the first |
    | *View › Previous tab* | ++ctrl+shift+tab++ | opens the tab before |
    | *Window › Close window* | ++ctrl+shift+w++ | closes the window |

=== "macOS"

    | Menu entry | Keys | Does |
    |---|---|---|
    | *File › Close tab* | ++cmd+w++ | closes the tab in use; the last tab stays |
    | *File › Close window* | ++shift+cmd+w++ | closes the window |
    | *View › Next tab* | ++ctrl+tab++ | opens the next tab of the place in use, the last tab's next being the first |
    | *View › Previous tab* | ++ctrl+shift+tab++ | opens the tab before |

The keys work in a text field too, and not while one of la-gram's dialogs is open. Closing a tab forgets its
undo steps, without asking; what was changed stays in the model.

1. Make a second view: ＋ after the tabs, then *New diagram…*. It opens in a new tab.
2. Press ++ctrl+tab++: the first view's tab opens. Press it again: the second's.
3. Press ++ctrl+w++ (++cmd+w++ on a Mac): the second view's tab closes, and the window stays open.

To read the quick start from the desktop app:

1. Choose *Help › Quick start* in the menu bar.
2. The page opens in your web browser.

To see the version:

1. On macOS, choose *la-gram › About la-gram*; on Windows and Linux, *Help › About la-gram*.
2. The About panel shows the version under the name.

## Unsaved changes {#unsaved-changes}

Closing the window while the model has changes that are not saved asks first, in the system's own
dialog, *Unsaved changes*: "The model has changes that are not saved. Closing the window discards them."

| Choice | What it does |
|---|---|
| *Close without saving* | closes the window; the changes are lost |
| **Cancel** (the default, and Esc) | keeps the window open, with the model as it was |

The model is not saved on its own (there is no autosave), so to keep the changes:

1. Choose **Cancel**.
2. Save with *File › Save* in la-gram's toolbar (or *Save to Git*).
3. Close the window again: nothing is asked.

While the model is shared in a [collaboration room](../guide/collaboration.md), the room holds it. Closing
asks only while the room may lose changes of yours: the server has not received them, or cannot save them
([Closing the window](../guide/collaboration.md#closing)).

## Closing and reopening {#closing-and-reopening}

=== "macOS"

    Closing the window leaves the app running, as macOS apps do: it **stays running** in the Dock with no
    window. Clicking its Dock icon opens a new window, with a new, empty model. *la-gram › Quit la-gram*
    (++cmd+q++) ends it.

    1. Close the window (++shift+cmd+w++).
    2. Click la-gram's icon in the Dock: a new window opens.

=== "Windows and Linux"

    Closing the last window quits the app.

    1. Close the window.
    2. Open the app again to start a new session, with a new, empty model.

A new window starts afresh: the model of the last one is not reopened.

Run from a checkout with `npm run electron`, unpackaged, the app sets its own icon in the macOS Dock, in
place of Electron's.
