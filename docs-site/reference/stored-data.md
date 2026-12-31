---
title: Data kept on your machine
description: What la-gram keeps in the browser's or the desktop app's storage, under which key, and how to clear it.
---
# Data kept on your machine

la-gram has no account: what it remembers, it keeps on your machine. In the
web app that is this browser profile's storage for the app's site; in the desktop app, the app's own
storage on the computer. None of it goes to a server by itself:

- A Git token goes only to its Git host, when you use [Git storage](../guide/git.md).
- The name and the email address that you give in *File › Settings… › You* are written into the models that you
  edit ([Last changed](../guide/properties.md#last-changed)), and into your commits. The others in a
  [collaboration room](../guide/collaboration.md#your-name) see the name.

**A model that is in a room is on the room's server too**, with the names and email addresses that are in the
model. It gets there when you choose *Share*, and when you open another model while you are in a room. *Room
details…* shows which server that is, and what the site says about it
([Which server](../guide/collaboration.md#server)).

| Where | Holds |
|---|---|
| `localStorage`, keys starting `la-gram:` | settings, module switches, the arrangement of the panels and their choices, the views' tabs of the models you had several tabs of, Git bindings, and, if you ask, Git tokens in the web app |
| IndexedDB `la-gram-history` | History checkpoints |
| IndexedDB `la-gram-git-versions` | the versions of Git files History read, so that each is read once ([Git versions](#git-versions)) |
| IndexedDB `la-gram-git-changes` | what each commit of a Git file changed, in short, for a concept's history ([Git changes](#git-changes)) |
| IndexedDB `la-gram-uploads` | the files uploaded with *Metamodels › Upload metamodel or asset files…*, one record per upload: its RDF files' text and its images ([Kept](../guide/metamodels.md#upload-kept)) |
| the desktop app's `secrets.json` | Git tokens, encrypted |

The alpha, at app.linked.archi/la-gram-alpha/, keeps its own on the same site: the same keys, each
starting `alpha:` (`alpha:la-gram:settings`), its checkpoints in `la-gram-history-alpha`, its Git versions in
`la-gram-git-versions-alpha`, what commits changed in `la-gram-git-changes-alpha` and its uploads in `la-gram-uploads-alpha`. What you
set, remember or save in the alpha is not in the release, and the release's is not in the alpha: a token
remembered in one is asked for again in the other.

To see them in a Chromium-based browser: open the developer tools, then *Application* › *Storage*. To
clear them all, clear the site's data for app.linked.archi in the browser's settings. That also forgets
remembered tokens, History checkpoints, the Git versions History kept and uploaded files, and cannot be
undone. *Metamodels › Forget
uploaded files…* removes the uploaded files alone.

What the storage held after opening the example model, choosing *Default branch* `main` in
*File › Settings…* › *Git storage* and switching Git storage off under *Modules*:

```json
{
  "la-gram:modules": "{\"git\":false}",
  "la-gram:settings": "{\"git\":{\"branch\":\"main\",\"rememberByDefault\":false}}"
}
```

A key appears only once there is something to keep: the panel keys below, for example, once a bottom
tab is opened, or a panel folded or resized.

## Settings {#settings}

`localStorage` key `la-gram:settings`: your *File › Settings…*, one JSON object per part of la-gram.

| Part | Holds |
|---|---|
| `metamodels` | `hidden`: the catalogue entries unticked in *Metamodels*, by IRI |
| `git` | the *Git storage* tab's fields: `repository`, `branch`, `folder`, `message`, `branchPrefix`, `rememberByDefault`, `checkIntervalMinutes` and `autoPull` |
| `you` | the *You* tab's: `name`, `email`, and `recordAccount`, `false` when *Record my Git account with my edits* is unticked |
| `git-accounts` | the Git accounts your tokens act for, as the hosts reported them: `accounts`, by host, each with its `url`, `username`, `name` and `email` where the host shows them, and `last`, the host read last. Not secret: no token is kept here |

An empty field is not kept: the deployment's value, or la-gram's, applies. If the browser refuses
storage, settings hold for the session only.

## Modules {#modules}

`la-gram:modules`: your switches in *File › Settings…* › *Modules*, as `{ "git": true }` or
`{ "git": false }`. Absent, the deployment's default applies ([configuration](configuration.md#modules)).
`?git=off` in the address is not kept here.

## The arrangement of the panels {#arrangement}

`la-gram:workbench`: the [arrangement of the panels](../guide/index.md#arrangement), one JSON object, written a moment
after a change and when the page closes. It holds where each panel is docked or floats, their sizes, the tab open in
each row, what is folded and which side panels are shown; the height of *About ‹type›* and whether it is folded; and
how wide the side panels are over the workspace in a narrow window. A maximized panel is not in it. It is not written
while the window is narrow: what changes then is written once the window is wide again. *Reset the panels…* in
la-gram's menu writes the first arrangement; without the key, la-gram starts with it.

| Size, in pixels | First | Smallest |
|---|---|---|
| the model tree's width | **260** | 160 |
| the palette's width | **250** | 180 |
| the RDF panel's width | **440** | 280 |
| the height of the tabs under the view | **280** | 120 |
| the height of *About ‹type›*, under the model tree | **300** | 90 |
| the view | what the others leave | 240 × 160 |

One that la-gram cannot read, or of another version, gives way to the first arrangement, and a message says so once.
la-gram once kept the panels' sizes under eight keys of their own, from `la-gram:explorer-panel-width` to
`la-gram:guide-folded`: a first start without `la-gram:workbench` takes the sizes, the open tab and what was folded
from them, then removes them.

## Canvas switches {#canvas-switches}

| Key | The switch |
|---|---|
| `la-gram:canvas-relationship-names` | *Relationship names*, on the canvas toolbar |
| `la-gram:canvas-notation-only` | *Notation only*, on the canvas toolbar |
| `la-gram:canvas-annotations` | *Annotations*, on the canvas toolbar |
| `la-gram:canvas-annotations-hidden` | the overlays whose tick you cleared in ▾ beside *Annotations*: a JSON array of their IRIs, the last 200 ([Several overlays](../guide/canvas.md#several-overlays)) |
| `la-gram:canvas-figures` | whether the *Shapes* row is open |
| `la-gram:picker-show-iris` | *Show IRIs*, in the type pickers |

*Annotations* is on, and no overlay is hidden, until you change it. Each of the others is off until you switch it on.

## Panel choices {#panel-choices}

| Key | Holds | Default |
|---|---|---|
| `la-gram:property-panel-tab` | the property panel's open tab | **the first** |
| `la-gram:property-panel-relationships-open` | whether the *Relationships* group of the *Properties* tab is open | **folded** |
| `la-gram:property-list-iris` | whether the Properties tab shows each property's prefixed name under its name ([*Show IRIs*](../guide/properties.md#filter)): `true` once switched on | **off** |
| `la-gram:suggest-outside` | whether [*Suggested for ‹type›*](../guide/properties.md#suggested) lists properties from vocabularies that are not loaded, used on other types: `false` once switched off, `true` once switched on again | **on** |
| `la-gram:explorer-follow-selection` | whether the model tree [follows the selection](../guide/model-tree.md#follow-the-selection): `off` once switched off, `on` once switched on again | **on** |
| `la-gram:explorer-grouping` | the model tree by `folders` or by `types` | **`folders`** |
| `la-gram:explorer-filter-in` | where the model tree's filter looks for the words ([*Look for the words in*](../guide/model-tree.md#filter-options)): `names`, `types`, `iris`, `definitions`, `values`, comma-separated | **`names,types,iris`** |
| `la-gram:rdf-scope` | the RDF panel's scope | **View** |
| `la-gram:validation-scope` | the Validation tab's scope | **View** |
| `la-gram:graph-depth`, `la-gram:graph-layout`, `la-gram:graph-query-form` | the Graph tab's depth, layout and query form | **2**, **Force**, **SELECT** |
| `la-gram:graph-forces` | the Graph tab's [*Forces*](../guide/graph.md#forces), *Link distance*, *Charge strength* and *Collision radius*, as one JSON object: `{"linkDistance":180,"chargeStrength":-350,"collideScale":1}`, the charge as d3-force takes it, negative. Written when a slider is let go or a key moves it; a value out of range, or between two steps, is read as the nearest its slider offers, anything unreadable as the default. *Reset* removes the key | **180 px**, **350**, **1.0×** |
| `la-gram:arrange-view` | [*Arrange view…*](../guide/canvas.md#arrange-view)'s *Direction*, *Spacing* and *Group by band*, as one JSON object: `{"direction":"DOWN","spacing":"normal","bands":true}`. Written when *Arrange* is chosen; a value it does not know is read as the default. Also used for a model opened with no geometry and for *Render as new view* | **Down**, **Normal**, **on** |
| `la-gram:arrange-grid` | [*Align to grid…*](../guide/canvas.md#align-to-grid)'s *Grid* and *Align*, as one JSON object: `{"grid":20,"axis":"both"}`. Written when *Align* is chosen; also what the *Align to grid* button uses | **20**, **both** |
| `la-gram:arrange-sizes` | [*Sizes…*](../guide/canvas.md#sizes)'s *Make them* and *Change*, and what *Each fit to its text* last changed, as one JSON object: `{"reference":"largest","dimension":"both","fit":"both"}`. Written when *Resize* matches sizes or fits them to their text, `reference` when it is picked from ▾ beside the [*Match size*](../guide/canvas.md#tidy-a-diagram) button, and `fit` when a way is picked from ▾ beside the [*Fit to text*](../guide/canvas.md#fit-to-text) button; `reference` is what the *Match* buttons use, `fit` what the *Fit to text* button changes | **largest**, **both**, **both** |
| `la-gram:csv-separator` | the [*Separator*](../guide/catalog-and-matrix.md#export-csv) of the CSV files that catalogs are saved as: `comma`, `semicolon` or `tab`. Written when *Export* is chosen; a value it does not know is read as the default | **`semicolon`** if the browser's language writes numbers with a decimal comma, else **`comma`** |
| `la-gram:palette-notices-closed` | the [notices about incomplete metamodels](../guide/palette.md#incomplete) closed with ✕, as a JSON array, each the metamodel's IRI and what the notice said: `["https://meta.linked.archi/atam/metamodel#ATAM it names no classification…"]`. A notice that reads differently is shown again | **none closed** |
| `la-gram:about-sections` | which sections of *About ‹type›* are open | **as la-gram opens them** |
| `la-gram:matrix-axes:<viewIri>` | a matrix view's row and column types, per view | **the two most common types** |

## The views' tabs {#split}

`la-gram:views`: what the [views' tabs](../guide/models-and-views.md#open-a-view) and
[*Split*](../guide/models-and-views.md#split-view) keep, one JSON object, written a moment after a change and when the
page closes. It holds whether *Sync selection* is on, and the tabs of the last ten models you had more than one tab
of, the last first: for each model, by its IRI, each tab's view, where the places lie and their sizes, and the tab you
worked in. Opening one of those models again puts its tabs back; a model closed to one tab leaves it. While one place
is shown alone, [full screen](../guide/models-and-views.md#full-screen), nothing is written: what changed then is
written once every place is shown again, so a model's tabs never come back with a place alone. A reload starts
la-gram on a new model, with one tab. *Reset the panels…* leaves the tabs as they are.

| Holds | Default |
|---|---|
| *Sync selection*: `false` once switched off, `true` once switched on again | **on** |
| the tabs of a model with more than one tab here, for the last ten | **none**: a model opens on one tab |

One that la-gram cannot read, or of another version, is read as none. la-gram once kept the split of two panes under
three keys of its own, `la-gram:split-orientation`, `la-gram:split-share` and `la-gram:split-sync-selection`: a first
start without `la-gram:views` takes *Sync selection* from the last, then removes the three.

## Git {#git}

| Key | Holds |
|---|---|
| `la-gram:git-bindings` | for each model, by its IRI, the Git file it was opened from, saved to or pulled from: repository, branch, path and the incorporated version; checking alone does not advance it |
| `la-gram:git-last-repository` | the repository used last, which *Save to Git…* proposes when nothing else does |
| `la-gram:git-auto-commit:<model/destination>` | explicit mode, idle/interval timing and pause reason, scoped to a model IRI and full Git destination; defaults Off |
| `la-gram:git-auto-commit:pending:<model/destination>` | an uncertain or in-flight write's source binding, editor identity, SHA-256 snapshot fingerprint and any returned commit receipt; no model text or token; removed when confirmed or after a successful manual Git save |
| `la-gram:git-hosts` | the kinds learned for self-hosted hosts: `github` or `gitlab`, per host |

*File › Settings…* › *Git storage* forgets the learned host kinds (*Forget the host kinds learned*).

## Git tokens in the web app {#git-tokens}

`la-gram:git-tokens`: the access tokens you asked the web app to remember, per host.

- An access token is kept **in memory** for the session. A reload, or closing the tab, forgets it, and
  the next Git action asks for it again.
- Ticked, *Remember on this browser (stored unencrypted; anyone using this browser profile can read it)*
  keeps it in this key, as plain text, until you forget it in *File › Settings…* › *Git storage* or
  clear the site's data. It is unticked at first, unless you change *Offer to remember a new token,
  ticked* in *Settings*.
- A deployment that sets [`rememberTokens`](configuration.md#git-remembertokens) to `never` offers no
  *Remember*, and la-gram neither reads nor writes this key.

!!! warning "Remembered tokens are stored unencrypted"

    A token remembered in the web app can be read by anyone who can use this browser profile, and by any
    script that runs on the app's site. Remember one only on a machine and profile that are yours, give
    the token no more than the repositories and the scopes la-gram needs, and give it an expiry date. The
    desktop app keeps tokens encrypted instead ([below](#desktop-secrets)).

## History checkpoints {#checkpoints}

IndexedDB database `la-gram-history`, store `commits`: the checkpoints of the History tab, per model,
each with its message, its time, the model's triples, and its author: *File › Settings… › You*'s name,
else your Git account's, else your collaboration name in a room ([`user`](url-parameters.md#user)). They stay when you close la-gram,
and are not in the model file. Git commits of a model bound to Git are not kept here; History reads them
from the repository, and keeps the versions it read apart ([below](#git-versions)).

## Git versions {#git-versions}

IndexedDB database `la-gram-git-versions`: the bound file as the commits History compared had it, so
that each version is read from the host once. What a commit has never changes, so a version kept is
never read again.

- **What**: the file's text at a commit, compressed, under its host, repository, path and commit; or
  that the file was not there.
- **When**: only for a version read from a public repository without a token, or with a token remembered
  on this machine ([Git tokens](#git-tokens); in the desktop app, tokens are remembered unless you untick
  *Remember*). A token kept for the session leaves nothing behind, and nothing it read either: those
  versions are kept in memory for the session only, and la-gram does not make the database for them.
- **How much**: 100 MiB at most, compressed; past it, the versions used longest ago go first. In memory,
  for the session: 64 MiB of text, the same way.
- **Forgetting**: *Forget the token for* a host, in *File › Settings…* › *Git storage*, forgets the versions
  read from that host too, with what their commits changed ([Git changes](#git-changes)): *The token for
  github.com is forgotten, with what History kept from it.* Clearing the site's data forgets them all.

## Git changes {#git-changes}

IndexedDB database `la-gram-git-changes`: what each commit of the bound file changed, in short, so that
[a concept's history](../guide/history.md#concept-history) works a commit out once. What a commit changed
never changes, so a record kept is worked out again only when a release of la-gram records a commit
differently: a record an earlier release made is then made anew, the next time History reads its commit.

- **What**: for a commit, the concepts it added, changed or removed: each by its IRI, its kind, which of
  the three, and who made the change and when, where the version records the edit. Compressed, under the
  file's host, repository, path and commit. Not what changed in a concept: that is the comparison History
  works out when the commit is chosen. A commit of a session's edits is a few hundred bytes; the commit
  that added the file names every concept in it.
- **When**: as for [Git versions](#git-versions): only what was read from a public repository without a
  token, or with a token remembered on this machine. With a token kept for the session the records are in
  memory for the session only, and la-gram does not make the database.
- **How much**: 32 MiB at most, compressed; past it, the records used longest ago go first. In memory,
  for the session: 16 MiB, the same way.
- **Forgetting**: with the versions. *Forget the token for* a host forgets its records too, and clearing
  the site's data forgets them all.

## Desktop app secrets {#desktop-secrets}

The desktop app keeps Git tokens in `userData/secrets.json`, in the app's data folder (Electron's `userData`:
`~/Library/Application Support/la-gram` on macOS, `%APPDATA%\la-gram` on Windows,
`~/.config/la-gram` on Linux). Each token is encrypted by the system's keychain (`safeStorage`), keyed
`git:<host>`, and the file is readable by your user only.

On Linux without a keyring, where the encryption would fall back to a fixed key, no token is written:
each is kept for the session only. The desktop app's other data (settings, the arrangement of the panels, checkpoints) is
in the same folder, as a browser would keep it.

## What is not kept {#not-kept}

These are **not kept** between visits, on purpose or for now:

- **The model you are working on.** la-gram keeps no automatic local recovery copy: unsaved edits are lost when the tab
  reloads or closes, and la-gram asks first ([no autosave](../troubleshooting.md#no-autosave)). Save it to
  a file or to Git, or save a checkpoint in History, which is kept. Optional [auto-commit](../guide/git.md#auto-commit)
  saves to Git only after explicit enablement, and can pause or have edits still waiting.
- **A maximized panel**: a reload starts with it restored.
- **The views' tabs, over a reload**: la-gram starts on a new model, with one tab. Open the model you were working on
  again, and its tabs come back ([The views' tabs](#split)).
- **The presentation** chosen in the toolbar: each visit starts with *Default notation*.
- **Recent folders** of *Move to folder…*: for the session only.
- **A Git token** not remembered, as above.
- **Git status, and the versions the checks read.** Last-check/last-commit times, observed remote
  snapshots and tab ownership are kept only for this session. Regular-check preferences remain in
  personal settings. The versions History reads are kept, [as above](#git-versions).
