---
title: Troubleshooting and FAQ
description: Answers to common problems with la-gram, how to report one, and what la-gram does not do yet.
---
# Troubleshooting and FAQ

## A model link does not open {#model-link-does-not-open}

An address with [`?model=`](reference/url-parameters.md#model) starts la-gram with an empty model, and no
message. la-gram could not fetch or open the file, and says why **in the browser's console only**: open
the developer tools (++f12++, or ++option+cmd+i++ on a Mac) and look for a line starting
`[la-gram] Could not open`.

```text
[la-gram] Could not open https://models.example.org/acme/shop.ttl TypeError: Failed to fetch
[la-gram] Could not open docs/examples/missing.ttl Error: 404 Not Found
```

| The console says | Usually because |
|---|---|
| `TypeError: Failed to fetch` | the file is on another site, which does not allow it: it must send `Access-Control-Allow-Origin` (CORS). Or the address is wrong, or the site is down |
| `Error: 404 Not Found`, or another status | the address is wrong, or the file is not there |
| a parse error | the file is not RDF in the format its extension says |

Try the file with *File › Open…* after downloading it: that names the problem in la-gram's own message.
A model on GitHub or GitLab opens with [`?git=`](reference/url-parameters.md#git) instead, which asks the
host's API and needs no CORS from you.

## Git storage is off {#git-storage-is-off}

The *File* menu has no *Git ▸* submenu, with *Open from Git…* and *Save to Git…*. One of these switched Git storage off; the
first that applies wins ([which source wins](reference/configuration.md#precedence)):

1. **The build** left it out (`LA_GRAM_GIT=off`). Nothing turns it on but another build.
2. **The deployment's configuration failed its check.** la-gram said so as it started, in a message ending
   *Git storage is off until it is fixed.*, and in the console. An unknown key inside a `git.hosts` entry
   is enough: unlike unknown keys elsewhere, it fails the file
   ([unknown key in a host entry](reference/configuration.md#git-hosts-unknown-keys)).
3. **The deployment makes it `unavailable`**, or `off` until you switch it on.
4. **The address has `?git=off`**: for this visit only.
5. **You switched it off** in *File › Settings…* › *Modules*.

To switch it back on:

1. Choose *File › Settings…*. If there is a *Modules* tab with Git storage unticked, tick it and choose
   *Apply*: la-gram says *Git storage is on.*
2. If there is no *Modules* tab, the build or the deployment decides: ask whoever runs your installation,
   and give them the message la-gram showed as it started.

A deployment's `modules` takes any id without a word, so a misspelt `"gti": "off"` changes nothing: Git
storage stays on.

## A model's annotations are not drawn {#annotations-not-drawn}

A diagram is drawn without the notes, shapes and highlights that its model has over it
([Annotations](guide/canvas.md#annotations)). Check these causes in order:

1. **The deployment makes *Annotations* `unavailable`.** *File › Settings…* › *Modules* then has no *Annotations*
   box, la-gram offers nothing for annotations, and no notice says that the model has any. Ask whoever runs your
   installation.
2. **The *Annotations* module is off.** It can be switched off by `?annotations=off` in the address, for this
   visit; by you, in *File › Settings…* › *Modules*; or by the deployment, until you switch it on. The canvas
   toolbar then has no *Draw in*, and la-gram showed a notice when the model opened: *This model has annotations,
   but they are not drawn because the Annotations module is off. To see them, switch on Annotations in File ›
   Settings… › Modules.* Tick *Annotations* in *File › Settings…* › *Modules*, and choose *Apply*
   ([Switching annotations off](guide/canvas.md#switching-annotations-off)).
3. **The annotations are hidden.** The canvas toolbar has the *Annotations* switch, and the switch is not pressed.
   Click it.
4. **The model has no annotations.** The canvas toolbar has *Draw in* but no *Annotations* switch.

In a model with [several overlays](guide/canvas.md#several-overlays), some annotations can be drawn while others are
not:

| What you see | Why | What to do |
|---|---|---|
| Some notes are drawn and others are not | the overlay of the others is hidden | click ▾ beside the *Annotations* switch, and tick the overlay |
| A highlight has another colour than the one you gave it | an overlay above it highlights the same element | clear the tick of the upper overlay, which is the one nearer to the top of the list in ▾. To put the other one on top, [rename one of them](guide/models-and-views.md#model-settings-annotations), because the list is in order of name |
| The *Annotations* switch hides a note, but no tick does | the overlay of the note is not in the model any more | choose *Move to ‹name›* or *Make part of the diagram* in the note's right-click menu. For a highlight, choose *Remove highlight* |
| *Move to ‹name›* leaves the note where it is | a line joins the note to an annotation that is not selected, and no line can join annotations of two overlays | select both, and choose *Move to ‹name›* again. Or delete the line |
| After *Remove highlight*, the element is still highlighted | another overlay highlights it as well. Its highlight was under the one that you removed | choose *Remove highlight* again. The entry names the overlay |
| After a merge, the model does not open: *Undefined prefix "mo:"* | Git merged the file as text. One branch had deleted the model's last overlay, and another branch still used it | set up [la-gram's merge driver](reference/la-gram-git.md#init-merge-driver), and merge again |
| After a move to another namespace, hidden notes are shown | the overlays have new IRIs, and this browser remembers hidden overlays by IRI | hide the overlays again |

This query, for the *SPARQL Query* tab, lists the annotations and highlights whose overlay is not in the model:

```sparql
PREFIX arch-vis: <https://meta.linked.archi/core-vis#>
SELECT ?thing ?overlay WHERE {
  ?thing arch-vis:inOverlay ?overlay .
  FILTER NOT EXISTS { ?overlay a arch-vis:Overlay }
}
```

## Python for `npm run dev` {#python-for-npm-run-dev}

`npm run dev`, `npm start` and `npm run serve` serve `dist/web` with `python3 -m http.server`: without
Python 3 they build the app and then stop, with `python3: command not found` or the like. Install Python 3,
or serve `dist/web` with any static server that sends `.wasm` as `application/wasm`
([Building](https://github.com/linked-archi/la-gram/blob/main/DEVELOPING.md#requirements)).

Google Chrome is needed too, for `npm run test:browser`, `npm run bench`, `npm run icons` and
`npm run docs:screenshots`; `LA_GRAM_CHROME` names another
([Testing](https://github.com/linked-archi/la-gram/blob/main/DEVELOPING.md#chrome)).

```sh
python3 --version
python3 -m http.server 41238 --directory dist/web
```

## The token was forgotten after a reload {#token-forgotten-after-reload}

In the web app, an access token is kept **in memory** for the session: a reload, or closing the tab,
forgets it, and the next Git action asks again. That is on purpose.

- To keep it on this browser, tick *Remember on this browser (stored unencrypted; anyone using this
  browser profile can read it)* in the token dialog. It is then kept in `localStorage`, as plain text,
  until you forget it in *File › Settings…* › *Git storage* ([stored data](reference/stored-data.md#git-tokens)).
- The desktop app keeps a token encrypted with the system's keychain, and offers *Remember* ticked.
- If the dialog offers no *Remember*, the deployment set `rememberTokens` to `never`
  ([configuration](reference/configuration.md#git-remembertokens)): tokens are for the session only.

!!! warning "A remembered web token is readable"

    Remember a token only on a machine and browser profile that are yours, and give it the narrowest
    scope and an expiry date.

1. Choose *Save to Git…* and give your token, with *Remember on this browser* ticked.
2. Reload: the next *Save to Git…* does not ask for it.

## Changes were lost: no automatic local recovery copy {#no-autosave}

la-gram keeps no automatic local recovery copy of the model you are working on. Optional
[auto-commit](guide/git.md#auto-commit) saves to Git only when enabled for that destination, and may be
paused or still waiting. Unsaved edits are lost when the tab reloads or closes; la-gram asks first, with the browser's *Leave site?* question, or
the desktop app's *Close without saving* / *Cancel*.

- **Save** to a file (*File › Save*) or to Git (*Save to Git…*).
- **A checkpoint** in the History tab is kept on this machine, across reloads, and can be restored
  ([History](guide/history.md)). It is not a file: clearing the site's data removes it.
- **In a collaboration room**, the server keeps the model. la-gram asks before you close the tab only while
  the server has not received your last changes, or cannot save them
  ([Collaboration](guide/collaboration.md#closing)).

A checkpoint across a reload:

1. Make a change, then open the History tab and save a checkpoint, "Before the payments".
2. Reload, and open the same model again: *History* lists the checkpoint, and *Restore* brings the model
   back to it.

## A large model closes the tab or the window {#large-model-memory}

A large model needs memory in la-gram's own process — the tab's in the browser, the window's in the desktop app —
most of all while it opens and is validated: the page holds the model, and validation, which runs beside it, holds
copies of its own. Measured on Linux, in Chrome:

| Model | While it opens and is validated | Afterwards, the garbage collected |
|---|---|---|
| 100 000 triples | about 1.2 GB | about 0.8 GB |
| 300 000 triples | about 2 GB | about 1.3 GB |
| 365 000 triples, imported from an ArchiMate exchange file | about 3 GB | about 1.5 GB |
| 527 000 triples, opened from TriG | about 3.6 GB | about 1.8 GB |

The desktop app needs about as much: 2.5–2.8 GB importing the 365 000-triple file, 3.4 GB opening the 527 000-triple
one. Opening the same model again over itself takes up to 0.3 GB more. Validating a model of that size takes 15–20 s,
and the Validation tab says it is validating until then. The last three rows are with the models validated: past
200 000 triples, la-gram validates a model only when asked ([A large model, not validated by
itself](guide/validation.md#size-limit)).

When a Linux machine runs out of memory, the system stops a program to free some: the one using the most, which
may be la-gram's tab or window. The browser then shows its own error page in place of la-gram (*Aw, Snap!* in
Chrome), and the desktop app says *la-gram stopped*, with *Reload* and *Close*
([When the window stops](reference/desktop.md#window-stops)). Changes not saved are lost; History checkpoints are
kept.

What helps:

- **Save first**: *File › Save*, or a checkpoint in the History tab ([History](guide/history.md)), before opening
  or importing a large model, and as you work.
- **Leave validation to when you want it**: a model over 200 000 triples is not validated by itself
  ([A large model, not validated by itself](guide/validation.md#size-limit)), and validation can be switched off
  altogether ([Switching validation off](guide/validation.md#switching-validation-off)). Unvalidated, the
  527 000-triple model opens in about 1.7 GB and holds about 0.75 GB afterwards. *Validate anyway*, in the
  Validation tab, when you want its findings.
- **Leave it memory**: close other large programs while a large model opens — browsers with many tabs, virtual
  machines, other modelling tools.
- **Close the views' tabs you are done with**: each keeps its diagram drawn, its tab open or not — about 100 MB for a
  diagram of 6,000 shapes and lines. A model's tabs put back as it opens again are drawn only as you open them
  ([Several views at once](guide/models-and-views.md#split-view)).
- **Give the system room**: swap, or compressed memory such as zram on Linux, lets the system set aside what is idle
  instead of stopping a program.
- **Check that it was memory**: on Linux, the system's log names the program it stopped.

```console
$ journalctl -k | grep -i 'out of memory'
… kernel: Out of memory: Killed process 73902 (la-gram) total-vm:1520785544kB, anon-rss:3853440kB, file-rss:100kB, shmem-rss:53540kB, UID:1000 pgtables:16568kB oom_score_adj:300
```

`(la-gram)` is the desktop app's window, `(chrome)` a Chrome tab; `anon-rss` is the memory it held, 3.8 GB here.

1. Before importing a large exchange file, choose *File › Save*.
2. Choose *File › Import ArchiMate exchange…* and the file. Over 200 000 triples, the Validation tab says it
   is not validated; choose *Validate anyway* there, and its findings come within half a minute.
3. If the window stops, choose *Reload* in *la-gram stopped*, then open the saved file with *File › Open…*.

## Undo does not undo it {#undo}

Undo (++ctrl+z++, ++cmd+z++ on a Mac) reverses what you did **in the tab in use**: placing, moving,
connecting, renaming, deleting from the view or the model, and property edits; in a catalog, its cells edited and the
elements added to it or taken out ([Catalog](guide/catalog-and-matrix.md#catalog-undo)). It does not reverse:

- **a change from elsewhere**: a collaborator's edit, an import, a model opened over the old one;
- **what you did in another tab**: each tab has its own undo history, kept while you work in other tabs, and it
  starts again when another view opens in that tab;
- **what has been changed again since**, in another tab or by a collaborator: it keeps its newer value. A node's
  position and size, a line's ends with its bend points, a relationship's two elements with its type, and a look
  each stay whole when any part of them has been changed since;
- **a new element or relationship of yours that something else uses by now**: one that has since been placed on
  another diagram, that a relationship drawn since starts or ends at, or whose box has something drawn inside it.
  It stays in the model, and la-gram says so, for example *“Business Actor” was kept, because something else uses
  it by now.* Otherwise it goes, with everything added to it since
  ([Undo after a change from elsewhere](guide/canvas.md#undo-after-others));
- **what you did with a matrix in use**, except a deletion from the model: a matrix keeps no other undo history;
- **what you did in a tab since closed**: its undo history went with it; what you changed stays in the model.

To get back to an earlier state, use a History checkpoint ([History](guide/history.md#restore)), or Git.

1. Rename *Gift wrapping* on the canvas, then press ++ctrl+z++: the old name is back.
2. Rename it again, double-click *Who is who* in the model tree, and click ← to come back: ++ctrl+z++ does nothing,
   since the tab's undo history started again when another view opened in it.

## A CSV file opens in a single column {#csv-single-column}

The spreadsheet program shows each row of an [exported catalog](guide/catalog-and-matrix.md#export-csv) in its first
column, with the commas or the semicolons in the text. It expects another separator than the file has. Excel takes the
separator from the regional settings of your computer: a semicolon in most of Europe, a comma elsewhere.

1. Open the catalog in la-gram, and click *Export CSV…* again.
2. In *Separator*, choose the other one: *Semicolon (;)* if the file has commas, *Comma (,)* if it has semicolons.
3. Click *Export*, and open the new file. la-gram proposes the same separator the next time.

To keep the file that you have, import it into the spreadsheet program instead of opening it with a double-click. The
import lets you choose the separator.

## A CSV file is not saved as UTF-8 {#csv-encoding}

*Import CSV…* in a [catalog](guide/catalog-and-matrix.md#import-csv) says *“applications.csv” is not saved as UTF-8.*
Excel's plain *CSV (Comma delimited)* saves accented letters in an older encoding. The file does not say which one, and a
wrong guess would change names in your model, so la-gram does not read it.

1. Open the file in the spreadsheet program again, and check that the accented letters are right.
2. Save it as UTF-8. In Excel, choose *CSV UTF-8 (Comma delimited)* as the file type.
3. Import the new file.

If the review shows a name such as *CafÃ©* as a changed value, click *Cancel*. The spreadsheet program has read the
letters in the wrong encoding before it saved them. This happens to a file that another program has written without a
byte order mark. Import that file into the spreadsheet program instead of opening it with a double-click, and choose
UTF-8. A file that la-gram has exported opens with the right letters.

## A date is not imported {#csv-date}

The review of a [CSV file](guide/catalog-and-matrix.md#import-csv) lists a date under *Not used*: *“05/01/2027” can be
5 January or 1 May. Write it as 2027-01-05 or as 2027-05-01.* Spreadsheet programs save dates in the form of your
computer's regional settings, and the file does not say whether the day or the month comes first. la-gram learns it from
the other dates in the file: `29/12/2026` can only be 29 December. Here no other date shows it.

1. Click *Cancel*.
2. In Excel, type the date with an apostrophe in front, `'2027-01-05`. The apostrophe keeps Excel from changing the form
   again, and is not saved in the file.
3. Save the file, and import it again.

For a single date, it is quicker to edit the cell in the catalog.

## Files in the desktop app {#files-in-the-desktop-app}

The desktop app opens and saves files the way the web app does: *File › Open…*, *Import* and
*Upload* show the system's file chooser through the page, and *Save*, *Save as …* and *Export* hand the
file over as a download. They do not yet use the desktop bridge's own Open and Save dialogs
([Desktop app internals](reference/desktop.md#bridge)).

Where a saved file goes is up to Electron's handling of downloads, which normally asks where to save it.
This was not tested in a packaged app. If a save seems to do nothing, look in your *Downloads* folder.

1. In the desktop app, choose *File › Save*.
2. Choose where to save the file if asked; otherwise look for `<model name>.trig` in *Downloads*.

## Reporting a problem {#reporting-a-problem}

1. Open la-gram's menu, at the top left, and choose *About la-gram*.
2. Choose *Copy version info*: la-gram copies one line with its version, where it runs, the metamodels
   loaded and the bundle's snapshot.
3. Choose *Report a problem or an idea*, in the same menu, which opens la-gram's issues on GitHub, and
   paste the line into a new issue, with what you did, what you expected, and what happened. A model
   file that shows the problem helps; use one without confidential content.

```text
la-gram 0.1.0 · Web — Chrome 156 · metamodels: ArchiMate 4.0 Metamodel · bundled metamodels: e4882df07d49
```

## Not yet in la-gram {#not-yet-in-la-gram}

These are not available in la-gram today. Some are planned; none is promised for a given release.

- **Running derivation rules.** la-gram shows the derived relationships a file brings, and confirms one
  into the model on request; it does not derive them itself.
- **Validation on a server.** Validation runs in your browser, and in `la-gram-git check`.
- **Collaborators' cursors.** Their selections show, and lock what they selected; their pointers do not.
- **Working offline across reloads** in a collaboration room: changes made while disconnected are kept
  only while the page stays open.
- **Shared checkpoints.** History checkpoints are on your machine only.
- **Shared uploads.** Files uploaded with *Metamodels › Upload metamodel or asset files…* are kept in your
  browser only, not shared with a collaboration room ([Kept](guide/metamodels.md#upload-kept)).
- **A file with several models.** A file holds one model.
- **New elements from a CSV file.** An [import](guide/catalog-and-matrix.md#import-csv) changes the elements that the
  model has. It does not make an element for a new row, or a custom property for a new column.
- **Everything an ArchiMate exchange file holds.** The import does not read the property definitions of a file
  in ArchiMate 2.1's form; a model does not keep a file's catalogs and matrices, what a viewpoint the file
  defines says beyond its names, documentation, purpose and allowed types, or metadata other than Dublin Core's,
  among others. The import says what it did not keep ([What is not kept](guide/files.md#not-kept)).
- **Making a type of a model's own.** la-gram reads the types a model's file declares for itself
  ([Types a model keeps itself](guide/metamodels.md#model-own-types)) and lists them in
  [*Model settings*](guide/models-and-views.md#model-settings-definitions); no command makes one, changes
  one, or gives a concept one of them beside its type.
- **A collaboration room bound to a Git branch.** [Optional auto-commit](guide/git.md#auto-commit)
  works on a bound model outside a shared room. Enable it for the model and destination in
  *File › Settings… › Git storage*.
- **Asking about the relationships of several elements dragged onto another place** with what its view shows: one
  element asks ([Several views at once](guide/models-and-views.md#split-view)); for several, *Draw relationships…*
  in the right-click menu draws them ([Draw them later](guide/canvas.md#draw-relationships-later)).

### Pasting does nothing {#copy-and-paste}

- **The focus is in a field or a panel:** ++ctrl+v++ (++cmd+v++) pastes there, not on the diagram. Click an
  empty part of the diagram first.
- **What is on the clipboard is not la-gram's:** ++ctrl+v++ pastes on the diagram only what la-gram
  copied — here or in another la-gram window — and pictures ([Pictures](guide/canvas.md#pictures)). Copy on a
  diagram or in the model tree first.
- ***Paste as copies*, *Paste as references*, *Duplicate* and the right-click menu's *Paste*** paste what
  this window copied last, or last pasted: a page cannot read the clipboard without asking. After copying
  in another window, press ++ctrl+v++ (++cmd+v++) once here first.
- **In the desktop app**, the Edit menu has *Cut*, *Copy* and *Paste*; the other pastes and *Duplicate* are
  on the keys and the right-click menu.

See [Copy and paste](guide/canvas.md#copy-and-paste).
