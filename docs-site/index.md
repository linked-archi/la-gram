---
title: la-gram
description: la-gram, the semantic modeller for enterprise and IT architecture, its web and desktop apps, la-gram-git and the collaboration server.
---
# la-gram

*Semantic Modeller for Enterprise and IT Architecture*, built on
[Linked.Archi](https://meta.linked.archi/) metamodels.

The model lives in an RDF store; the diagram, the model tree, the files and the collaboration document
are views of it. la-gram works with any metamodel that follows the Linked.Archi principles, loaded while
it runs, so the palette, the relationship rules, the notation and the validation all come from data:
ArchiMate 4.0, ArchiMate 3.2, Basic and the Architecture Decisions and Architecture Processes extensions are bundled, every other language, framework and extension
published on [meta.linked.archi](https://meta.linked.archi/) is a menu entry away, and your own loads from
an address or a file.

[Open la-gram](https://app.linked.archi/la-gram/){ .md-button .md-button--primary }
[Open the example model](https://app.linked.archi/la-gram/?model=docs/examples/shop.ttl){ .md-button }
[Open the example in the alpha](https://app.linked.archi/la-gram-alpha/?model=docs/examples/shop.ttl){ .md-button }

The alpha, at [app.linked.archi/la-gram-alpha](https://app.linked.archi/la-gram-alpha/), is the next release as
it is being made, published from each change to la-gram's `main` branch, with
[its own documentation](https://app.linked.archi/la-gram-alpha/docs/). What you set, remember or save in it
stays apart from the release's ([Data kept on your machine](reference/stored-data.md)).

## What there is

| Product | What it is | Where to get it |
|---|---|---|
| The web app | la-gram in the browser: nothing to install, models opened from and saved to files or Git | [app.linked.archi/la-gram](https://app.linked.archi/la-gram/) |
| The desktop app | the same app for macOS, Windows and Linux, working offline with everything bundled | [Download](getting-started/desktop.md#download), or *Download the desktop app…* in la-gram's menu; every release on the project's [Releases page](https://github.com/linked-archi/la-gram/releases) |
| la-gram-git | the command line for model files in Git: check, fix, diff and merge them, in CI too | [`@linked.archi/la-gram-git` on npm](https://www.npmjs.com/package/@linked.archi/la-gram-git); the [container image](reference/container-image.md#tags) `ghcr.io/linked-archi/la-gram-git` |
| The collaboration server | a small Node server for real-time rooms that share a model | [`@linked.archi/rooms-server` on npm](https://www.npmjs.com/package/@linked.archi/rooms-server); the container image `ghcr.io/linked-archi/rooms-server` |

la-gram-git is built from la-gram's own engine, so it says of a model file what la-gram would. Its
commands are in the [la-gram-git reference](reference/la-gram-git.md), and how to run it on every merge
request in [la-gram-git in CI](reference/la-gram-git-ci.md).

## Where to go next

- [Getting started](getting-started/index.md): open la-gram in the browser or as a desktop app, then make
  [your first model](getting-started/first-model.md).
- [User guide](guide/index.md): the workbench part by part, from the canvas to Git storage.
- [Reference](reference/index.md): URL parameters, the deployment configuration file, keys, file formats
  and the la-gram-git commands, each option on its own, with la-gram-git in CI and its container image.
- [Troubleshooting and FAQ](troubleshooting.md): when something does not do what you expect.

Hosting la-gram — its web app and its collaboration server —, building and testing it, and releasing it are
in its repository, for whoever does them: [HOSTING.md](https://github.com/linked-archi/la-gram/blob/main/HOSTING.md),
[DEVELOPING.md](https://github.com/linked-archi/la-gram/blob/main/DEVELOPING.md) and
[RELEASING.md](https://github.com/linked-archi/la-gram/blob/main/RELEASING.md).

## Licence {#licence}

la-gram is licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), with its
[NOTICE](https://github.com/linked-archi/la-gram/blob/main/NOTICE): `la-gram, part of Linked.Archi
(https://linked.archi)`. A work that redistributes la-gram, changed or not, carries that notice and shows it
wherever it shows such notices, such as an About box (section 4(d) of the licence).

Each diagram shows [Linked.Archi's mark](guide/canvas.md#linked-archi-mark) at its bottom right. If you build on
la-gram, please keep it: it is how people find the project. That is a request; the licence does not require it.
The Linked.Archi name and mark are not licensed with the code (section 6): say that your work is built on
la-gram, but don't present a changed version as la-gram or as Linked.Archi.

The metamodels la-gram bundles are Linked.Archi's, each under the licence it states. The open-source packages
built into it are each under their own licence: *About la-gram › Third-party licences* lists them, with their
texts.
