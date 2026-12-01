# Uploading a metamodel as several files or a folder (LU)

Recorded 2026-12-01. **Done** (2026-12-01). Files here: `requirements.md` (LU-n), `design.md` (LU-DD-n) and `tasks.md`, the checklist.

## Goal

*Metamodels › Upload metamodel or asset file…* took one file. A metamodel of one's own is several: a manifest, its
ontology, taxonomy, notation, shapes, viewpoints, and the notation's icons. Their IRIs are often not dereferenceable
(`https://acme.example/ea/onto#`, an intranet host, a name never published). la-gram takes several files or a folder
at once, records which uploaded file stands for which IRI, and loads the metamodel from those files without asking the
network for them.

What went wrong with one file at a time:

1. One file per pick: the input had no `multiple` and no folder.
2. Order mattered. A manifest uploaded first asked the network for its parts (10 s each, then *unavailable*); parts
   uploaded after it were attached to the first loaded metamodel (usually ArchiMate), not to the one that names them.
3. Exact IRIs only: a file was registered under its `owl:Ontology` IRI as written, while the loader asks for the
   document IRI up to and including the `#`; `<…/onto>` and `<…/onto#>` missed each other, and so did an individual
   in a slash namespace (`…/notation/Standard`).
4. A file naming no `owl:Ontology` or `skos:ConceptScheme` was refused.
5. The notation's icons were asked of their (unresolvable) web addresses; the folder's own SVGs were not used.
6. Uploads were gone after a reload, so a model saved with `arch:modelConformsToMetamodel` an uploaded metamodel
   reopened with it missing.

## Decisions (confirmed 2026-12-01)

1. **Kernel first.** The index of uploaded files, the IRI matching, the namespaces an upload stands for and the icon
   mapping belong to the kernel's `UploadedAssetSource` and loader (`linked-archi-kernel`), released as a repacked
   `0.1.5` and installed in la-gram. The workspace uses the same class and gets it with its next install.
2. **Kept across reloads.** Uploaded files are kept in the browser (IndexedDB, by channel), restored before the
   startup metamodels load, and listed in the Metamodels menu under *Uploaded*; *Forget uploaded files…* removes them.
   Sharing them with a collaboration room is queued, not part of this task.
3. **Icons from the folder.** An icon IRI under an uploaded document's base is drawn from the uploaded file at the
   matching path.
4. **One menu item, and drop.** *Upload metamodel or asset files…* opens one dialog that takes files or a folder
   (chosen or dropped); dropping files or a folder on la-gram's window does the same.
5. **No fetch inside an uploaded metamodel's namespace.** An IRI under the base of an uploaded manifest that no
   uploaded file provides is reported at once as not among the uploaded files, rather than fetched. The published
   site's namespace (`https://meta.linked.archi/`) is never claimed, so a local edit of a published file still has its
   other parts from the bundle or the site; the bundle is asked in any case. *2026-12-01, while building it:* a
   manifest claims its base only when the upload brings another of its documents — a manifest uploaded alone has its
   parts from the usual sources, as Req 1.6 has always said.

## Where the work is

- **linked-archi-kernel**: `metamodel-manager/asset-sources.ts` (`UploadedAssetSource.addFiles`, the index,
  `claims`, `resourcePathFor`, `ChainedAssetSource`), `metamodel-manager/metamodel-loader.ts` (the graph named by the
  source's document IRI, the status's `location`, the message for a claimed IRI), `metamodel-manager/interfaces.ts`;
  tests in `metamodel-manager/__tests__/uploaded-files.test.ts`; `specs/kernel/` (KReq 3.6–3.8, KD-27).
- **la-gram**: `src/app.ts` (`loadAssetFiles`, restore at start), `src/upload/` (reading a folder or a drop, the
  browser store), `src/ui/mount-ui.ts` (the command, the dialog, the window drop, *Show loaded assets*),
  `src/ui/panels/app-toolbar.ts` (the menu), `src/ui/canvas/notation-shapes.ts` (`iconHref` asks for an uploaded
  icon first); the specs (Req 1.6, 1.15–1.18, key design decision 74), the README and
  `docs-site/guide/metamodels.md`.
