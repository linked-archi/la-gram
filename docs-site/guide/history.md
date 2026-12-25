---
title: History and checkpoints
description: The History tab in la-gram, with checkpoints, comparing versions by element or as triples, restoring one, a Git file's commits and one concept's history.
---
# History and checkpoints

The *History* tab, at first under the canvas, keeps checkpoints of the model on this machine, and, for a model
bound to a file in Git, lists that file's commits beside them. It shows what changed between any of them
and the model now.

## Checkpoints {#checkpoints}

A checkpoint is a copy of the model at a moment, with a message, kept in this browser (IndexedDB), per
model. It is not a Git commit, and is not shared: *File › Git › Save to Git…* makes commits. Type what changed
in *What changed*, then *Save checkpoint* or ++enter++. Under it, the tab says what changed since the
last one: *Since the last checkpoint: +1 −1 triples.*, or *No changes since the last checkpoint.*

The list, newest first, gives each checkpoint's message, when it was saved and how many triples it added
and removed. A long list scrolls, and so does what the one selected changed, beside it; *What changed*
and the line under it stay at the top.

1. Open the example, and the *History* tab.
2. Type "Before the payments" in *What changed*, and press ++enter++. *Checkpoint saved*, and the list
   has it, with "+208 −0": everything was new.
3. Rename "Gift wrapping" to "Gift wrap". The tab says "Since the last checkpoint: +1 −1 triples."

## Compare {#compare}

Click a checkpoint (or a commit) to see what changed, in either of two comparisons:

| Comparison | Shows |
|---|---|
| *Changes in this checkpoint* (*Changes in this commit*) | what it changed from the one before it |
| *Since then, to now* | how the model now differs from it |
| *Committed on* and the branch | for a branch other than the default: what the branch has against the default |
| *With the model now* | the same branch, against the model now |

and in either of two forms:

| Form | Lists |
|---|---|
| **By element** | each concept added, removed or changed: a name old → new, a relationship's ends, a view's shapes placed, moved or rerouted; and, at the end of its line, who changed it and when — *by Ada Lovelace, 20/11/2026, 16:40:31*, with their Git account and the la-gram on hover — from the later version's record of the edit ([Last changed](properties.md#last-changed)). A change made where edits are not recorded — in a text editor — names nobody. *Created*, *Modified* and the provenance are not changes of their own, and are left out |
| *As triples* | the triples added and removed, at most **500** of each, with the count of all |

1. Click "Before the payments".
2. Choose *Since then, to now* and *By element*: "1 changed", "Gift wrap", with its name (en) from
   “Gift wrapping” to “Gift wrap”.
3. Choose *As triples*: the `skos:prefLabel` "Gift wrapping" removed, and "Gift wrap" added.

## Restore {#restore}

*Restore this checkpoint*, under a checkpoint's changes, makes the model that checkpoint again. It asks
first, in *Restore this checkpoint*: *The model becomes the checkpoint of … Changes since the last
checkpoint are replaced — save a checkpoint first to keep them.* In a collaboration room, it is restored
for everyone in the room. *Restore* confirms.

The restore is one step to undo, in a diagram — each tab has steps of its own:

- the view you work in, when the checkpoint has it: a diagram there takes the step, a catalog or a matrix
  none;
- else a diagram both the model and the checkpoint have, put in use first: its tab, or opened in yours;
- else your diagram's tab, which stays on its view, gone, and keeps its name until undo brings the view
  back; put another tab in use, and it closes, the restore kept. Another restore there is a step more,
  and no view opens in the tab.

Undo takes the restore back while that diagram stays open. A catalog or a matrix takes no such step: with one
in use that the checkpoint has, or with one in use and no diagram taking over, the restore cannot be
undone — open a diagram first — and the steps a catalog in use had, its edits before the restore, go with
it ([Catalog](catalog-and-matrix.md#catalog-undo)). Nor can it be undone while no view is open, which happens when
a collaborator has deleted the model's last one: a view that the checkpoint brings opens then. The dialog says which
before you choose. A pull, a conflict's side chosen and *Open this version* are undone the same way;
*Open this version*'s dialog asks before the version is read, so with a catalog or a matrix in use it says
only that it may not be undoable.

1. Click "Before the payments", and choose *Restore this checkpoint*.
2. Choose *Restore*: "Gift wrap" is "Gift wrapping" again.

## Git commits {#git-commits}

For a model bound to a file in Git ([Git storage](git.md)), the tab also lists that file's commits,
newest first, beside the checkpoints: each with its message, its author — who la-gram wrote it for, from
[*You*](settings.md#you-tab) — and a link to it on the host.
They are read when the tab opens, and again on *Read again*; *Older commits…* reads more. A commit's
changes are shown as a checkpoint's, against the commit before it or the model now.

Each version of the file is read from the host once. The version before a commit is worked out from the
file at that commit and the commit's own changes to it, as GitHub or GitLab gives them: one small request
rather than the whole file again, so going down a long history of a large model stays quick. Where the
host gives no changes for the file (a large or binary change, a merge commit, a file renamed), or they do
not fit, la-gram reads the file whole. On GitLab it also reads the file whole for a commit that comes after
others that left the model alone, which GitHub's answer lets la-gram recognize. The versions read are kept
for the session, and on this machine when they were read from a public repository or with a token
remembered here ([Git versions](../reference/stored-data.md#git-versions)). They are compared beside the
page, so the canvas and the other tabs stay responsive; choosing another commit stops the comparison under
way, and a commit compared before shows again at once.

*Open this version* makes the model the file at that commit, after asking, as one step to undo
([as a restore is](#restore)), and still bound to its branch: the next save commits to the branch as usual.
A file from before la-gram first saved it, with no model of its own, keeps the open model's name and
settings. A commit that has the model in another
namespace, from before or after a move, asks a second time, *Open and move*: the open model moves there with
it, still bound to its file, and undo does not take the move back
([Moving the model to another namespace](git.md#namespace)).
Bound to a branch other than the default, the first entry is
the branch against the default (*Branch*, *What merging it into main would bring*).

*Copy link to this version*, beside it, copies a link that opens the file as that commit had it, and says
*Link copied: it opens models/shop.ttl as commit 1f0c2d3e had it.* From the web app the link is la-gram's
own address with the host's link to the file at the commit, so whoever follows it sees the model as it
was; from the desktop app it is the host's link, to paste into *File › Git › Open from Git…*. Opened by
such a link, the model is bound to no branch ([A version by its link](git.md#version-link)). Where the
browser does not let la-gram write to the clipboard, the link is shown instead, to copy by hand.

```text title="A link to a version, from the web app"
https://app.linked.archi/la-gram/?git=https%3A%2F%2Fgithub.com%2Facme%2Farchitecture%2Fblob%2F1f0c2d3e4a5b6c7d8e9f00112233445566778899%2Fmodels%2Fshop.ttl
```

1. Open a model from Git ([Open from Git](git.md#open-from-git)), and the *History* tab.
2. Click a commit, then *Open this version*: the model is the file as it was then.
3. Save to Git to commit it as the newest version, or undo.

## A concept's history {#concept-history}

*Show history*, in the right-click menu of an element, a relationship or a view — on the canvas, beside
*Show in model tree*, and on its row in the model tree — opens the *History* tab on the versions that
changed it. A line above the list says *History of* and its name, with *Show all* to list every version
again. Opening another model takes the filter off too.

The list is the checkpoints and, for a model bound to a file in Git, the commits that changed the
concept, newest first. Each says what it did to it — *added*, *changed* or *removed* — and who made the
change and when, from the version's record of the edit ([Last changed](properties.md#last-changed)); a
version that records no edit of it gives its own time and author. Click one to compare it as any other
version: the comparison opens at the concept, its row first and marked.

| Asked on | Lists |
|---|---|
| an element or a relationship, on the canvas or in the tree | the versions that changed it: its name, its type, its properties, a relationship's ends. A shape's history is its element's; placing or moving the shape is the view's change |
| a view, or the empty canvas of the open one | the versions that changed the view or its shapes: placed, moved, rerouted, removed |

A history is that of an IRI. Before the model was [moved to another namespace](git.md#namespace) the
concept had another, so its history stops at the commit of the move, and the line under the list says
which IRI it had before.

Commits are read from the host newest first, **200** at a go. Under the list, la-gram says how far it
read:

| Line | Means |
|---|---|
| *Reading… 120 commits looked at* | it is reading; what it has found so far is listed |
| *200 commits looked at*, with *Look further* | no reason to stop yet: *Look further* looks at the next 200 |
| *This is where it was made.* | the oldest commit listed added the concept. *Look further* reads on all the same: a concept removed and brought back was made more than once |
| *This is where the model was moved to this namespace: the history before it is under* and an IRI, such as `https://example.org/draft/element/3f2c…` | the oldest commit listed moved the model to its namespace, and the concept with it: before that commit it had the IRI shown, which you can select and copy |
| *The file's first commit.* | every commit of the file was looked at |
| *Its commits could not be read further:* and why, with *Try again* | the host refused, or could not be reached: *Try again* goes on from that commit |
| *No commit and no checkpoint changed it.* | it is in no version yet: made since the last save and the last checkpoint |

What a commit changed is worked out once, from the commit's own changes as a comparison is, and kept
([Git changes](../reference/stored-data.md#git-changes)). So the first history asked of a long file takes
about a fifth of a second a commit, and the next one, of any concept, asks the host only for the list of
commits and for those made since. Without a token GitHub answers 60 requests an hour: after some
fifty commits la-gram asks for a token to go on.

For a model not bound to a file in Git, the list has the checkpoints alone, and says so: *The model is
not bound to a file in Git: the checkpoints kept on this machine are its history here.*

1. Open a model from Git ([Open from Git](git.md#open-from-git)), and right-click an element on the canvas.
2. Choose *Show history*: the *History* tab lists the commits that changed it, and under them how many
   were looked at.
3. Click a commit: its changes, the element's first.
4. Choose *Show all* for the whole history again.
