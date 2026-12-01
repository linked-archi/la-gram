# Uploading a metamodel as several files or a folder — design

Recorded 2026-12-01.

## LU-DD-1 The kernel keeps the index; la-gram keeps the bytes

`UploadedAssetSource.addFiles(files)` takes `{ path, text? }` for each file of an upload (a *batch*): text for RDF
files, the path alone for images. It parses each RDF file once, indexes it (LU-DD-2) and returns a report: the
documents with their names, the metamodels declared (IRI, label, path), the images kept, the files left out, those
that could not be read, those that declare a model, and the conflicts. la-gram keeps each file's content — text, or
an image as a `data:` URL — to give it back on restore, and to draw an icon.

- **Why the kernel.** Where a metamodel's documents come from is the kernel's (`asset-sources.ts`), and the workspace
  takes uploads through the same class. The kernel never needs an image's bytes, only its path.
- **Why `data:` URLs for images.** They need no revoking, survive a restore as plain strings, and are inlined in an
  exported SVG or PNG as they are.

## LU-DD-2 Names, then typed subjects, then namespaces

Each RDF file is indexed under its *names* — `owl:Ontology`, `owl:versionIRI`, `skos:ConceptScheme`, `arch:Metamodel`
subjects — then the IRIs it gives an `rdf:type`, then their namespaces (up to and including the last `#` or `/`).
Every key is normalised by dropping a trailing `#` or `/`. A lookup tries the exact IRI registered with `add` (kept
for callers that name the document themselves), then the three indexes in order, newest batch first; within a
batch, the first file by path. A relative name (a file with `<onto#>` and no `@base`) is not indexed.

- **Why three levels.** A manifest names a document (`arch:modelConcepts <…/onto#>`) or an individual in it
  (`arch:notationSet acme:Standard`); the loader asks for the IRI up to the `#`, or the IRI itself in a slash
  namespace. A name is what a file says it is; a typed subject or a namespace only where no file says so.

## LU-DD-3 The source names the graph

`AssetDocument.documentIri` is the document's name *as the source has it*. The uploaded source answers with the
file's name (its `owl:Ontology`, else its scheme, else the IRI asked for); the bundled and remote sources answer with
the IRI asked for, as before. The loader names the graph, the status's `documentIri` and its dedup entry after it,
and records the file's path as the status's `location`.

- **Why.** Two references to one file by two spellings (`…/onto`, `…/onto#`) load it once, into the graph the
  conventions name it by: its ontology IRI.

## LU-DD-4 A claim stops the network, not the bundle

`AssetSource.claims?(iri)`: the uploaded source claims an IRI under the base of an uploaded manifest (its document
IRI up to the last `/`) when the upload brought another document under that base, unless the base is under
`https://meta.linked.archi/`. `ChainedAssetSource` asks every
source in order, but skips its `remote` sources for a claimed IRI. The loader reports a claimed IRI nobody provided
as `unavailable` with *Not among the uploaded files*.

- **Why a manifest's base.** Uploading a manifest with its documents says "this metamodel is here". A lone ontology
  does not, nor does a lone manifest — whose parts may be published (Req 1.6) — and a local edit of one published
  file must still have the other parts from the bundle or the site.
- **Why not the published site.** Its documents are, by definition, resolvable; a local copy of a published
  metamodel with a file missing should fall back to the published file.

## LU-DD-5 Icons by the path the IRI and the file end in alike

For each indexed RDF file, the kernel pairs its name's base with the file's folder: the IRI's path segments (fragment
and trailing `/` dropped) and the file's (extension dropped) are matched from the end; what is left of each is the
pair (`https://acme.example/ea/` ↔ `acme/`). When nothing matches, the IRI's last segment and the file's name are
taken to correspond. `resourcePathFor(iri)` tries each pair whose IRI base the icon IRI starts with, newest batch
first, then the one kept image of the icon's file name. la-gram's `iconHref` asks its uploaded icons first
(`setUploadedIcons`), so the canvas, the palette, the tree and the exports draw it.

## LU-DD-6 Loading an upload

`App.loadAssetFiles(files)`: `addFiles`, then each declared metamodel loaded (unloaded first if loaded), then — with
no manifest — each document loaded as an asset of the first loaded metamodel, a file declaring an `arch:Model` left
out. One message reports it (LU-10).

## LU-DD-7 Kept in IndexedDB, restored before anything loads

`UploadStore` (`src/upload/upload-store.ts`): one record per batch in the database `scopedName('la-gram-uploads')` —
its id, time and files. `createApp` takes the restored batches and registers them before the startup metamodels;
nothing is loaded from them until a model, the menu or `?metamodel=` asks. Memory where IndexedDB is refused.

## LU-DD-8 Reading files, folders and drops

`src/upload/read-files.ts`: an `<input type=file multiple>` for files, `webkitdirectory` for a folder (each file's
`webkitRelativePath`), and for a drop the entries of `DataTransferItem.webkitGetAsEntry()`, taken synchronously in
the drop handler and read recursively (`readEntries` until it returns none). Files are filtered by LU-2 before they
are read. The window's drop handler takes a drop only when it carries files (`dataTransfer.types` has `Files`), so the
palette's drag onto the canvas is untouched.
