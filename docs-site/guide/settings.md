---
title: Settings
description: la-gram's settings, under File › Settings… — the metamodels the menu offers, the advice validation leaves out, the name recorded with your edits, the open model's styles, the modules, and Git storage.
---
# Settings

*File › Settings…* holds what you set for yourself, kept on this machine — and the open model's
[styles](#styles-tab), which are the model's. What the installation sets, in its
[deployment configuration file](../reference/configuration.md), is shown and not offered for change.

## The dialog {#the-dialog}

*File › Settings…* (*modules, defaults*) opens *Settings*: *Kept on this machine, and applied at once —
but for Styles, which are the open model’s, saved with it. What the deployment sets is shown, not offered
for change.* It has a tab for each part:

| Tab | Shown |
|---|---|
| *Metamodels* | always |
| *Validation* | always |
| *You* | always |
| *Styles* | always |
| *Git storage* | while Git storage is on |
| *Modules* | when there is a module to switch |

*Apply* applies every tab at once; *Cancel*, or ++esc++, changes nothing. ++up++ and ++down++ move
through the tabs. A field with a problem opens its tab, marked, and *Apply* waits until it is put right.
*Metamodels › Choose which to show…* opens the dialog at its *Metamodels* tab, the Validation tab's
*Advice…* and *… shapes switched off* at its *Validation* tab, and the Appearance tab's
*Manage styles…* at its *Styles* tab. The settings are kept in this browser's `localStorage` (in the
desktop app, on the computer), not in the model; the styles are kept in the model.

1. Choose *File › Settings…*.
2. Click *Git storage*, change a field, and choose *Apply*.

## Metamodels tab {#metamodels-tab}

*Which metamodels the Metamodels menu offers.* The tab has a checkbox for each catalogue entry, grouped
as the menu groups them, *Core*, *Modelling languages*, *Frameworks* and *Extensions*, each group with
*All* and *None*. At first, ticked are the fourteen la-gram offers — ArchiMate 4.0 and 3.2, C4 Model, EDGY 23,
UML 2.5.1, ADMIT, ATAM, DoDAF 2.02, EA on a Page, TOGAF, UAF 1.2, Architecture Decisions, Architecture Processes
and Reference Architecture — or those the installation offers
([configuration](../reference/configuration.md#metamodels)). Ticked, an entry is in the menu; unticked, it is left
out: a metamodel that is loaded is listed there anyway, and *Load by IRI…* reaches any. What is kept is what you
changed — the entries you added and those you took away — so an entry you left as it was follows the
installation's choice, and one the catalogue gains later is hidden until you tick it.

1. Choose *Metamodels › Choose which to show…*.
2. Under *Modelling languages*, tick **BPMN 2.0.2**, and *Apply*. The menu offers BPMN.
3. Under *Extensions*, choose *None*, and *Apply*. The menu has no *Extensions* section, and
   *Choose which to show…* says how many are hidden.

## Validation tab {#validation-tab}

*How large a model is validated by itself, and the advice validation gives — the shapes that report
Warnings or Infos — by document.*

*Validate by itself, models up to*: a larger model, when it opens or grows past it, is
[not validated](validation.md#size-limit) until you choose *Validate anyway* in the Validation tab.

| Value | A model is validated by itself |
|---|---|
| 100,000 triples | up to 100 000 triples |
| **200,000 triples** | up to 200 000 triples (the default) |
| 500,000 triples | up to 500 000 triples |
| 1,000,000 triples | up to a million triples |
| any size | whatever its size |

Under it, the tab lists each loaded shapes document that gives advice, by its title, with *All* and
*None*, and under it its shapes, one to a row:

| In a row | Shows |
|---|---|
| the checkbox | the shape's name and severity: *Single Point of Failure (Info)* |
| under it | what it checks, its definition, when it has one |
| in quotes | what its findings say, their values left as …: *“Service … is provided by only one technology element (…).”* |
| the link | its IRI, which opens its page in the metamodel's documentation |

Every one is **ticked** at first. Unticked, a shape is left out of validation, and the [Validation
tab](validation.md#switching-advice-off) says how many are: *1 shape switched off*. *None* leaves out its
document whole, and so the advice it gains later. A finding's *Switch off…* opens the tab at its shape's
row, scrolled to and marked.

*Filter by name, message or IRI*, over the list, keeps the shapes that hold every word typed — in their
name, what they check, what their findings say or their IRI — and the documents they are in: *single
point* leaves *Single Point of Failure (Info)*. *All* and *None* then act on the shapes shown. Enter in it
filters, and does not apply.

A shape that reports Violations is a rule, such as a relationship the tables forbid, and is not listed:
rules always run. What is left out is kept in this browser: [la-gram-git](../reference/la-gram-git.md),
another browser and other tools check everything.

1. Choose *File › Settings…*, then *Validation*, or *Advice…* in the Validation tab.
2. Type *single point* in the filter: *Single Point of Failure (Info)*, and what its findings say. Untick
   it, and *Apply*.

## You tab {#you-tab}

*Recorded with your edits, in the model you save — who changed a concept, and when — and as the author of
your commits and checkpoints. In a shared room, the others see your name. Kept on this machine. Without a
name, your Git account's is recorded, else your collaboration name in a shared room.* What la-gram records is
in [Last changed](properties.md#last-changed), and the name that a room shows in
[The name the others see](collaboration.md#your-name).

| Field | Value | Default |
|---|---|---|
| *Name* | as others should see it, written into the model as the user's `schema:name`, the author of your commits and checkpoints, and your name in a shared room: `Ada Lovelace` | **empty**: your Git account's name, else your collaboration name in a shared room, else nobody but la-gram |
| *Email* | optional, written into the model with the name (`schema:email`) and the author's address of your commits; one address is one user, whatever its case | **empty** |
| *Git account* | read-only, to copy: the account your token acts for on the open model's Git host, its username and page, `ada · https://gitlab.com/ada`; la-gram reads it from GitLab or GitHub when you open or save a model there with a token ([Git storage](git.md#who-commits)). [*Model settings*](models-and-views.md#model-settings-git) shows it too, beside the model's address in Git | **None yet** |
| *Record my Git account with my edits* | the account's page and username written into the model with your name: one person is then one user in every model, on every machine | **ticked** |

A change applies to the next edit after the model is opened or saved, and the others in a shared room see a
changed name at once. An email that is not an address is refused: *The email address is not one.*

1. Choose *File › Settings…*, and *You*.
2. Type `Ada Lovelace` in *Name*, and choose *Apply*.
3. Rename an element: its *Last changed* says *by Ada Lovelace*.

## Styles tab {#styles-tab}

*The open model’s styles, saved with it for everyone who opens it — not on this machine. A style has a look
for every presentation and, where an audience sees it otherwise, one for that presentation: click a look to
change it. Applied as one step, to undo.* The [Appearance tab](appearance.md#styles) gives a style to what is
selected; this tab changes the styles themselves. Its *Manage styles…* opens it, at the style the selected are
based on.

Each style set is a section: its name, which you can type over, and *Delete set*. Under it, a grid:

| In the grid | Shows | Does |
|---|---|---|
| a row | a style: its name, which you can type over, and × | × deletes the style |
| *Every presentation* | the style's look for everyone, as a small preview | click it to change that look |
| a column for each presentation, such as *Executive / C-Level* | the style's look for that audience; **faded** while it has none, drawn as for every presentation | click it to give it a look of its own there |

The look clicked opens under the grid, *‹style›, for ‹presentation›*, with the
[Appearance tab's fields](appearance.md#appearance-tab). What a look for a presentation does not set is the
style's look for every presentation; *Same as every presentation* takes it away. *+ New style* adds a style to
the set, and *+ New style set* a set with one style; a new model has none until you add one, or save a look
with *Save as style…*.

*Apply* writes every change at once, as one step you can undo. Everything given a style is drawn as it now is,
in every view. A style deleted, or a set, leaves its look with what was given it, in every presentation, as
its own; a set left without a style goes. A style or a set without a name is refused: *Every style set and
every style needs a name.*

<figure markdown="span">
  ![The Styles tab of Settings: the set Standard styles, its style Strategic in orange for every presentation, faded for most presentations and red for Executive / C-Level, which is open under the grid with its fields: Fill colour #d93025, Line colour, Line width, Icon colour, Text alignment and Font.](../assets/screenshots/guide/settings/styles-tab.png)
  <figcaption>The Styles tab, a look for executives open.</figcaption>
</figure>

1. Select "Web shop", set its *Fill colour* to orange, and choose *Save as style…*: name it "Strategic".
2. Choose *Manage styles…*: *Settings* opens at *Styles*, with *Strategic, for every presentation* open.
3. Click the *Executive / C-Level* cell of "Strategic", set *Fill colour* to red, and choose *Apply*.
4. In the toolbar's *Presentation*, choose **Executive / C-Level**: "Web shop" is drawn red; for every other
   presentation, orange.

## Modules tab {#modules-tab}

*Parts of la-gram that can be switched off. Off, a module shows nothing, loads nothing and talks to no
one.* Each module has its checkbox:

| Checkbox | Default | Does |
|---|---|---|
| *Git storage — open a model from a GitHub or GitLab repository, and save it there as a commit* | **on**, or what the deployment says | switches Git storage on or off, at once and at the next start |
| *Suggested properties — “Suggested for ‹type›” under the Properties tab: what the type declares and what others of its type have, not filled in yet* | **off**, or what the deployment says | shows or hides [*Suggested for ‹type›*](properties.md#suggested); off, nothing is suggested when a concept is selected |
| *Validation — the model checked against its metamodels’ shapes as it changes; off, a large model opens without the memory and the time that takes* | **on**, or what the deployment says | validates the model, or [not at all](validation.md#switching-validation-off): off, the Validation tab says so and finds nothing |
| *ArchiMate 4 exchange (draft) — import and export ArchiMate 4 models in the draft ArchiMate 4 exchange format: a test feature, which follows the draft as it changes* | **on**, or what the deployment says | on, [*Import ArchiMate exchange…*](files.md#import-archimate-exchange) reads a file in the draft format as an ArchiMate 4 model, and [*Export ArchiMate exchange…*](files.md#export-archimate-exchange) writes an ArchiMate 4 model in it; off, both say *The ArchiMate 4 exchange format is a draft, read and written as a test feature: switch on “ArchiMate 4 exchange (draft)” in File › Settings… › Modules.* |
| *Annotations — notes, shapes, lines and highlights drawn over a diagram to present it. When this module is off, diagrams are drawn without their annotations, and the model keeps them.* | **on**, or what the deployment says | draws a model's [annotations](canvas.md#annotations) and offers the tools for making them. While it is [off](canvas.md#switching-annotations-off), every diagram is drawn without annotations, the toolbar and the menus offer nothing for them, and the model keeps them |

A deployment can set a module `on` or `off` (until you switch it here) or `unavailable` (not offered).
`?git=off`, `?suggestions=off`, `?validation=off`, `?archimate4-exchange=off` or `?annotations=off` in the address
switches that module off for the session only, and a build can leave Git storage out.

1. Choose *File › Settings…*, and *Modules*.
2. Untick the Git storage box, and choose *Apply*. la-gram says "Git storage is off.", and the *File*
   menu has no Git entries.

```text
https://app.linked.archi/la-gram/?git=off
```

## Git storage tab {#git-storage-tab}

*Defaults for new files, regular remote checks and tokens. Empty: the default the hint names.* Each
field's hint says what an empty one means.

| Field | Values | Empty means |
|---|---|---|
| *Git hosts allowed* | read only, shown when the deployment lists hosts: each with its kind | — |
| *Default repository* | an `https://` link to a repository | the deployment's, else **the last one used** |
| *Default branch* | a branch name | the deployment's, else **the repository's default** |
| *Folder for new files* | a folder in the repository, `models` or `arch/models`; `.` for its top | the deployment's, else **`models`** |
| *Commit message* | a template: `{action}` (Add, Update), `{model}`, `{path}`, `{branch}` | **`{action} {model}`** |
| *New branch names start with* | text | **`la-gram/`** |
| *Check for remote changes* | **Off**, Every 1 minute, Every 2 minutes, Every 5 minutes, Every 10 minutes | **Off**; for example, Every 2 minutes checks the bound file while the app is visible and online |
| *Pull automatically when unchanged locally* | **Off**, On | **Off**; with regular checks enabled, incorporates incoming versions only while there are no local Git changes |
| *Destination* | read only: the model IRI, host, repository, branch and file for auto-commit | open or save a model from Git first |
| *Auto-commit* | **Off**, After idle, At interval | **Off** for each model and destination; for example, After idle saves after you stop editing |
| *Idle time* | 1 minute, **2 minutes**, 5 minutes, 10 minutes | **2 minutes**; applies to After idle |
| *Commit interval* | 5 minutes, **10 minutes**, 15 minutes, 30 minutes | **10 minutes**; applies to At interval, and skips unchanged content |
| *Remember tokens* | read only, when the deployment says `never`: *Never: a token is kept for the session only* | — |
| *Offer to remember a new token, ticked* | a checkbox: whether the access token dialog's *Remember* starts ticked | **off** in the web app, **on** in the desktop app |
| *Forget the token for* a host | a checkbox for each host with a token kept: ticked, *Apply* forgets it, in memory and remembered, and the versions of its files History kept ([Git versions](../reference/stored-data.md#git-versions)), with what it kept of their commits' changes ([Git changes](../reference/stored-data.md#git-changes)) | — |
| *Forget the host kinds learned* | a checkbox, with the hosts la-gram has learned to be GitHub or GitLab: ticked, *Apply* forgets them | — |

*Apply* checks the fields first, and a problem opens the tab: a repository link it cannot read (or on a
host the deployment does not allow), a branch name Git would refuse, a folder that starts with `/` or has
`.` or `..` in it, and a prefix a branch name **cannot start with** (*New branch names cannot start with
“…”.*).

1. Choose *File › Settings…*, and *Git storage*.
2. In *Default branch*, type `main`; in *Folder for new files*, `architecture/models`; and in
   *Commit message*, `{action} {model} on {branch}`.
3. Choose *Apply*. The next *Save to Git…* proposes `architecture/models/acme-online-shop.trig`, and the
   message "Add Acme online shop on main".

The synchronization options apply to the open bound model, outside shared rooms. Checks and automatic
pull never commit; *Auto-commit* needs a separate opt-in for the named destination.
The *Git* tab shows results and pause reasons; its *Git settings…* button opens this settings tab.
See [Git status and regular checks](git.md#regular-checks) for timing, multiple tabs and private access,
and [Optional auto-commit](git.md#auto-commit) for examples and persistent pause/resume behaviour.

What a deployment sets shows here as it is. With this deployment configuration, *Git hosts allowed*
lists the two hosts, *Remember tokens* says *Never*, and *Folder for new files* is `architecture/models`
when empty:

```json title="la-gram.config.json"
{
  "git": {
    "hosts": [
      { "host": "github.com", "kind": "github" },
      { "host": "git.example.com", "kind": "gitlab" }
    ],
    "rememberTokens": "never",
    "defaults": { "folder": "architecture/models" }
  }
}
```
