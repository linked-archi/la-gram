# The Linked.Archi IRI layout in la-gram — requirements

`{ns}` is a model's namespace and `{p}` its prefix
(`vann:preferredNamespacePrefix`, `m` by default).

## Part 1 — Turtle and TriG

- **R1** An IRI of the model a file is about is written with the first of these that applies:
  1. a prefix, where the rest is a plain local name: `{p}:model`, `{p}e:{id}`, and every flat name la-gram
     minted before, `{p}:element-{uuid}`;
  2. a prefix per view, for a shape and its parts. Current names write as `{p}v{hash}:node-{id}` and
     `{p}v{hash}:link-{id}-point-0`. A `/` in an existing fragment is still escaped as `\/`.
  3. relative to `@base <{ns}>`: `<element/component/default/payments>`, `<view/v1/node/n1>`;
  4. in full.
- **R2** The prefixes per kind are `{p}e:` element, `{p}r:` relationship, `{p}v:` view, `{p}f:` folder, `{p}d:`
  decision, `{p}doc:` documentation, `{p}s:` stakeholder and `{p}g:` graph, each `{ns}{kind}/`; a file has the ones its IRIs use.
- **R3** A file has a prefix per view it writes shapes of, `{p}v{hash}:` for `{view}#`, where `{hash}` is the
  first 8 hex characters of the SHA-256 of the view's IRI. A view keeps its prefix when other views are added
  or removed.
- **R4** Of two views with one prefix, the view whose IRI sorts first keeps it, and the other's shapes are
  written relative to `@base`.
- **R5** A derived prefix that a known vocabulary binds to another namespace is not bound: the vocabulary keeps
  it, and those IRIs are written by the next rule that applies.
- **R6** `@base <{ns}>` is written when an IRI in the file is written relative to it, and only for a namespace
  that is an `https:` or `http:` IRI ending in `/`, with no `#` or `?`.
- **R7** IRIs of any other model are written in full, and vocabulary IRIs with their prefixes as before.
- **R8** A file read back gives the triples written, with n3 and with Oxigraph.
- **R9** The same model gives the same text (Req 9.12).
- **R10** A copy as Turtle is written the same way, for the model it was copied from.

## Part 2 — Minting

- **R11** A new element, relationship, view or folder is `{ns}{kind}/{uuid}`; a new node or link is
  `{view}#node-{uuid}` or `{view}#link-{uuid}`. A new part is joined to its owner with `-` after a `#`
  and `/` elsewhere. A view whose IRI already has `#` uses flat shape names in the model namespace.
- **R12** A relationship is minted in its model's namespace, never in the namespace of its source's IRI.
- **R13** An imported Exchange file is named as the ArchiMate converter names it.
- **R14** A new model's namespace, or a changed one, is an `https:` or `http:` IRI ending in `/`, with no `#`
  or `?`.

## Part 3 — Reading

- **R15** The triples establish ownership. When editing its own styles or routes, a placement accepts
  names joined to it with `/` or `-` as described in [Converted styles and routes](design.md#converted-styles-and-routes).
- **R16** Changing a model's namespace keeps every local part as it is.

## Part 4 — Git

- **R17** A merge in which one side moved the model to another namespace — `la-gram-git merge`, and every merge
  la-gram makes — first moves base and the other side after it: each IRI in the old namespace gets the new one
  with its local part as it is, the model its new IRI, and the model's `vann:preferredNamespaceUri` the moving
  side's; an IRI the moving side still has, which its move left alone, stays. Both sides moved it alike: base is
  moved. Each to a namespace of its own: not merged, and the merge driver leaves ours, with exit code 1. A
  namespace set without moving the IRIs is merged as the statement it is.
- **R18** `la-gram-git check` reports, without failing the file: an IRI in the namespace outside the layout; a
  shape not named in the view its `arch-vis:view` names; a part not named under its owner; an IRI with more than
  one `#`; an IRI holding a character a path segment cannot; a model without `vann:preferredNamespaceUri`; a
  namespace that is not an `https:` or `http:` IRI ending in `/`, with no `#` or `?`; and a name minted before
  the layout, as legacy.
- **R19** Model settings asks before it moves the IRIs of a model saved to Git, naming the file. The model stays
  bound to its file, and *Save to Git* commits the move there.
- **R20** *Pull from Git*, *Merge with the newer version*, and *Update from main…* follow a namespace move in
  a version of the same model. *Open this version* asks before following it. Remote checks can observe a move,
  and automatic pulls and auto-commits leave it for a manual action.

## Part 5 — Derived relationships

- **R21** A relationship la-gram makes for a link stated only as a triple is `{ns}relationship/{digest}`, where
  `{digest}` is the first 20 hex characters of the SHA-256 of the triple's subject, predicate and object IRIs
  joined by single spaces: the IRI meta's ArchiMate derivation rules give the same triple. One made before keeps
  its name, and no second one is made beside it.
- **R22** `la-gram-git check` counts the derivation rules' former names, `{ns}derivation-{sha1}` and
  `{ns}derivation-activity-{sha1}[-association]`, as legacy. Their names now, a derivation
  `{ns}relationship/{digest}`, its activity `…/activity` and the activity's association `…/activity/association`,
  are in the layout.
