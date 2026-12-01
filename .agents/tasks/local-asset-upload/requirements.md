# Uploading a metamodel as several files or a folder — requirements

Recorded 2026-12-01. la-gram's Req 1.6 and 1.15–1.18 and the kernel's KReq 3.6–3.8 say the same once done.

## Taking the files

- **LU-1** *Metamodels › Upload metamodel or asset files…* opens a dialog that takes several files or one folder,
  chosen with *Choose files…* or *Choose folder…*, or dropped on it. Files or a folder dropped on la-gram's window are
  taken the same way, without the dialog.
- **LU-2** A folder is read with its subfolders. Hidden files and folders (a name starting with `.`) are left out.
  RDF files (`.ttl`, `.trig`, `.jsonld`, `.json`, `.rdf`, `.owl`, `.nt`, `.nq`) are read; images (`.svg`, `.png`,
  `.jpg`, `.jpeg`, `.gif`, `.webp`) are kept as possible icons; anything else is left out and counted.
- **LU-3** The files of one upload are all registered before anything is loaded, so the order in which they are
  given does not matter.

## Which file stands for which IRI

- **LU-4** An uploaded RDF file is found by every IRI it can be referred to by: its `owl:Ontology`, `owl:versionIRI`,
  `skos:ConceptScheme` and `arch:Metamodel` IRIs, each with or without a trailing `#` or `/`; failing those, by an IRI
  it gives a type (`am4not:ArchiMate40StandardNotation`), then by the namespace of such an IRI.
- **LU-5** A document loaded from an uploaded file is in the graph named by the file's own IRI (its `owl:Ontology`,
  else its scheme, else the IRI asked for), so `<…/onto>` and `<…/onto#>` are one graph.
- **LU-6** Two files of one upload claiming the same IRI are reported; the first by path is used. A later upload
  stands for an IRI in place of an earlier one.
- **LU-7** An IRI under the base of an uploaded manifest (its document IRI up to the last `/`) that came with another
  of its documents, and that no uploaded file provides, is not fetched: it is reported *unavailable*, *not among the uploaded files*. The bundle is still asked. No
  base under `https://meta.linked.archi/` is claimed.

## Loading

- **LU-8** Each `arch:Metamodel` an upload declares is loaded beside those loaded; one already loaded is loaded again
  from the new files. The upload's files no manifest reaches are not loaded, and are reported as not used.
- **LU-9** An upload that declares no `arch:Metamodel` loads each of its RDF files as an asset added to the first
  loaded metamodel, as a single file always was — except a file that declares an `arch:Model`, which is reported as a
  model to open with *File › Open…*.
- **LU-10** What was loaded is said in one message: the metamodels, how many files were used, and how many were not
  used, could not be read or were left out.
- **LU-11** *Show loaded assets…* shows an uploaded document with its file's path, and lists every uploaded file under
  *Uploaded*, with the IRI it stands for.

## Icons

- **LU-12** An icon IRI (`arch-vis:iconSymbol`, `arch:prefVisNotation`) under the base of an uploaded RDF file is drawn
  from the uploaded image at the matching path: the IRI's base is matched to the file's folder by the path they end
  in alike (`https://acme.example/ea/notation#` in `acme/notation.ttl` makes `https://acme.example/ea/icons/x.svg`
  `acme/icons/x.svg`). Failing that, from the one uploaded image of that file name. Exported SVG and PNG carry it.

## Kept

- **LU-13** Uploaded files are kept in the browser, by channel, and taken again when la-gram starts, before the startup
  metamodels and before a model is opened: a model that conforms to an uploaded metamodel opens with it.
- **LU-14** The Metamodels menu lists the uploaded metamodels under *Uploaded*, each to add or switch to as a
  catalogue entry is, and *Forget uploaded files…*, which asks, then removes them all; what is loaded stays loaded
  until unloaded or reloaded.
