# Tasks: la-gram

The checklists record work by phase. `(Req n.m)` points to
[Requirements](requirements.md). Tests named in *italics* cover the task.

---

## Phase 0: Foundation

### Task 1: Metamodel loading (Req 1)
- [x] Load the default metamodel (ArchiMate 4.0) at startup; `?metamodel=` for others
- [x] Parse the manifest; follow `arch:*` asset properties and `owl:imports` — *metamodel-loader.test*
- [x] Load a level of references in parallel, `Accept: text/turtle` only — *asset-sources.test*
- [x] Asset source chain: uploaded → bundled → remote; `?assets=` modes — *asset-sources.test*
- [x] Snapshot sync defaults to the published site; explicit local checkout and forced online modes, read-only check and staging before writes (Req 1.9) — *sync-assets.test*
- [x] Native bulk load into Oxigraph (13× faster on the relationship shapes)
- [x] Per-document status (loaded / already-loaded / skipped / unavailable / error, origin, triples); "Show loaded assets"
- [x] Skip derivation rules, deliverable templates, reference models and the framework document. Load reference data and question sets (Req 1.19) — *metamodel-loader.test, property-catalog.test, questions.test*
- [x] Built-in catalogue of the 25 published metamodels (no endpoint exists) — `catalogue.ts`
- [x] Add a metamodel; switch to one (replace); unload one — *workbench.test*
- [x] Load by IRI; upload a manifest or an individual asset (role inferred) — *asset-sources.test*
- [x] Upload several files or a folder, chosen or dropped, as one metamodel whose IRIs resolve nowhere: every file
  found by every IRI it can be referred to by, the graph its own name, no fetch under an uploaded manifest's base
  (Req 1.15, 1.16; the kernel's KReq 3.6–3.7) — *uploaded-files.test* (kernel), *uploads.test, upload-ui.test,
  workbench.spec*
- [x] Icons of an uploaded notation from the uploaded images (Req 1.17) — *uploaded-files.test* (kernel),
  *uploads.test, workbench.spec*
- [x] Uploads kept in the browser, offered under *Uploaded*, restored before the startup metamodels; *Forget uploaded
  files…* (Req 1.18) — *uploads.test, upload-ui.test, workbench.spec*
- [x] Several metamodels at once; palette, rules and validation use the union
- [x] Bundle ArchiMate 4.0 and 3.2 with core, core-vis and their shapes; icons for both offline
- [x] Bundle the Architecture Processes extension beside Architecture Decisions (Req 1.14) — *bundled-assets.test*
- [x] Remote metamodel verified live in the browser (C4, 9 documents) — *workbench.spec*
- [x] Publish a machine-readable catalogue on meta.linked.archi and read it instead of the built-in list — done (2026-10-18), see the change log. In meta: the documentation generator moved into the repository and compiled from the checkout; the catalogue built as RDF, checked by shapes, negotiated at `/catalog`. In la-gram: the Metamodels menu reads it, bundled and published — *catalogue.test, core-metamodel.test, workbench.spec*

### Task 2: Palette (Req 2)
- [x] Dual classification (SKOS for grouping, OWL for instantiation); abstract classes excluded
- [x] An element type is an ontology class, listed itself or by a concept that stands for it; a concept with nothing under it and no class behind it is none, and leaves its parent an axis (Req 2.5) — *taxonomy.test, palette-generator.test*
- [x] A group under no axis (Junction) classifies its members on its own: a section of its name, no *Group by* choice (Req 2.23) — *taxonomy.test, palette-generator.test, notation-integration.test*
- [x] Relationship types grouped by category, in the taxonomy's category order, each strongest first; a kind after its superclass (Req 2.22) — *palette-generator.test, palette-panel.test, taxonomy.test*
- [x] Proposals strongest first: the general proposal order meta publishes (Req 4.2) — *relationship-ranking.test*
- [x] Labels and definitions with fallbacks; several axes with a "Group by" selector
- [x] Relationship types in the palette; picking one arms connect with that type
- [x] Visual notation from `arch-vis:NotationSet`; three rendering modes; icons in the palette
- [x] An element type with no icon, or one that does not load, shown with its figure drawn from its notation, in the palette and the menus (Req 2.26) — *notation-shapes.test, palette-panel.test, mount-ui.test*
- [x] Filter by the open view's viewpoint — *workbench.test*
- [x] A viewpoint naming element types only (every ArchiMate 4.0 viewpoint) keeps every relationship type; a relationship class it names is a relationship type (Req 2.8) — *viewpoint-manager.test, palette-panel.test*
- [x] Outside-viewpoint shapes greyed, not hidden — *view-canvas.test*
- [x] Presentation-context selector; palette and canvas follow the context's notation set
- [x] Notation fallback: superclass walk and other metamodels' default sets, one five-step lookup (the class's own descriptors and image before inherited ones; the nearest ancestor among inherited ones) for palette, canvas, Graph tab and new-view sizes; `arch:usesNotationSet` targets loaded; Basic in the catalogue — *class-hierarchy.test, notation-resolver.test, palette-generator.test, notation-styles.test, notation-fallback-integration.test, mount-ui.test, metamodel-loader.test, catalogue.test*
- [x] OWL-only fallback when there is no taxonomy
- [x] Show a notice when the OWL-only fallback is in use — *palette-generator.test, palette-panel.test*
- [x] Relationship types first, above the element groups, in a section that folds like a group; a search opens it (Req 2.22) — *palette-panel.test*
- [x] An axis's groups in the order of its thesaurus array (`iso-thes:superOrdinate`); an axis the palette grouping names taken as one whatever its shape; the default axis from the manifest's palette grouping, none from a label (Req 2.5, 2.6, 2.23) — *taxonomy.test*
- [x] Sections in the axis's order, a type of no group there under the next axis named, types within a section in the other axes' order (Req 2.23) — *palette-generator.test*

### Task 3: Elements (Req 3)
- [x] Drag or click-to-place from the palette; element minted inside the create command
- [x] UUID IRIs; `rdf:type`, `skos:prefLabel`@en, `arch:inModel`; node in the open view — *element-manager.test*
- [x] Undo/redo restores the same IRI — *view-canvas.test*
- [x] Property panel: kind, type, IRI, SHACL-derived fields, add/remove values
- [x] IRI button beside the editable direct Type reveals its current IRI without opening the picker or retyping; mouse and keyboard, including after a type change (Req 3.11) — *workbench.spec*
- [x] Field order: ID, type, `inModel`, `prefLabel`, `definition` (name and definition always listed), then the rest (added properties); no `inView` rows
- [x] Vertical tabs: information, properties (+ add field), analysis, appears in views; counts; Up/Down; open tab remembered — *property-panel.test, workbench.test, workbench.spec*
- [x] Property picker: grouped by applicability (domain / shapes), used in model, documentation, More (folded); no geometry / styling / authoring terms; name first, CURIE second; custom names in the model namespace — *property-catalog.test, property-picker.test, workbench.test, workbench.spec*
- [x] Delete from view (default) vs. delete from model (confirmation lists views) — *view-canvas.test, workbench.spec*
- [x] Delete from model cascades to relationships and every view, undoable in one step — *view-canvas.test*
- [x] Inline label editing on the canvas (double-click, F2) — see Phase 5, Rename on the canvas
- [x] The property picker offers a type's links by domain, none a relationship class draws (Req 3.6) — *property-catalog.test*
- [x] A reference to another view (core-vis 0.9 `arch-vis:ViewReferenceNode`) is a figure: drawn with a small view, named *View reference* with the view it opens; its view's `arch:inView` follows its first and last reference; deleting the view deletes it; copied and pasted, a note where the target model lacks its view; imported from an Exchange `Label` with a `<viewRef>` (Req 3.23, 13.4) — *view-manager.test, archimate-importer.test, appearance-render.test*
- [x] A view reference made, nested, linked, opened and changed: a view's row dragged from the tree onto the diagram or into an element, a group or a shape, or *Reference in the open view*; the open view's own row refused, said why; its view's name drawn until it has text of its own (F2, the panel's *Text*), emptied back to it; double-click, pad and menu *Open view*, a missing view said; *Opens* with *Open* and *Change…*; lines from and to it; deleting a view counts the references going with it, undoably; a view's *Referenced from*; the canvas's right-click menu on figures (Req 3.23, 11.9, 10.5) — *view-manager.test, view-canvas.test, model-explorer.test, property-panel.test, rdf-label-editing.test, rdf-rule-provider.test, workbench.test, workbench.spec*
- [x] Suggested properties: the picker's entries say *required* and *on 3 of 4*; *Suggested for ‹type›*, folded between the list and *+ Add property*, rows ready for a value, focus on to the next (Req 3.24, DD-50; the kernel's KReq 4.8) — *property-panel.test, property-picker.test, named-picker.test, workbench.spec; the kernel's property-usage.test*
- [x] The picker's groups by namespace, then by name; a suggestion's count shown on hover, in use, or its name clicked, which shows its IRI (Req 3.24, DD-50; the kernel's KD-10) — *property-panel.test, workbench.spec; the kernel's property-usage.test*
- [x] Values proposed: what others of the type have, the most used first, with how many, for text in a picker of them and for a link first; added in their language or of their datatype (Req 3.25, DD-51; the kernel's KD-9) — *property-panel.test, workbench.spec; the kernel's property-usage.test*
- [x] A property's several values as a group: the name once with how many, a rule, *+ Add a value* unless `sh:maxCount` is reached (Req 3.26, DD-52) — *property-panel.test, workbench.spec*
- [x] A single value's +, before its bin: an empty value under the row, the property a group once added; none for `sh:maxCount` 1, a boolean, *Created* and *Modified* (Req 3.26, DD-52) — *property-panel.test, workbench.spec*
- [x] The row + and *+ Add a value* open is the add row for the property: its value, *Add* and ×; *Add* or Enter adds (Req 3.26, DD-52) — *property-panel.test, workbench.spec*
- [x] A property's datatype from its shape, else its range: *Is abstract* true or false, saved as a boolean, a checkbox once listed; a value's own datatype kept when edited (Req 3.27, DD-53; the kernel's KReq 4.9, KD-11) — *property-panel.test, workbench.spec; the kernel's property-usage.test*
- [x] The ArchiMate exchange import's properties as custom properties, the converter's pairs for the same file — an element's, a relationship's, a view's (Req 13.7, DD-55) — *archimate-importer.test*
- [x] An exchange file's folders, written as the converter writes them — the same IRIs, entries and positions — and shown in the tree as a converted model's (Req 13.10, key design decision 72; the kernel's KReq 4.15, KD-26; `.agents/tasks/archimate-exchange/`, part 2; 2026-12-01) — *archimate-importer.test, exchange-folders.test*
- [x] The ArchiMate exchange export: *File › Export ArchiMate exchange…*, greyed out with why for a model of another metamodel; everything the import reads, under the identifiers it keeps; read back as the same model, exported again as the same file; what the format cannot hold left out and counted (Req 13.12–13.17, key design decision 73; `.agents/tasks/archimate-exchange/`, part 3; 2026-12-01) — *archimate-exporter.test, archimate-exchange-roundtrip.test, workbench.test, workbench.spec*
- [x] The import reads what the export writes — names and definitions in each language, the model's documentation and properties, a view's documentation, a line's label, a type spelt `…Relationship` — and a view's viewpoint by the format's name (Req 13.11; 2026-12-01) — *archimate-importer.test, workbench.test*
- [x] An exchange file's line ends, placed where the file's author drew them and stored with the route, the converter's routes for the same file; an end on the bounding box drawn on the outline (Req 13.8–13.9, DD-63; `.agents/tasks/archimate-exchange/`, part 1) — *line-ends.test, archimate-importer.test, connection-docking.test, workbench.spec*
- [x] The draft ArchiMate 4 exchange format, a test feature: the module *ArchiMate 4 exchange (draft)*, off by default; a draft file imported as an ArchiMate 4 model and an ArchiMate 4 model exported in the draft format by the 3.x import and export, given a version (`exchange-versions.ts`); off, the import refused and the export greyed out, saying how to switch it on (Req 13.12, 13.19, key design decision 95; `.agents/tasks/archimate4-exchange/`) — *exchange-archimate4.test, archimate4-exchange.test, workbench.test, workbench.spec*
- [x] What the draft adds, read from a draft file only and written back: multiplicities, an influence's strength, box or icon, text alignment, where a relationship's name was moved to, a line's ends; ArchiMate 4's types and viewpoints; profiles counted, not imported; read back as the same triples and exported again as the same file (Req 13.20–13.21) — *archimate4-exchange.test*
- [x] *ArchiMate 4 exchange (draft)* made unavailable by the deployment: nothing of the draft shown — an ArchiMate 4 model's export greyed out as another metamodel's, a draft file *This version of the ArchiMate exchange format cannot be imported.* (Req 13.12, 13.19, key design decision 95) — *exchange-archimate4.test*
- [x] An influence's strength and a line's given ends from a 3.x file: `modifier` as `am:influenceStrength`, as the converter writes it; `sourceAttachment` and `targetAttachment` as the route's ends; written back, an end only where its bends do not give it, so an imported file exports as before (Req 13.22, key design decision 96; `.agents/tasks/archimate-exchange/`, AX-21, AX-22) — *archimate-exchange-roundtrip.test, archimate4-exchange.test*
- [x] A concept of a class under one of the format's types — a specialization, a custom metamodel's or the model's own — exported as the most specific of those types, with its relationships, placements and lines; its specialization left out and counted, in the draft too until profiles are written (Req 13.13, 13.16, 13.21, key design decision 97; `.agents/tasks/archimate4-exchange/profiles.md`, gap X1; 2026-12-09) — *archimate-exporter.test, archimate4-exchange.test*
- [x] Custom properties: a name typed is a `schema:PropertyValue` pair, as the converters write one; listed, edited, removed, grouped, suggested and proposed by name (Req 3.28, DD-55; the kernel's KReq 4.10, KD-12) — *property-panel.test, property-picker.test, property-catalog.test, workbench.spec; the kernel's custom-properties.test*
- [x] Renaming a custom property: its name, clicked, a field before its IRIs; every value of it on the concept, each pair keeping its IRI, one undoable step (Req 3.29, DD-55; the kernel's KReq 4.11) — *property-panel.test, workbench.spec; the kernel's custom-properties.test*
- [x] Renaming a custom property across the model, as a choice beside its name shown when others have it: *Only here* or *Across the model (n)* (Req 3.29, DD-55; the kernel's KReq 4.11) — *property-panel.test, workbench.spec; the kernel's custom-properties.test*
- [x] *Add* on each row of *Suggested for ‹type›*, shown as a bin is: adds what the value holds, a link's typed address too (Req 3.24, DD-50) — *property-panel.test, workbench.spec*
- [x] The add-property list and the Properties tab's list in one order: by the prefixed name shown, as text, an IRI no prefix covers after them, then by name (Req 3.6, 3.24; the kernel's KD-10) — *property-panel.test, workbench.spec; the kernel's property-usage.test*
- [x] A property from a vocabulary that is not loaded, linking by its value, offered again once used: under *Used in this model*, in *Suggested for ‹type›* when others of the type have it, its value a link with theirs proposed (Req 3.6, 3.24; the kernel's KD-13) — *workbench.spec; the kernel's property-usage.test, custom-properties.test*
- [x] A listed boolean's checkbox at the start of its value's cell (Req 3.27) — *workbench.spec*
- [x] *Suggested for ‹type›* lists what the model uses from vocabularies not loaded for every type, behind a switch, **on** and remembered per browser; provenance records' statements offered nowhere (Req 3.24; the kernel's KD-13) — *property-panel.test, workbench.spec; the kernel's property-usage.test, custom-properties.test; metamodel-studio's consumers.test (a form's field naming one, offered for its type)*
- [x] *Show IRIs* above the Properties tab's list: each prefixed name under its name, remembered per browser (Req 3.30) — *property-panel.test, workbench.spec*
- [x] *Filter properties*: by name, IRI, prefixed name or value, a property with all its values; Esc empties it (Req 3.31) — *property-panel.test, workbench.spec*
- [x] Values proposed for a property from outside none of the type has: the model's, under *Used in this model* (Req 3.25; the kernel's KD-13) — *property-panel.test, workbench.spec; the kernel's property-usage.test*
- [x] Validation findings under the rows they are about, the rest at the top of the Properties tab (Req 3.32) — *property-panel.test, workbench.spec*
- [x] A text value's language, chosen beside it in the add row and *+ Add a value*'s (Req 3.33) — *property-panel.test, workbench.spec*
- [x] *Suggested for ‹type›* counted over the concept's kind — subtypes, and a parent type a concept can be of — and current without selecting again (Req 3.24; the kernel's KD-14) — *property-panel.test, property-picker.test, workbench.spec; the kernel's property-usage.test*
- [x] Several selected: the Properties tab theirs — properties alike edited on each, differing ones made the same or removed from each, *+ Add property* to each, one undoable step (Req 3.34) — *property-panel.test, workbench.spec*
- [x] Converting a property: a custom property to one picked or typed — a new one in the model's namespace for a name — and a property's values to a custom property, here or across the model, one undoable step; a value not taken kept and said (Req 3.35, DD-57; the kernel's KReq 4.12, KD-15) — *property-panel.test, workbench.spec; the kernel's custom-properties.test*
- [x] The Suggested properties module defaults to off and can be enabled in *File › Settings… › Modules* (Req 3.36, DD-65) — *mount-ui.test, property-panel.test, workbench.spec*
- [x] A finding about a custom property's pair under its value (Req 3.32; the kernel's KD-17) — *property-panel.test, validation-engine.test; the kernel's shacl-validator.test*
- [x] A suggestion's text value in the language beside it (Req 3.33) — *property-panel.test, workbench.spec*
- [x] No values proposed for a property five or more concepts each have their own of (Req 3.25; the kernel's KD-16) — *the kernel's property-usage.test*
- [x] A colour by its code: after each swatch of the Appearance tab, its code to type or paste — hex with or without `#`, short or long, with its opacity or keeping it, `rgb()`, `rgba()` — a code that is no colour marked (Req 3.37; 2026-12-04) — *property-panel.test, workbench.test, workbench.spec*
- [x] Named styles: the Style row — a style of the model's style sets picked, the selected based on it and drawn with it, for a presentation its look there first; *Save as style…*, *Detach*, *Manage styles…*; the fields' defaults the style's (Req 3.38, 3.39; key design decision 83; core-vis 0.11) — *workbench.test, view-canvas.test, workbench.spec*
- [x] *File › Settings… › Styles*: the model's sets, a look a presentation for each style, opened with the Appearance tab's fields; styles and sets made, renamed and deleted; one undoable step (Req 3.39, 19.5; key design decision 86) — *style-sets-editor.test, dialogs.test, workbench.test, git-module.test, workbench.spec*
- [x] An element's own look: *Save as ‹name›’s look*, offered to its other placements as *‹name›’s look*; at the foot of the Appearance tab, for a tree pick too, a style of its own, a look for each presentation, drawn only on its placements given it; *Delete ‹name›’s look…*; the look listed as no property (Req 3.40; key design decision 84) — *workbench.test, property-panel.test, workbench.spec*
- [x] Looks kept by *Duplicate view*, paste and the format painter where they may be, detached otherwise in every presentation; the exchange file with the looks as drawn (Req 3.41; key design decision 85) — *archimate-exporter.test; the kernel's clipboard.test*

### Task 4: Relationships (Req 4)
- [x] Connect from the context pad or the toolbar; rules from domain/range (closure-aware)
- [x] Blue connect preview follows the pointer over empty canvas before and after hovering a target; completing or cancelling removes it (Req 4.1) — *connect-interaction.test, smoke.spec*
- [x] Permitted relationships from the metamodel's relationship shapes (the matrix), superclass shapes applied; hints only where no shape covers — also in the pad's and the append menu's prefilters — *relationship-table.test, relationship-resolution.test*
- [x] Append: element + relationship in one command
- [x] Append menu: type icons; asks which relationship when several specific ones are permitted (Association last), else creates it directly — *rdf-append-menu-provider.test, append-interaction.test, workbench.spec*
- [x] Append menu tabs: *New element* / *Existing relationships (n)* — brings a related element (and the relationship) into the view beside the source, or where dragged — *rdf-append-menu-provider.test, connect-integration.test, workbench.spec*
- [x] Qualified resource + unqualified triple + link in the view — *connect-integration.test*
- [x] Change type in place (same IRI, properties kept), undoable — *connect-integration.test*
- [x] Reattaching an end moves the relationship in the model and in other views, undoable — *view-canvas.test*
- [x] Relationship notation (line style, decorations) from the notation set
- [x] Relationships as first-class: selectable, properties, tree, analysis
- [x] Routes persisted as `arch-vis:points` (IRI-celled lists)
- [x] Moving, resizing or reattaching an element keeps the route's bends and re-docks only the ends (Req 4.6) — *connection-docking.test*
- [x] An end dropped beside its element, or in its box's empty corner, docks on the outline; one let go on empty canvas stays where it was (Req 4.6, 4.10) — *connection-docking.test*
- [x] A relationship ending on a relationship: drawn to its line and kept there through moves, bends and undo; stored as a link on a link (core-vis 0.6), drawn after it and removed with it; deleted from the model with it; drawn when placing, copying, importing (Req 4.16) — *connection-docking.test, view-manager.test, view-canvas.test, archimate-importer.test*
- [x] Suggestion popup when exactly two elements are selected: "Connect these two…" on the pad — *connect-integration.test, workbench.spec*
- [x] A connect with no type chosen opens the relationship-type menu on the new line when several specific types fit; the general order (strongest first) ranks every group (Req 4.2) — *connect-interaction.test, relationship-ranking.test, connect-integration.test, relationship-table.test*
- [x] A new line between two elements runs centre to centre, cropped at the outlines (Req 4.6) — *connection-docking.test*
- [x] A right-angled line keeps its right angles when an element moves or is resized; routed again at right angles where a bend would fall inside an element (Req 4.6) — *connection-docking.test*
- [x] A section's types in the order of the array under their group, where it has one (Req 2.23) — *palette-generator.test*
- [x] The order of proposal is the metamodel's: the orders its manifest names (`arch:relationshipProposalOrder`), by the kinds of the two elements, in three groups — direct, derived, fallback; the figures said, not ranked by (Req 4.2; key design decision 22) — *relationship-ranking.test, rdf-replace-menu.test, connect-interaction.test*
- [x] From internal active structure to a service Realization first, then Serving and Assignment; from an interface Assignment, which the tables permit directly (Req 4.2) — *relationship-ranking.test*
- [x] A link a file states only as a triple, either way round where the vocabulary declares the inverse, opens as a relationship resource named as meta's rules name it (Req 4.22) — *model-session.test, short-hash.test, drawn-extensions.test*
- [x] A language's relationship types between its own elements only, an abstract one never; between two languages the core's, in change type too (Req 4.2, 4.21; meta's DD-40) — *cross-language-relationships.test, relationship-manager.test, basic-metamodel.test*

### Task 5: RDF export (Req 5)
- [x] Six formats: Turtle, TriG, JSON-LD, N-Quads, N-Triples, RDF/XML — *model-io.test* (round-trip each)
- [x] Model only, never the metamodel; deterministic ordering
- [x] Prefixes from the vocabularies' `vann:` declarations and the model's own (`m:`); only used ones; `rdf:type` first under each subject
- [x] DD-15 partition (`graph/model`, `graph/semantic`, `graph/views`) for graph formats
- [x] "Without diagram geometry" profile
- [x] SVG / PNG of the open view (Req 14)
- [x] RDF panel (Req 5.7): hidden by default, toolbar toggle / `?rdf=1`, six formats, geometry toggle, counts, copy, download, highlighting, selection ⇄ statements, no work while hidden, resizable — *rdf-panel.test, workbench.test, workbench.spec*
- [x] HTTP URIs in a per-model namespace (Req 9.7a): `{base}{notation}/{uuid}/`, base `https://example.org/` or `?base=`; namespace + prefix stated with `vann:` on the model; DD-15 graphs under the namespace — *model-namespace.test, model-io.test*
- [x] Model settings (Req 9.7b): name, namespace, prefix; move existing IRIs (every local part kept) or only new ones; an `https:` or `http:` namespace with no `#` or `?` (DD-41); prefix clashes refused; one store change, collaborators follow; New model shows the namespace — *model-namespace.test, workbench.test, workbench.spec*
- [x] The Linked.Archi IRI layout minted (Req 9.7c; DD-41; design decision 33): `{ns}{kind}/{uuid}`, shapes in their view's IRI (`{view}#node-{uuid}`), parts joined with `-` after a `#` and with `/` elsewhere; names minted before and a converter's kept and edited in place — own styles, routes (only what differs written), moved names, label expressions, names and pictures for a presentation context; relationships in the model's namespace; the Exchange import named as the converter names it, a shape whose id would name another's part given a UUID — *iri-layout.test, model-namespace.test, archimate-importer.test, view-manager.test, element-manager.test, clipboard.test, workbench.spec*
- [x] IRIs of the Linked.Archi layout written short in Turtle and TriG (Req 5.13; DD-41): a prefix per kind, a prefix per view (escaping what a local name cannot hold, which a shape and its parts never need), then relative to `@base`; prefix clashes left to the vocabularies and to the first view; the copy as Turtle too; n3 pinned for the override (design decision 32) — *turtle-writer.test, model-io.test, short-hash.test*
- [x] The IRI layout checked by `la-gram-git check` (Req 20.2; DD-41; design decision 35): the namespace, then characters, `#`s, shapes, parts and other names outside the layout, and legacy names, counted and named, never failed; from the file's own triples — *iri-conformance.test, cli.test*
- [x] A move made on the other side of a merge followed (Req 18.27–18.28; DD-41; design decision 34): *Pull from Git*, *Merge with the newer version* and *Update from main…* move the open model to the IRI the other version has it under, its binding with it (`movedFrom` until committed), the canvas on the same view; *Open this version* after *Open and move*; automatic checks and auto-commit stop; another model in the file is not merged — *git-pull.test, git-merge.test, git-history.test, model-namespace.test, git-merge.spec*
- [x] A stakeholder is a kind of its own, `{ns}stakeholder/{id}`, as DD-41's kinds table now has it: in the layout for `la-gram-git check` (Req 20.2), and written with the prefix `{p}s:` (Req 5.13) — *iri-conformance.test, turtle-writer.test*
- [x] A model moved to another namespace, in Git and in a merge (Req 18.27–18.28, 20.5; design decision 34): see Task 19 — *model-merge.test, git-merge.test, git-module.test*

### Task 6: Validation (Req 6)
- [x] Shapes: every loaded metamodel's `shapes` graphs + core + core-vis shapes (previously the app validated against an empty graph)
- [x] Data: model + `rdfs:subClassOf` + types of referenced resources
- [x] Compiled engine cached until the metamodels change; debounced 300 ms
- [x] `sh:sparql` stripped client-side
- [x] Results named by label; click reveals the concept (opening a view that has it)
- [x] Violations marked on the canvas — *workbench.test*
- [x] Validation tab under the canvas; Violations counted on the tab, Warnings/Infos listed only — *workbench.test, workbench.spec*
- [x] Advice switched off in this browser — *File › Settings… › Validation*: a shape, or a document whole and what it gains later; rules always run; a list — each shape's definition, its findings' messages and its IRI as a link — with a filter by name, message or IRI; a finding's *Switch off…* opening it at its shape, marked; *Advice…* in the Validation tab's header, and *N shapes switched off* after its summary, opening the tab (Req 6.13; key design decision 59; 2026-11-29) — *shape-switches.test, validation-panel.test, dialogs.test, workbench.test, git-module.test, workbench.spec; the kernel's shape-switches.test*

### Task 7: Collaboration (Req 7)
- [x] Store ⇄ Y.Doc binding: triple set keyed by canonical N-Triples; echo prevention — *rdf-yjs-binding.test*
- [x] Deterministic convergence of single-valued properties — *rdf-yjs-binding.test* (concurrent offline moves)
- [x] Room/server/user from the URL; "Share" picks a room — *workbench.spec*
- [x] Join adopts the room's model; an empty room receives the local one
- [x] Presence: avatars and status in the toolbar; remote selections highlighted
- [x] Soft locks: others' selections cannot be moved/resized/deleted/re-routed — *workbench.spec*
- [x] Replacing a shared model asks first
- [x] Hocuspocus server: rooms persisted as `.nt` + `.ttl`; `GET /rooms`, `/rooms/<room>.ttl|.nt` — *workbench.spec*
- [ ] Remote cursor positions
- [ ] Offline persistence across reloads (y-indexeddb)
- [ ] Authentication / room access control on the server

### Task 8: UI layout (Req 11)
- [x] Toolbar, palette, model tree, canvas with tool strip, property panel, validation + SPARQL
- [x] Dialogs (prompt / confirm / choose / info) and toasts
- [x] RDF panel hideable (hidden by default) and resizable, width remembered
- [x] The RDF panel's header within the panel at any width: *RDF*, ⤢ and × on the first row, the controls between them wrapping onto more rows (Req 5.7; 2026-11-29) — *workbench.spec*
- [x] Narrow windows cut nothing off (Req 15.7, 15.13–15.15; key design decision 61; 2026-11-29; `.agents/tasks/narrow-windows/`): the toolbar's measured steps into *More* (⋯), its sections opening in place, la-gram's menu and *Share* (a button) compact, menus inside the window, Esc closing them; the canvas toolbar folding into the ▾ beside *Arrange view…*; below 1100 px the side panels over the canvas, closed on narrowing and shown again on widening; the bottom tabs on one line, scrolling — *app-toolbar.test, canvas-toolbar.test, app-shell.test, workbench.test, workbench.spec*
- [x] Linked.Archi's mark at the bottom right of each diagram, a link to linked.archi, in no export; la-gram stays Apache-2.0 with a `NOTICE` the packages ship and *About la-gram* shows; the README and the docs ask to keep the mark and keep the name and mark out of the licence (Req 15.16–15.17; key design decision 62; 2026-11-29) — *linked-archi-mark.test, help.test, package.test, cli-build-assets.test, workbench.test, workbench.spec*
- [x] Layout: model tree left (full height), hideable ("☰ Model") and resizable by its right edge; palette right, hideable ("▦ Palette") and resizable; bottom tabs Properties / Validation (violation count) / SPARQL Query / Graph, resizable by the top edge, folding to the tabs, maximizing over the workspace (⤢; Esc restores); sizes, tab and folding remembered — *app-shell.test, mount-ui.test, workbench.test, workbench.spec, smoke.spec*
- [x] Hideable / resizable model tree
- [x] Right-click canvas menu — see Phase 5 (Req 11.9)
- [x] The File menu in sections with icons; *Save as ▸*, a module's submenu (*Git ▸*), *Export view ▸*; a submenu by pointer, click or keyboard (Req 11.12; 2026-11-20) — *workbench.test, git-merge.spec*
- [x] The canvas toolbar's switches as pictures, taking little room: *Relationship names* ("Tx" over a line between two ends), *Notation only* (a box and a paint drop, struck through while on), *Shapes* (a square, a circle and a triangle, ▸/▾), each named in its tooltip and `aria-label`, pressed while on or open (Req 11.2; 2026-11-27) — *canvas-toolbar.test, workbench.spec*
- [x] *Names by presentation* and *Pictures by presentation* folded, closed at first, counting what is set; *Pictures by presentation* at the foot of the Image tab, which an element picked in the tree has for it (Req 3.19, 3.20; 2026-11-27) — *property-panel.test, workbench.test, workbench.spec*
- [x] The Properties tab as a list, a row a value — the name once, the value, a bin on hover — and *+ Add property* opening a row on the same columns, Enter adding and closing it, Esc leaving it (Req 3.6; 2026-11-27) — *property-panel.test, workbench.spec*

---

## Phase 1: Visual notation & metamodel selection — done
Rendering modes, notation-driven shapes and relationship decorations, presentation
contexts, metamodel selection/switching/upload, several metamodels at once (Tasks 1, 2).

## Phase 2: Model persistence & navigation

### Task 13: Model/view RDF structure
- [x] Patterns: `arch:Model`, `arch:inModel`, `arch:inView`, `arch:viewConformsToViewpoint`, `arch-vis:ArchNode`/`Link` — `design.md`
- [x] Legacy migration on open (retired `arch:` terms, element-level bounds) — *model-session.test*
- [x] Adopt foreign RDF: model resource, membership, a view, grid layout when there is no geometry — *model-session.test*

### Task 14: Working-state persistence
- [x] Collaboration server persists rooms continuously (debounced, atomic writes)
- [x] Files: open/save in six formats; unsaved-changes indicator and guard
- [x] Save writes TriG; Ctrl/⌘+O and Ctrl/⌘+S (Req 9.8, 11.10; 2026-11-20) — *workbench.test, help.test, workbench.spec*
- [x] The provenance of edits (Req 9.16; key design decision 39; 2026-11-20): stamped inside each edit, one activity a session, la-gram at its version and the person (*File › Settings… › You*); `{ns}graph/provenance`; *Last changed* read-only; the RDF panel's *provenance*; left out of the diff by element, the later kept in a merge; each version's page built and kept — *provenance.test, model-diff.test, property-panel.test, rdf-panel.test, workbench.test, git-module.test, release-pipeline.test, workbench.spec*
- [x] The user and their Git account in the provenance, `{ns}provenance/edit-…` and `{ns}provenance/user-…`; who made each change and when in the diff by element and a merge request's description; a checkpoint by *You*'s name (Req 9.10, 9.14, 9.16, 18.29; key design decisions 39, 41; 2026-11-20) — *provenance.test, model-diff.test, workbench.test, git-module.test*

### Task 15: Checkpoints & version history — done
- [x] An explicit checkpoint of the working state (called a commit until 2026-10-23); history list; diff (added/removed triples); restore — *version-history.test, workbench.test, workbench.spec*
- [ ] Checkpoints shared through the collaboration server (today they stay on the machine that made them)

### Task 16: Model tree — done
- [x] Model → Views / Elements by type / Relationships by type / Unclassified; placed markers — *model-explorer.test*
- [x] Context menus per kind; filter; reveal on canvas selection; drag to place — *workbench.spec*
- [x] The filter by every word, in a row's name, the type or folder it is in, or its IRI — the IRI's last part, the whole IRI pasted (Req 10.9; 2026-11-29) — *model-explorer.test*
- [x] *Filter options* beside the tree: where the words are looked for (definitions and property values too), remembered per browser; *Show only* — *In no view*, *With findings*, the model's types with their counts under the palette's groups, a type keeping its kinds; property conditions (*has a value*, *is*, *contains*, *has no value*); chips with × and *Clear*, the funnel's count; cleared for another model and by the search's hand-off; *Relationships* unfolded while the filter keeps any (Req 10.18–10.21, 10.12; key design decision 60; 2026-11-29) — *tree-filter.test, model-explorer.test, model-tree-facts.test, workbench.spec*
- [x] A view deleted with everything it drew, its placements' and lines' own styles and label expressions included; its concepts stay (Req 10.8) — *view-manager.test, iri-layout.test*
- [x] A model's own folders (`arch:Folder`, made here or brought over by the converters) in the three groups, each kind its own: a group's folders first — nested, folded, by name, with their counts — then what none holds, by type; a top *Elements*/*Relationships*/*Views* folder is its group, any other folder under the groups of what it holds (no tool's folder names known); a converter's folder for the model itself left out; filter and reveal reach into folded folders (Req 10.10, 10.12) — *model-explorer.test, converter-models.test*
- [x] Folders kept in step by `ModelContentsIndex`, read again only after a change that touches one (Req 10.10) — *model-contents-index.test*
- [x] Folders | Types switch in the tree's header, remembered per browser; on a model without folders, *Folders* greyed out and the tree by type (Req 10.11) — *model-explorer.test*
- [x] Folders from ArchiMate Exchange import (`<organizations>`) are shown in the tree (Req 10.10, 13.10) — *archimate-importer.test*. See Known limitations for folder names and file order.
- [x] Folders made from the right-click menu, on a model without any too: *New folder…* on a group (in the folder standing for it, made with it) and in a folder, *Rename…*, *Delete folder (keeps its contents)*; a concept, a view or a folder filed with *Move to folder…* (a filterable list); each one undoable step, saved with the model (Req 10.13–10.15) — *folders.test, model-explorer.test, workbench.test, dialogs.test*
- [x] Filing made easier (Req 10.14): only the group's folders offered, each with its path, filtered by every word typed, the last moved into first; dragging rows onto a folder in the tree (onto the group: out of their folders), a folded folder rested on unfolding; several at once — Ctrl/Cmd- and Shift-click in the tree, a selection on the canvas — from the menu or by a drop — *model-explorer.test, workbench.test, dialogs.test*
- [x] Views and elements made in the tree, where they are filed: *New diagram view*, *New catalog view*, *New matrix view* on the Views group and a folder of views (named, a viewpoint chosen, filed, opened); *New element…* on the Elements group and a folder of elements (a type from the palette's, a name — the type's offered — filed, in no view, selected; one undoable step); *New ‹type›…* on an element type's row (Req 10.16) — *model-explorer.test, workbench.test, workbench.spec*
- [x] *Follow the selection* in the tree's header, on by default, remembered per browser; off, a selection elsewhere leaves the folds and the scroll as they are (Req 10.6, 10.22; 2026-11-30) — *model-explorer.test, workbench.test*
- [x] Several selected on the canvas, each marked in the tree — the right-click menu and Ctrl/⌘+C for them too — and, while it follows the selection, the folders around each unfolded (Req 10.6; 2026-12-01) — *model-explorer.test, workbench.test*
- [x] Drags shown: the grab cursor on a row something takes; a ghost saying where letting go puts it; the rows that take it outlined; the tree scrolling at its edges; the folds put back after the drag, the folder dropped on flashing, nothing unfolded — nor by *Move to folder…*, which flashes the folder too; a drop taken while the canvas's drag of the element goes on, that drag keeping the canvas's selection so the tree does not go to it after the drop (Req 10.23; 2026-11-30) — *model-explorer.test, view-canvas.test, workbench.test, workbench.spec*
- [x] The header and the filter at the top of the tree while its rows scroll (Req 10.25; 2026-11-30) — *workbench.spec*
- [x] Rows by their type, from the notation for the presentation chosen: an element type's colour and glyph, a relationship type's line and ends; the model's folders and the views by marks of their own (Req 10.24; 2026-11-30) — *model-explorer.test, workbench.test*
- [x] The filter waits 0.3 s for typing to pause; Enter, an emptied box and the words set from outside at once (Req 10.26; key design decision 82; 2026-12-04) — *model-explorer.test, workbench.spec*
- [x] *Duplicate* on a view files the copy in the view's folder, revealed; a view made in a folder revealed there too; *Duplicate* on an element: another like it, with what it says of itself, in its folder, in no view, one undoable step (Req 10.27; key design decision 79; 2026-12-04) — *element-duplicate.test, model-explorer.test, workbench.test, workbench.spec*
- [x] Placed from the tree — dragged, *Add to current view*, a view's reference — its relationships to what the view shows drawn once asked, *Draw all N* or *Draw none*, in the placement's undo step (Req 10.28; key design decision 80; 2026-12-04) — *view-canvas.test, workbench.spec*
- [x] Dragged from the tree again, an element the view shows asks of its relationships with what the view shows, whether its other placements draw them or not, and draws them to the placement just made; only one with the element it is dropped inside is left to the nesting (Req 10.28, 3.14; key design decision 87; 2026-12-04) — *view-canvas.test, workbench.spec*
- [x] Drawn later, those chosen: *Draw relationships…* in the right-click menu of an element, a view reference, several selected or the empty canvas lists what the view does not draw — what placing would ask, as the view is now — under their types, ticked at first; *Draw* draws those ticked as one step and says how many; the drop question's hint names it (Req 10.29, 10.28, 11.9; key design decision 91; 2026-12-07) — *view-canvas.test, workbench.test, workbench.spec*

### Task 17: View switching — done
- [x] Toolbar selector and tree; canvas rebuilt from the store; undo history reset per view

### Task 18: Element reuse across views — done
- [x] One resource, many placements; drop from the tree; draws relationships to placed elements — *view-canvas.test*
- [x] What is selected, drawn more than once, outlined where else the view draws it: an element's other placements, a view's other references, a relationship's other lines in blue — marked, not selected; following the selection and a placement made or gone (Req 3.14; key design decision 93; 2026-12-07) — *view-canvas.test, workbench.spec*
- [x] A line highlighted along itself: its outline a path through its waypoints, a band — light hovered, blue selected under its handles, each marker's colour — never a box (Req 11.14; key design decision 94; 2026-12-07) — *view-canvas.test, workbench.spec*
- [x] A type picked in the menu a connect's drawing opens, which the model already relates the two by, asks to reuse it: the existing one in the new line's place, or the line retyped (Req 4.20, 4.2; key design decision 81; 2026-12-04) — *view-canvas.test, workbench.spec*
- [x] A connect with no type chosen between two the model relates — any type, either way — draws nothing yet and asks in one menu: *In the model*, each to draw in its own direction, then *New: ‹source› → ‹target›*, every type the pair permits, one the model has asking again (Req 4.20, 4.2; key design decision 88; 2026-12-04) — *view-canvas.test, workbench.spec*
- [x] No relationship from a concept to itself: refused by the rules, `connect` and the reconnect; said when let go on another placement; no *Connect these two…* for two placements of one element, nothing offered for a placement nested in another of it (Req 4.25; key design decision 89; 2026-12-04) — *rdf-rule-provider.test, view-canvas.test, workbench.spec*

### Task 19: Git storage (Req 18) — an optional module
- [x] **A model moved to another namespace, in Git** (2026-11-18; DD-41): Model settings asks first for a model saved to Git, naming its file, and the binding follows the model (`movedFrom` until the move is committed) (Req 18.27) — *git-module.test, git-merge.test, git-pull.test, model-namespace.test, git-merge.spec*; a merge moves the other versions after the side that moved it, and la-gram refuses a merge or *Open this version* that would move the open model (Req 18.28, 20.5) — *model-merge.test, git-merge.test, git-pull.test, git-history.test, cli.test*.
- [x] **Optional automatic commits** (2026-11-18): destination settings, idle/interval scheduler, pause/resume, remote reconciliation, immutable snapshots and durable uncertain-response recovery (Req 18.26) — *git-auto-commit.test, settings-section.test, git-merge.spec*.
- [x] **Regular remote checks and optional clean-only automatic pull** (2026-11-18): manual Check and the Git status tab, personal settings, one active owner per destination, separate operation locks, pause/backoff and obsolete-result guards (Req 18.25) — *git-sync.test, git-module.test, settings-section.test, providers.test, git-merge.spec*.
In three parts, each reviewed before the next.
- [x] **Where the model is kept, in Model settings** (2026-11-21; Req 18.30): the *Git* part — the bound file's address, to copy, and the Git account; a module's read-only fields (`MountedUi.addModelSettingsInfo`, `FormField.readOnly`) — *git-model-settings.test, link.test, git-module.test, dialogs.test, git-merge.spec*.
- [x] **Who commits, and whose account** (2026-11-20; Req 18.29; key design decision 41): commits written by the user from *Settings › You*, the token's owner the committer; the account the token acts for read once a session per host, kept with the personal settings, shown in *You* — *providers.test, git-accounts.test, git-module.test, workbench.test*
- [x] **Manual Pull from Git** (2026-11-17): incorporate the bound branch without committing, preserve local edits and expose conflicts; undo/no-op, in-flight edits, binding/lifecycle checks and manual-operation coordination (Req 18.24) — *git-pull.test, git-module.test, git-merge.test, git-merge.spec*. Automatic commits are specified in Req 18.26.
- [x] **1. Document** (2026-10-19): Req 18; design — *Git storage (optional module)*
- [x] **2. Save to Git** (2026-10-19)
  - [x] The switch: `LA_GRAM_GIT` in the build (the module's own chunk, not emitted when off); a setting on this machine, on by default (*File › Modules…*); `?git=off` — `src/modules.ts` — *modules.test, module-boundary.test, workbench.spec*
  - [x] Link parsing: github.com and GitHub Enterprise, gitlab.com and self-managed GitLab (subgroups), with a branch and a file or without, SSH addresses; a token in the address refused — *link.test*
  - [x] Tokens: the bridge's `secretsAvailable` / `secretGet` / `secretSet` / `secretDelete` / `secretKeys` and `safeStorage` in the main process (`userData/secrets.json`; none kept on Linux's plain-text fallback); the web build's session store and *Remember on this browser*; *Forget a Git token…*; a refused token forgotten — *credentials.test, secret-file.test*
  - [x] `commitFile` for GitHub (Contents API) and GitLab (Commits API): create or update, a new branch from a commit or the base branch, the expected version (a moved-on file refused) — *providers.test*
  - [x] Bindings per model IRI (`localStorage`); a bound save asks only the message; the model clean after — *git-save.test, git-module.test*
  - [x] *Save to Git…* / *Save to Git as…*: address, host kind, branch, new branch, path (its extension picks the format), message; a file already there replaced only on confirmation; the conflict choice — a new branch from where the model was, or overwrite; failures in words; the commit reported with its URL — *git-save.test, workbench.spec*
  - [x] Docs: README, design, tool spec §5.11
- [x] **3. Open from Git** (2026-10-19)
  - [x] `listFiles`, `listBranches` for GitHub (the tree at a commit, in one answer) and GitLab (paged); a public repository read without a token, the token asked for when the host refuses — *providers.test, git-open.test*
  - [x] *Open from Git…*: a file link opens it; a repository, branch or folder link lists its model files by folder, with *Another branch…*; a link to a file that is not a model refused; read first, then asked before the model is replaced; opened as Open does, and bound at the file's version and the head commit — *git-open.test, git-module.test, workbench.spec*
  - [x] `?git=<link>` at startup, once; in a room, asking before the room's model is replaced (`MountedUi.confirmReplace`)
  - [x] The conflict choice gains *Open the newer version* — *git-open.test*
  - [x] Docs: README, design, tool spec §5.11

### Task 21: The History tab shows the Git history too — recorded (2026-10-23), done (2026-11-05)
Part of Phase 2 of the Git collaboration plan (2026-11-05), `.agents/tasks/git-collaboration/tasks.md`: a commit's changes are shown by element there, with the same diff as a branch compared with main.
When the model is bound to a file in Git (Req 18.8), the History tab lists that file's commits from the repository beside the local checkpoints, so History is the one place for a model's versions: Git commits for what is shared and reviewed, checkpoints for quick points between Git saves.
- [x] Providers: a file's commits — GitHub `GET /repos/{o}/{r}/commits?path=&sha={branch}`, GitLab `GET /projects/{id}/repository/commits?path=&ref_name={branch}` (100 a page; author, date, message, parents, web link) — and the file at a commit (`readFile(commit, path)`, there) — *providers.test*
- [x] The tab: two kinds of entry, told apart (a Git commit badged, with its author, short id and a link to it on the host; a checkpoint as now), newest first; *Older commits…*; Git's read when the tab opens, after a save or a merge rebinds the model, and on *Read again* — not polled; the token as Save and Open use it (a public repository without one), asked for only on *Read again* — *history-panel.test, git-history.test, git-module.test*
- [x] A Git commit's changes — against the commit before it, or against the model now — by element (the Phase 2 diff) or as triples added and removed, as for checkpoints now too; files read are kept, the last 8 — *history-panel.test*
- [x] *Open this version*: the model becomes the file at that commit — asking first, undoable — and stays bound to the branch, so the next Save to Git names the version it replaces and the conflict choice applies — *git-history.test*
- [x] Not bound, Git storage off or unavailable: the tab is as now; a failure to read the Git history is said in the tab, the checkpoints still shown — *history-panel.test*
- [x] Bound to a branch other than the default: the branch against it, first — *history-panel.test, git-merge.spec*
- [x] Docs (Req 9.14, Req 18.23; design *Version history*), tests (providers against recorded exchanges, the tab with a fake source, Chrome)

### Task 22: Large models — performance (recorded 2026-10-24) — done (2026-10-25)
Measured in Chrome on the built app with three models — 34 000 triples (Archisurance: 360 elements, 600 relationships, 138 views), 65 000 (3 300 elements, one view of 9 277 shapes laid out on open) and 347 000 (3 600 elements, 6 700 relationships, 1 126 views): opening took 18 s, 23 s and 106 s, the UI frozen for up to 11 s, 18 s and 66 s at a time; one rename froze it for 9.8 s, 3.9 s and 61 s; the heap reached 1.2 GB. Parsing is not the cost (0.3 s for 27 MB). The causes, measured:
1. *Validation after every change*, of the whole model, on the main thread — 9 of the 9.8 s and 54 of the 61 s; of it, 86 % the generated relationship shapes, whose `sh:or` of permitted pairs makes rdf-validate-shacl build and discard a result per failing pair (14.1 s with them, 1.9 s without; 0.6.5 no faster)
2. *The store read whole and often*: each query crosses into Oxigraph's WebAssembly and converts every result; `modelQuads()` copies the model for validation, the tree, opening and the checkpoint comparison; a view's nodes are read with ~8 queries each — in Node, opening the largest model spent 378 of 420 s collecting garbage
3. *Whole panels rebuilt on every change*, synchronously: the model tree from a full copy of the model (5.4 s on opening the 65 000-triple model), the diagram re-synced, the property panel reloaded
4. *A bug*: a route whose `rdf:List` cells are blank nodes (the converters write them) failed to read — the cell was re-made as a named node, which Oxigraph refuses — so such a model stopped opening half-way in the browser

- [x] **1. The blank-node route** (2026-10-24): the view manager reads routes and link ends as terms; a route another tool wrote is read, and replaced by an IRI-named one when edited — *view-manager.test*
- [x] **2. Relationships checked against the relationship tables** (2026-10-24): validation takes the generated relationship shapes out of SHACL — recognised by form, for any language whose tables follow the pattern — and checks relationships by lookup in the tables, reporting under the replaced shape's IRI and message; junctions read from the replaced shapes. The same findings, validation 14.9 s → 1.25 s on the 34 000-triple model — `model-manager/relationship-validity.ts` — *relationship-validity.test*
- [x] **3. Validation incremental and off the main thread** (2026-10-25): after an edit, only what changed (its focus nodes and those whose shapes reach it); the full check on open in a worker; the UI never waits for it
  - [x] **3a. Off the main thread** (2026-10-24): validation runs in a Web Worker (the browser, the desktop app) on its own copy of the model, given whole once and then the store's changes; the metamodels' part posted again when they change; a request made while one runs runs once more when it ends, and only the last is published. The engine keeps the model, the class hierarchy and the referenced outside types in one store that SHACL and the tables read as it is — nothing copied per validation — and the SHACL library's per-run state (a counter per node and shape, the report's graph, the data graph: 250 MB on the 347 000-triple model) is dropped after each run. The change feed now reports a typed literal as the store holds it (Oxigraph keeps `"010"^^xsd:int` as `"10"^^xsd:integer`) — fed the form as added, the copy found 1 324 violations the store does not have. Measured in Chrome, the same findings as before (220; 3 283): a rename blocks the UI 1 069 → 131 ms (34 000 triples) and 12.5 → 1.4 s (347 000 — what is left is the model tree's refresh, part 4), the findings following 1.0 s and 8.6 s later; the heap after collection 46 MB + 52 MB in the worker, and 92 MB + 216 MB. Opening is unchanged (47 s on the 347 000: part 4) — `rdf-engine/validation-{engine,service}.ts`, `validation.worker.ts`, `term-codec.ts`, `RdfStore.canonical` — *validation-engine.test, rdf-store.test, electron.spec (the worker under the desktop Content-Security-Policy)*
  - [x] **3b. Incremental** (2026-10-25): the engine keeps the findings by focus node and validates again, after an edit, only the nodes whose findings it can change — the changed subjects, the nodes up to the shapes' reach before them (`shapesReach`: 1 hop for ArchiMate and the core shapes; at least 1 for the tables), and the changed objects — each against the shapes that target it, chosen as a whole validation chooses them (`RdfShaclValidator.validateNodes`); the whole model on loading, when the metamodels or the class hierarchy change, when the shapes reach without bound, when an edit reaches more than one node in 20 of the model's quads, and after 100 edits. rdf-validate-shacl's recursion guard (50 checks of a node against a shape per run) is off when no shape is nested in itself. The same findings as validating the whole model after 1 000 random edits on the 34 000-triple model (7 ms an edit against 700 ms) and after 30 on the 347 000-triple model (1 ms against 9.3 s). In Chrome, the findings follow a rename after 0.45 s (34 000 triples, was 1.0 s) and 1.8 s (347 000, was 8.6 s — what is left is the model tree's refresh on the UI thread, part 4) — `rdf-engine/shape-reach.ts`, `validation-engine.ts` — *shape-reach.test, validation-engine.test*
- [x] **4. The store not copied whole** (2026-10-25): measured first — opening the 347 000-triple model spent 49 s on the UI thread, most of it reading the model out of Oxigraph's WebAssembly: `modelQuads()` 8 times, the model tree rebuilt 3 times, the palette made twice (once by the App, and dropped), a `has()` into WebAssembly for every quad added, 8 s collecting the garbage and running Oxigraph's finalizers. `ObservableRdfStore` keeps a copy of the model graph in an n3 store, in Oxigraph's canonical form (language tags too: Oxigraph lower-cases them, which the change feed did not say), and answers default-graph reads, and reads of everything (with the named graphs one by one), from it; the view manager, names and types read model resources from the default graph; the model tree reads the model once after the events of one task, in one pass, and only re-marks itself for another view; the App no longer makes a palette of its own. In Chrome — 34 000 / 65 000 (a view of 9 277 shapes) / 347 000 triples: opening 6.2 → 3.2 s / 6.4 s / 47 → 11.2 s (the longest freeze 3.3 → 1.3 s / 5.0 s / 28 → 6.1 s); the largest view opened 0.37 → 0.11 s / 0.96 s / 3.5 → 0.3 s; a rename blocks the UI 138 → 2 ms / 0.40 s / 1.48 → 0.13 s; the heap 54 → 64 / 112 / 91 → 193 MB (the copy). Left: adding the opened model to Oxigraph (4 s of the 11 on the 347 000 — Oxigraph renames blank nodes on a bulk load, so it cannot take N-Quads text instead), which only giving the model to Oxigraph when SPARQL needs it would avoid; the palette (1.2 s), read from every metamodel graph — *rdf-store.test, model-explorer.test, app.test*
- [x] **5. A repeatable benchmark** (2026-10-25): `npm run bench` (`scripts/bench.mjs`) opens models in the built web app in Chrome — generated ones of 10 000 to 500 000 triples (`scripts/bench-model.mjs`: ArchiMate 4.0, 30 element types, two permitted relationships an element, views of 40 laid out; the same model for the same options; an unnamed element in 997 and an impermissible relationship in 503 planted, so validation finds the same each time), or files named — and measures opening (until the UI settles), the findings, opening the largest view, a rename, and the heap after collection; `test-results/bench/`. The generated model is checked to open, and to give exactly the planted findings — *bench-model.test*. `App.validationPending()` says when the findings are in. Run by hand on 2026-10-25 (Apple M4 Pro, Chrome; the production build):

  | Model | Triples | Open (s) | Longest freeze (s) | Findings (after opening, s) | Largest view: nodes, open (s) | Rename: UI blocked (ms) | Findings after rename (s) | Heap: UI + worker (MB) |
  |---|--:|--:|--:|--:|--:|--:|--:|--:|
  | generated | 10 568 | 1.06 | 0.43 | 10 (1.59) | 44, 0.07 | 0 | 0.31 | 38 + 37 |
  | generated | 52 967 | 1.93 | 1.06 | 48 (3.35) | 44, 0.09 | 0 | 0.31 | 51 + 57 |
  | generated | 105 817 | 2.90 | 1.94 | 98 (5.28) | 44, 0.11 | 0 | 0.31 | 73 + 87 |
  | generated | 264 524 | 6.05 | 4.91 | 249 (12.0) | 44, 0.21 | 118 | 0.31 | 144 + 177 |
  | generated | 528 980 | 12.7 | 11.1 | 498 (24.2) | 44, 0.41 | 255 | 0.31 | 269 + 332 |
  | generated, one view of all (`--view-size 5000`) | 103 921 | 10.4 | 8.92 | 25 (12.6) | 2 941, 4.20 | 305 | 0.41 | 88 + 95 |
  | Archisurance | 34 095 | 3.25 | 1.30 | 220 (4.20) | 46, 0.13 | 0 | 0.32 | 64 + 52 |

  Opening grows with the model, about 2.4 s for 100 000 triples (the model added to Oxigraph, part 4); the findings follow by as long again (the whole model validated in the worker); an edit's findings take 0.3 s whatever the size (the validation delay, and only what it changed). What a large diagram costs is the canvas: a view of 2 941 nodes and 5 900 links takes 4.2 s to draw, and drawn on opening makes the model take 10 s where 40-node views take 3 s.
- [x] **6. Large diagrams** (2026-10-25): a view of thousands of shapes was slow to draw, and every edit in it re-read it. Drawing looked a link's connection up by scanning the canvas — quadratic — and a model's view was drawn twice on opening (`model-loaded`, then `view-opened`); a link was docked against its shapes' outlines by diagram-js's general path intersection (Bézier curves, 17 µs an end). Now: the connections drawn are indexed once a sync, and looked up by id or among the few the user drew; a view drawn already in the task is only brought up to date; a straight link is docked against an outline of lines and arcs by computing the intersection, chosen as diagram-js chooses (`straight-docking.ts`: the same point on polygons, within a pixel on arcs; curves and bent links left to diagram-js), each shape's outline kept until it moves, resizes, is retyped or the notation changes; a view's nodes and links are kept by the view manager until a write touches what they are read from (`ObservableRdfStore.onEveryWrite`, inside a batch too); a concept's name is looked for only when asked; a renamed shape is redrawn alone (`element.changed`) — `elements.changed` re-inserted every sibling's graphics. In Chrome:

  | Model | Open (s) | Largest view: nodes, open (s) | Rename: UI blocked (ms) | Findings after rename (s) |
  |---|--:|--:|--:|--:|
  | 103 921 triples, one view (`--view-size 5000`) | 10.4 → 3.33 | 2 941: 4.20 → 0.56 | 305 → 0 | 0.41 → 0.31 |
  | 353 331 triples, one view (`--view-size 10000`) | 11.2 → 9.75 | 10 000: 3.65 → 2.18 | 563 → 264 | 0.90 → 0.43 |

  What is left in drawing 10 000 shapes and 20 000 links (2.2 s): diagram-js's own work for each (its outline and hit areas, 0.6 s), clearing the view drawn before (0.5 s), and the browser laying out and painting 30 000 SVG elements; in an edit, the model tree read whole (0.14 s at 353 000 triples) — *straight-docking.test, connection-docking.test, view-manager.test*
- [x] **7. The model tree updated by what changed** (2026-10-25): the tree — and the RDF panel's counts, the Graph tab's types — read the whole model after every edit (0.14 s at 353 000 triples). `ModelContentsIndex` keeps the contents, told each change by the store: what a change touched — and the relationships labelled with a renamed end's name — is read again from its own triples and moved in its sorted list; the whole model is read at first, when the metamodels or the class hierarchy change, and when a change touches more than 2 000 concepts. A rename blocks the UI 260 → 0 ms on the 529 000-triple model and 264 → 90 ms in a view of 10 000 shapes — *model-contents-index.test*
- [x] **8. The model given to Oxigraph in the background; the palette read without a copy of the model** (2026-10-25): opening a model spent most of its time converting every quad into Oxigraph (4 s of 10 at 353 000 triples). A large addition (5 000 quads or more) now reaches the model's copy at once and Oxigraph in slices of 12 ms between frames, its terms checked at once as Oxigraph would (`RdfStore.check`: an IRI that is not one, a bad language tag — the opening fails as before); a removal of a quad not yet given passes it over. Until Oxigraph has the whole model, a read of every graph is the copy's model and Oxigraph's named graphs; SPARQL over the model, an update, a bulk load and the size wait for it (`giveAll`); SPARQL about the metamodels (`graphScope`: viewpoints, relationship tables, permitted relationships) does not (`queryMetamodels`). The palette reads the metamodel graphs into a store and the model through its copy, not copied too (keeping the metamodels' store between palettes cost 100 MB, so it is not kept). In Chrome — opening 106 000 / 265 000 / 529 000 triples 2.83 → 1.62 / 5.88 → 2.67 / 12.2 → 4.88 s, the longest freeze 1.94 → 0.73 / 4.78 → 1.70 / 10.6 → 3.69 s; Archisurance 3.23 → 2.86 s; the findings follow sooner (5.3 → 4.2 s at 106 000) — *rdf-store.test, palette-snapshot.test*
- [x] **9. The first move, and opening, again** (2026-10-25): moving a shape on the 347 000-triple model froze the UI for 8.4 s the first time. Not the move: the shape is selected after it, and its context pad asks which element types can be appended — a relationship lookup for each of 40 types, each enumerating the named graphs by a SPARQL scan of every metamodel quad (`GRAPH ?g { ?s ?p ?o }`, 80–160 ms) and reading the relationship types and class closures again. Now `ObservableRdfStore.namedGraphs()` keeps the list (Oxigraph's `GRAPH ?g {}`, no scan) until a named graph is written to, and `graphScope` uses it; the relationship manager keeps what one task reads of the metamodels (scope, relationship types, closures) until the task ends or the store is written to; the relationship tables, permissions and proposal orders are read while the browser is idle after a model or metamodel loads. In a large view, a move no longer re-reads the view for the model tree or for writing a link's route (`ViewManager.placedIn`: what a view shows, kept as its shapes move), and only what changed is re-stacked (diagram-js re-inserted every sibling's graphics). Opening: a converter's `"132.0"^^xsd:double` and `"9"^^xsd:int` are rewritten as Oxigraph keeps them in JavaScript (checked against Oxigraph on thousands of values), not through Oxigraph; the opening checks (`migrateLegacyModel`, `ensureReifies`) look up their predicates by index rather than scan the model. In Chrome — the first move on the 347 000-triple model 8.4 s → 0.11 s; a move in a view of 10 000 shapes 400–500 → 150–180 ms; opening it 5.9 → 4.7 s, the 529 000-triple model 4.9 → 3.4 s. The browser tests now wait out diagram-js's 400 ms click trap after a drop, which the faster drop no longer did. And opening a model over one open — as File › Open does, which the benchmark had not measured — removed the old one from Oxigraph a quad at a time (3.8 s of a 6 s freeze at 347 000 triples): the whole model removed is now cleared there in one go (`CLEAR SILENT DEFAULT`), what it was still to be given dropped; 6.1 → 1.8 s. The benchmark measures it (*Open again, over it*). Development and production builds measure the same — *relationship-lookup-memo.test, rdf-store.test, view-manager.test, connection-docking.test*

### Task 23: Large models — memory, validation time, a lost window (recorded 2026-12-02)
On Ubuntu, a client's model of 365 000 triples (and its 527 000-triple TriG) closed the tab and froze the desktop
window: the machine ran out of memory and Linux stopped the largest program, la-gram's renderer at 3–4 GB. Validation
took 120 s, 111 of them two published rules, and an import held the page 14 s. The goal, the numbers, the decisions
and what is left: `.agents/tasks/large-model-footprint/` (LM-n).
- [x] **The slow rules, fixed in meta** (2026-12-02): `NestedNodeShape` (core-vis-shapes 0.6.1), the two
  `SinglePointOfFailureShape`s, and 4.0's `TechnologyServingBusinessDirectlyShape`, with the same findings (LM-1)
- [x] **Oxigraph for SPARQL alone** (2026-12-02, Req 6.15; the kernel's KD-28, KD-29): the model given to the page's
  Oxigraph when SPARQL asks, in one load; a whole-model change applied in the worker as a reload, its copy built
  in one load and the one it replaces freed — the kernel's *rdf-store.test*, *observable-store.property.test*,
  *validation-engine.test*
- [x] **The import as one change, in bulk, in a task of its own** (2026-12-02, 2026-12-03; Req 13.18, key design
  decision 75) — *exchange-import-store.test*
- [x] **Slow rules named** (2026-12-02, Req 6.14; the kernel's KD-30) — *create-app.test*
- [x] **A budget for the rules** (2026-12-02): every bundled SPARQL-based rule under 10 s on 300 000 generated
  triples with nested nodes (`npm run bench:model -- --nesting`), in the kernel's timing tests — *bench-model.test*;
  the kernel's *bench-sparql-rules.test*
- [x] **Oxigraph 0.5.13, the terms checked once** (2026-12-03; the kernel's KD-31): 0.5.11 corrupted its memory now
  and then under heavy use — the kernel's *rdf-store-check.test*
- [x] **The lost window** (2026-12-03, Req 15.18, key design decision 76): *la-gram stopped* and *la-gram is not
  responding*, in the desktop app — *renderer-gone.test*, *electron.spec*
- [x] **The benchmark** (2026-12-03): exchange files, `--nesting`, the longest hold, the worker's timing, the
  renderer's peak memory — `DEVELOPING.md` › `npm run bench`
- Measured in Chrome (2026-12-03): the import holds the page 3.1 s at most (14 s before), its findings come after
  23 s (146 s), validated in 15 s (120 s); the renderer peaks at 3.0 GB (3.27 GB). The memory target of 2.6 GB is
  revised (LM-7): part F's spike, SHACL over Oxigraph, was more than 40 times as slow.
- [x] **Validation, a module** (2026-12-03, Req 6.16, key design decision 77): off in *File › Settings… › Modules*
  or by `?validation=off`, a large model opens with half the peak memory — *create-app.test*, *modules.test*,
  *mount-ui.test*, *validation-panel.test*, *workbench.spec*
- [x] **A large model, not validated by itself** (2026-12-03, Req 6.17, key design decision 78): past 200 000 triples
  unless chosen otherwise, the tab saying why, *Validate anyway* — *create-app.test*, *mount-ui.test*,
  *validation-panel.test*, *workbench.spec*
- [x] la-gram on kernel `0.1.6`, pinned exactly with the lockfile and the packages' peers (2026-12-03,
  `DEVELOPING.md` › *Updating the snapshot*)
- [x] Kernel `0.1.6` published (the kernel's `RELEASING.md`): by its workflow, on 2026-12-03

### Task 20: Configuration (Req 19, Req 18.13–18.17)
In parts, each reviewed before the next.
- [x] **1. Document** (2026-10-19): Req 18.13–18.17, Req 19; design — *Configuration*
- [x] **2. The deployment's file** (2026-10-19)
  - [x] `src/config.ts`: read `la-gram.config.json` at startup (same origin, once; 404 or an HTML page in its place = none); the check — shape, values, host names, `https:` API addresses, no token or secret-looking key or value, no address with credentials; unknown keys reported; a failed check (or a 5xx, or not JSON) reported and Git storage not started — *config.test*
  - [x] `LA_GRAM_CONFIG=<file>` copies it into the web build and the desktop renderer, so into the package too
  - [x] Modules: `on` / `off` / `unavailable` through the switchboard (a user's choice now kept either way) — *modules.test*
  - [x] Git: the hosts list (in `parseRepositoryLink`, before any token or request; a bound model on a host no longer listed refused; `providerFor` the last check), `rememberTokens: never` in both token stores, the defaults in the Save and Open dialogs (`gitDefaults`, `commitMessage`) — *git-config.test*
  - [x] Browser checks with a served file — *workbench.spec*; the harness allows the 404 of a build without one
  - [x] Docs: README (*Deployment configuration*), design
- [x] **3. Settings** (2026-10-19)
  - [x] *File › Settings…*, replacing *File › Modules…*: a headed section per part, the modules' last; `MountedUi.addSettingsSection`; the form gains section headings and fixed (disabled) fields — *git-module.test, dialogs.test*
  - [x] Git's section: default repository, branch, folder (`.` the top); message template; branch prefix; *Remember* ticked or not; the tokens kept, to forget one (*Forget a Git token…* leaves the File menu) — `git/settings-section.ts`, `src/settings.ts` — *settings-section.test, settings.test*
  - [x] What the deployment enforces shown fixed; its defaults named in the hints; the user's over the deployment's (`gitDefaults`), never over its policies; a link's own branch and file over the defaults a dialog filled in — *settings-section.test, git-save.test*
  - [x] Host kinds learned per host (`git/host-kinds.ts`, `readLink`) — *settings-section.test*
  - [x] Browser check — *workbench.spec*; docs: README, design

## Phase 3: Server-side validation
- [ ] `POST /validate` with full SHACL incl. `sh:SPARQLConstraintComponent` (pyshacl or Jena) — the SPARQL-based constraints run in la-gram itself since 2026-11-06, with Oxigraph (Req 6.4), and in CI with la-gram-git (Req 20): a server is needed only for what neither can do
- [ ] Merge server results with client results, tagged by source

## Phase 4: Collaboration enhancements
- [x] Locking (soft, on selection)
- [x] Awareness: identity, colour, open view, selection
- [ ] Cursors; "follow" a collaborator
- [ ] Offline queue across reloads

## Phase 5: Polish & production readiness
- [x] Viewpoint greying
- [x] Change an element's type (Req 3.11), from the property panel and the right-click menu — *rdf-element-retype.test, workbench.test, workbench.spec*
- [x] Right-click menu on the canvas (Req 11.9) — *rdf-element-retype.test, workbench.test, workbench.spec*
- [x] The open view copied to the clipboard as PNG or SVG, from *File › Export view ▸* and the empty canvas's right-click menu (Req 14.4; 2026-11-20) — *image-clipboard.test, workbench.test, workbench.spec*
- [x] Rename on the canvas (Req 3.3): in-place editing of an element's name, undoable — *rdf-label-editing.test, workbench.spec*
- [x] Relationship names on the canvas (Req 4.17, 11.2, 11.9) (2026-11-05): a relationship's name at the middle of its line, behind the canvas toolbar's *Relationship names* switch (off by default, remembered per browser); named on its line as an element in its box — double-click, F2, the right-click menu's Rename — emptied, removed; undoable; the line follows a rename made elsewhere; the export's crop takes the names in — *rdf-renderer.test, rdf-label-editing.test, view-canvas.test, canvas-toolbar.test, workbench.spec*
- [x] Moving a relationship's name (Req 4.18) (2026-11-05): dragged off the middle of its line — the name, not the line; kept in the view as an `arch-vis:LabelNode` on the link (removed, restored and copied with it); following the line as it moves, in the same undoable step; *Move name back to the middle* — *view-manager.test, rdf-renderer.test, view-canvas.test, workbench.spec*
- [x] Basic, the generic language (Req 1.12): bundled, its Connection relates any two elements — replaces la-gram's own core metamodel (2026-10-18) — *basic-metamodel.test, bundled-assets.test, taxonomy.test, workbench.spec*
- [x] About ‹type› (Req 3.10): the ontology's and the taxonomy's guidance on the selected type (a view's viewpoint), a foldable, resizable section under the model tree — *type-guide.test, type-guide-panel.test, app-shell.test, workbench.test, workbench.spec*
- [x] SPARQL console: SELECT tables under their projected columns, CONSTRUCT triples as a table, prefixed names that reveal the concept, 500-row cap, results scrolled into sight — *sparql-editor.test, workbench.test, workbench.spec*
- [x] Relationship graph (Req 17): Graph tab; depth 1–5; element/relationship type filters that prune; notation styling; rings / tree / force; follows selection, double-click re-roots; drawn by walking the store; the query behind it as SELECT (table) or CONSTRUCT, run in the SPARQL tab or exported as `.rq`, the drawn triples as `.ttl`; ＋ New view laid out as drawn; tests hold walk and both query forms to the same result — *relationship-graph.test, graph-panel.test, workbench.test, workbench.spec*
- [x] Relationship graph, live force layout (Req 17.2, 17.7–17.12) (2026-11-10): Force the default, d3-force stepped by la-gram's own loop (`graph-force.ts`); animated up to 100 elements, laid out at once up to 800, rings above with a note on the stats line; seeding beside the parent, turned clear of what is drawn; the middle element pinned; drags live, held or alone, released on drop; the camera moved only at rest; paused while hidden; a refresh that changes nothing moves nothing; the limits measured and checked by `npm run bench -- --graph` — *graph-force.test, graph-force.property.test, graph-layout.test, graph-panel.test, workbench.test, workbench.spec, electron.spec*
- [x] A loader while something large opens (Req 11.13; key design decision 47; 2026-11-26): models opened and imported, diagrams of 500 shapes and lines or more; painted before the work, turned by the compositor — *busy.test, workbench.test, workbench.spec*
- [x] A relationship's type changed from the property panel, as an element's (Req 4.23; 2026-11-26): the types its ends permit, best first, by category; drawn or not, one undoable step. The type's IRI alone beside *Type*, and every IRI the panel shows a link to a new window (Req 3.4, 3.11) — *property-panel.test, view-canvas.test, workbench.test, workbench.spec*
- [x] A relationship's multiplicity drawn by its line's ends (Req 4.24; 2026-11-29): read through the core's `arch:sourceMultiplicity` / `arch:targetMultiplicity` and the loaded languages' subproperties (the kernel's `multiplicityOf`), drawn whether names are shown or not, followed through a sync, taken into the export's crop; the language's own property offered for its relationships (the kernel's KD-19) — *rdf-renderer.test, view-canvas.test; the kernel's multiplicity.test*
- [x] Two views at once (Req 24; key design decision 48; `.agents/tasks/split-view/`; 2026-11-26): *Split* side by side or one above the other, a divider dragged or moved with the keys, the pane in use and what follows it, *Open beside* from the tree and from a view reference, any view in either pane, kept up to date from the store, *Sync selection*, closed with another model — *split-view.test (both), view-canvas.test, model-explorer.test, mount-ui.test, workbench.spec*
- [x] Git messages kept until closed (Req 18.31; 2026-11-26): sticky toasts with a ×, links in every toast; a step on the way transient — *dialogs.test, git-module.test*
- [x] The Git tab's *Save to Git* (Req 18.25; 2026-11-26): the File menu's action, its commit message asked the same way, enabled while bound and no Git operation runs — *git-sync.test, git-module.test*
- [x] Drawing order (Req 22.11, 22.12, 13.1; key design decision 46; 2026-11-26): *Bring to front*, *Bring forward*, *Send backward*, *Send to back* — the right-click menu, the toolbar's *Order* menu, Ctrl/⌘+[ ] with Shift for the ends; stored as core-vis 0.10's `arch-vis:zOrder` through kernel `0.1.5-k02b.1`; shapes drawn and re-stacked in that order; a move keeps it; new, pasted and re-parented placements in front of what they overlap; the exchange import keeps the file's order — *drawing-order.test, rdf-ordering.test, canvas-clipboard.test, archimate-importer.test, canvas-toolbar.test, workbench.test, workbench.spec*
- [x] Search (Req 23; key design decision 45; 2026-11-26): the diagram's — Ctrl/⌘+F or 🔍; names, figure texts and types' names; outlined, stepped, *Select all*, "N more in other views" opening the tree filtered; searched again on every change — and the RDF panel's — 🔍 or Ctrl/⌘+F in it; highlights; *Aa*; searched again on a new text; Ctrl/⌘+F by where the focus is, or the last click — *find-bar.test, text-search.test, canvas-search.test, rdf-panel.test, model-explorer.test, canvas-toolbar.test, workbench.test, workbench.spec*
- [x] Relationship graph, the wheel's zoom (Req 17.14) (2026-11-26): by the distance scrolled, the same for a mouse, a trackpad and a pinch (`wheel-zoom.ts`) — *wheel-zoom.test, workbench.spec*
- [x] Relationship graph, force controls (Req 17.13) (2026-11-10): *Forces* under *Layout* with Force, folded — *Link distance* 40–400 px (**180**), *Charge strength* 0–1 500 (**350**, d3's −350), *Collision radius* 0.5×–2× (**1.0×**), native sliders with their values and units, `aria-valuetext`, a focus ring; *Reset*; followed live while the run animates (at most one update a frame), laid out again on release otherwise; framed at rest; `la-gram:graph-forces`, brought into range on read; disabled where Force draws rings; the defaults give the layout unchanged — *graph-force.test, graph-force.property.test, graph-panel.test, workbench.test, workbench.spec*
- [x] Performance: cold start ≈ 1.2 s; 500 elements — create 140 ms, draw 56 ms, validate 140 ms, save 20 ms (Chrome, bundled ArchiMate 4.0)
- [x] Automatic layout (Req 21; key design decision 21) (2026-11-15): ELK's layered layout in a worker (`src/layout/`), right-angled routes, nesting, bands from the manifest's `arch:diagramGroupOrder`, deterministic; *Arrange view…* on the canvas toolbar and the empty canvas's right-click menu — scope, *Direction*, *Spacing*, *Group by band*, remembered, one undoable step; a model opened with no geometry and *Render as new view* laid out the same; the grid above 2 000 elements, on failure or after 10 s, said; ELK's effort by the diagram's size; `npm run bench -- --layout` — *layout.test, bands.test, canvas-toolbar.test, connection-docking.test, workbench.test, workbench.spec*
- [x] Arrange options (Req 22; key design decision 23) (2026-11-15): *Arrange relationships…* — lines routed again around the placements, which stay (`layout/orthogonal-router.ts`); align ×6, distribute ×2, *Align to grid…* (10, **20**, 40 px; both, x, y), *Sizes…* (match to the **largest**, smallest, median; width, height, **both**; or the default size) (`layout/arrange-geometry.ts`); each one step to undo, as one command (`canvas-arrange.ts`); a menu beside *Arrange view* and the empty canvas's right-click menu for the dialogs, quick actions in the toolbar with the dialogs' last choices — *arrange-geometry.test, orthogonal-router.test, canvas-arrange.test, canvas-toolbar.test, workbench.test*
- [ ] Accessibility audit (keyboard navigation of palette and tree, WCAG AA contrast, focus management in dialogs)
- [x] Catalog/matrix views driven by the view's own membership (`arch:inView`); the matrix's axes kept per view in the browser — *view-membership.test, workbench.spec*
- [x] Render SPARQL results (SELECT or CONSTRUCT) as a diagram using ELK with the grid fallback (Req 16.3, 21.10) — *layout.test, view-from-results.test, workbench.test*
- [x] Electron packaging and a smoke test of the desktop build — `npm run package`; *electron.spec* launches the desktop build (skipped without the Electron binary); the packaged app checked by hand (macOS arm64)
- [x] Electron: a current major (28 is past end of life), a Content-Security-Policy, and the renderer without Node integration — done (2026-10-17), see the change log
- [x] The alpha at app.linked.archi/la-gram-alpha/, deployed from each merge to the default branch while `package.json` says a pre-release; its browser storage its own; its version's page naming the commit (Req 15.10; key design decision 40; 2026-11-20) — *release-pipeline.test, storage-scope.test, version-page.test*
- [x] Line shape (Req 22.9, 22.10, 22.2; key design decision 44; 2026-11-26): the selected lines given a shape, set once as their route — *Straight*, *Right angles*, *Horizontal first*, *Vertical first* — from the toolbar's *Line shape* menu and a line's right-click menu; *Right angles* and *Arrange relationships* on a selection route among the view's other lines, kept where they are (`routeOrthogonal`'s kept lines); the elbows `layout/line-shapes.ts` — *orthogonal-router.test, line-shapes.test, canvas-arrange.test, canvas-toolbar.test, workbench.test, workbench.spec*
- [x] Fit to text (Req 22.13, 22.14; key design decision 49; 2026-11-27): the selected placements, or the view's, made the size that shows all of their text — width and height in the default's proportions, width, or height — never below the default size, about the centre, one step to undo; from the right-click menu (*Fit to text*, *Fit width to text*, *Fit height to text*), *Sizes…* (*Each fit to its text*) and the toolbar's *Fit to text* with ▾ for the three (the last picked, there or in *Sizes…*); a name inside its shape on the lines its height holds, three at least, and "…" where text is left out (`labelLinesHeld`, `wrapLines`, `RdfRenderer.textFitsAt`, `fittedSize`) — *notation-shapes.test, arrange-geometry.test, canvas-arrange.test, canvas-toolbar.test, rdf-label-editing.test, workbench.test, workbench.spec*
- [x] Match to (Req 22.15, 22.1, 22.8; key design decision 92; 2026-12-07): ▾ beside *Match size*, *To the largest* (the default), *To the smallest*, *To the median*, the one used marked; a pick is what the three match buttons match to from then on — the reference *Sizes…* sets, remembered, named in their tooltips, said — and resizes nothing; folded into the Arrange menu after *Match size* — *canvas-toolbar.test, workbench.test, workbench.spec*
- [x] la-gram on GitHub, released from there only (Req 15.8, 15.10–15.12, 20.9; key design decision 43; 2026-11-25): one workflow releases la-gram (the GitHub Release, approved in `production`) and la-gram-git (staged on npm by trusted publishing, public once approved on npm with 2FA, and the image on ghcr.io, approved in `la-gram-git`); `.gitlab-ci.yml` gone; app.linked.archi installs releases itself (`ops/pull-deploy/`); la-gram's menu, version pages, documentation and la-gram-git's package name the GitHub repository — *pull-deploy.test, package.test, version-page.test, help.test*

## Beyond the reference spec (tool spec phases 3–4)
- [ ] Freehand sketch layer and progressive typing (tool spec §5.8–5.9)
- [ ] AI assistance via MCP with SHACL-gated proposals (tool spec §5.12, §10)

---

## Milestones (2026-11-16)

Decision confirmed on 2026-11-16: the order below. Each is a group of features to plan in a task folder of its own
when it starts; what is already recorded elsewhere is named, not repeated.

1. **Interchange.** A model comes in from, and goes out to, other tools whole.
   - [ ] ArchiMate Exchange import checked end to end — elements, relationships, views with their geometry, styles and nesting, properties, and the file's folders (imported since 2026-12-01, as the converter writes them) — against files written by several tools.
   - [x] ArchiMate Exchange export — done (2026-12-01), see the change log; opening an export in Archi, by hand, is queued.
   - [ ] XMI import and export. To decide when it starts: which XMI (UML 2.5.1 with diagram interchange; the dialects tools write), and which metamodels it maps to.
   - [ ] Catalogues in and out as CSV or a spreadsheet.
   - [ ] *A file with several models* (Queued next).
2. **Analysis.** What the model answers beyond the questions and SPARQL it has.
   - [ ] *Derivation in la-gram, and derived relationships in the matrix* (Queued next).
   - [ ] A diagram coloured by a property or by a query's answer (a heat map; impact of a change shown on the view).
   - [ ] Queries kept with the model and shared with it; a page of charts and tables from their results.
   - [ ] *Catalog and matrix settings in the model* (Queued next).
3. **Output for readers.** What someone who does not model receives.
   - [ ] A model published to read, not to edit: its views, catalogues and elements behind a link.
   - [ ] A document or report generated from a model (HTML, PDF), from a deliverable template where the metamodel has one.
   - [ ] Every view exported at once (SVG, PNG).
4. **Integration.** Models fed and read by other systems.
   - [ ] A command-line tool and an API beyond `la-gram-git check`: convert, validate, query, export.
   - [ ] Connectors that keep a model in step with a source of record (a CMDB, a cloud inventory, Backstage, LeanIX).
   - [ ] Notifications of a model's changes to other systems (webhooks).
5. **Access.** *Authentication / room access control on the server* (Phase 4): sign-in, roles (read, edit, administer), a record of who changed what.
6. **A place models live.** A list of models with search, permissions and backups, for those who do not keep them in Git.
7. **Releases.** Signed and notarised desktop apps, updating themselves; a version with a statement of what stays compatible.
8. **Scale and polish.** *The router in the layout worker*, *Arrange view: write and redraw only what moved*, *The Graph tab's force layout in a worker* (Queued next); a pass over keyboard use and accessibility.

---

## Queued next (2026-10-10)

Agreed order; relationship visuals come first.

- [x] **la-gram 0.6.0** — planned (2026-12-05), decision confirmed on 2026-12-05: after kernel 0.1.8, before rdf2docs
  0.2.0 and the workspace, which take its packages from npm. Done (2026-12-05): kernel `0.1.8` pinned here and as
  both packages' peer, with the lockfile; the guide's lookup of an uploaded folder's files given the document a name
  is in; the first placement of an element placed twice is the first by node IRI (*view-canvas.test*, the design).
  Released (2026-12-06): `next-alpha-0.6.0` merged into `main` (#9), the version set by `release-0.6.0` (#10),
  the tag `la-gram-v0.6.0`, the GitHub Release *la-gram 0.6.0*, and its two packages on npm (below). Released
  without the export opened in Archi, which stays open (below). The `0.7.0-alpha` follows (`RELEASING.md` › *Each
  release*); the ArchiMate 4.0 export waits for 0.7.
- [x] **The packages' first release on npm, with la-gram 0.6.0** — recorded (2026-12-05), done (2026-12-06): each of
  `la-gram-canvas` and `la-gram-session` created on npm by staging the alpha's file by hand (`0.6.0-alpha`,
  2026-12-05), then its trusted publisher set up with the environment `production` (`RELEASING.md` › *Before the
  first release*); `0.6.0` staged by the release and approved on npm, `latest` for both. The workspace installs
  both from npm (its `.agents/tasks/la-gram-packages-from-npm/`, done 2026-12-06).
- [x] **A standard set of styles** — recorded (2026-12-04), done (2026-12-04): named styles in the model's style
  sets, which a diagram element's style is based on and follows (core-vis 0.11; Req 3.38–3.39). See the change log.
- [x] **A default colour for some elements** — recorded (2026-12-04), done (2026-12-04) as the maintainer chose: an
  element's own look, offered to its placements, and one for each presentation, drawn (Req 3.40). See the change log.
- [ ] **Style sets published apart** — recorded (2026-12-04), not started: a set in a document of its own that
  several models name (`arch-vis:usesStyleSet`) and read with them, as metamodels are; la-gram lists and edits the
  sets a model holds.
- [ ] **A named style's label expression** — recorded (2026-12-04), not started: what a label says
  (`arch-vis:labelExpression`) on a named style is not read through `basedOn`; the Style row saves the look's
  colours, line and font.
- [ ] **The element duplicate in the kernel** — recorded (2026-12-04), not started: `elementCopyQuads` (key design
  decision 79) beside the clipboard's `copyConcepts`, sharing its relationship tests, for other tools to duplicate
  as la-gram does; a kernel release, then its version pinned here.
- [x] **The DD-15 graphs as the converters write them** — recorded (2026-11-30), done (2026-11-30): see the change
  log.
- [x] **A slow workbench test** — recorded (2026-11-30), done (2026-12-01): the loader test draws 500 placements
  of one concept to exercise the threshold with few validation findings (Req 11.13, *workbench.test*).
- [x] **A presentation switch without a copy of the metamodels** — recorded (2026-12-01), done (2026-12-05) by the
  kernel's `0.1.8`, pinned: see the change log. A switch
  generates the palette again, and the kernel's palette generator reads every metamodel graph into a new store
  for it (`snapshot()`, not kept between palettes for its 100 MB): about 0.2 s on a developer's machine, and most
  of the CI time of the workbench tests that switch presentation, Node 22 collecting the copy slowly (see the
  change log, *Time limits for CI's runners*). The copy kept while the metamodel graphs are unchanged, or read
  without a wrapper object per term, would cost a fraction: a kernel change and release, then its version pinned
  here.
- [x] **la-gram consumes `@linked.archi/kernel` (L01 implementation)** — done (2026-11-24). The package
  supplies shared modules and assets, with app-specific tests in la-gram. See the
  [kernel migration record](../../tasks/kernel-migration/README.md#verification) for build, browser,
  packaging and integration checks.
- [x] **The Linked.Archi IRI layout, part 4** (DD-41) — done (2026-11-18): a merge follows a namespace move, la-gram asks before moving a model saved to Git and keeps it bound, `la-gram-git check` reports the layout. Parts 1–4 done 2026-11-18, see the change log. `.agents/tasks/iri-layout/`.
- [x] **la-gram follows a namespace move made on the other side of a merge** — recorded (2026-11-18), done (2026-11-19): *Pull from Git*, *Merge with the newer version*, *Update from main…* and *Open this version* (after a second question) move the open model to the IRI the other version has it under, its session, binding and History tab with it; automatic checks and auto-commit stop and say that Pull follows (Req 18.28; key design decision 34). See the change log.
- [x] **Access and directed-association ends** — done (2026-10-10): the kinds of access and the directed association are subclasses with their own ends; see the change log.
- [x] **Nesting / containers** — done (2026-10-11), see the change log. Visual groups (`arch-vis:ContainerNode`, an Exchange file's `Container`) are still not drawn.
- [x] **EDGY artwork — licence** — done (2026-10-17), see the change log.
- [x] **ArchiMate 4.0 example models** — done (2026-10-11), see the change log.
- [x] **ArchiMate 4.0 viewpoint catalogue vs Appendix C** — done (2026-10-11), see the change log.
- [x] **ArchiMate 4.0 derivation rules** — done (2026-10-11), see the change log.
- [x] **Meta notes that recorded mistakes removed** (2026-10-11): meta is a draft, so history, change and editorial notes now record design changes only — the fix notes of this round and older ones (core-vis 0.3, the viewpoint shapes, UML, Backstage templates, leanIX, BMC) are gone or rewritten as the current state.
- [x] **CI for the 4.0 principle shapes** — done (2026-10-11), see the change log.
- [x] **3.2 principle shapes: ownership** — done (2026-10-17), see the change log.
- [x] **ArchiMate specifications in `.reference/`** — decided (2026-10-16): they stay. The repository is internal, and `.reference/` is for internal use only: nothing generated or published reads it, and published documents and asset literals do not cite its paths.
- [x] **Publish linked-archi-meta** — done (2026-10-17): deployed. EDGY's pills and label colours, the C4 subclasses and links, notation-declared shapes, the Basic notation and the ArchiMate notation fixes, and the 3.2 viewpoint catalogue reach la-gram from meta.linked.archi only once deployed (ArchiMate works from the bundle). A push to `main` builds the site (`pages`); `deploy-server`, which publishes it to meta.linked.archi, is a manual job in that pipeline.
- [x] **ArchiMate 4.0 derivation: potential premises** — done (2026-10-14), see the change log.
- [x] **ArchiMate 4.0 derivation: B.4 on derived triples** — done (2026-10-15), see the change log.
- [x] **ArchiMate 4.0 derivation: example coverage** — done (2026-10-14), see the change log.
- [x] **ArchiMate 4.0 derivation: the functions style** — done (2026-10-14), see the change log.
- [x] **ArchiMate 4.0 derivation: the relationship tables** — done (2026-10-15), see the change log.
- [x] **The derivation check against the tables in CI** — decided (2026-10-16): not in CI. The tables rarely change and the check is slow (about a quarter of an hour for 4.0, three quarters for 3.2); `.scripts/check-archimate-derivation-tables.sh [4.0|3.2]` is run by hand when the rules, their generator or the relationship matrices change.
- [x] **ArchiMate 3.2 derivation rules** — done (2026-10-16), see the change log.
- [x] **ArchiMate 3.2 derivation: the check against the tables** — done (2026-10-16), see the change log.
- [x] **ArchiMate 3.2 viewpoint catalogue vs Appendix C** — done (2026-10-17), see the change log.
- [x] **`rdf:reifies` on la-gram's relationships, and RDF 1.2** — done (2026-10-17), see the change log.
- [x] **Rebuild and push the validator image** — done (2026-10-14): Java 25 and RDF4J 6.1.0, built for linux/amd64 and pushed to `registry.gitlab.com/linked-archi/linked-archi-meta/validator:latest`.
- [x] **CI compiles the Java tools from the checkout** — confirmed (2026-10-17): `validate.sh` compiles `TurtleSyntaxCheck`, `ShaclValidator` and `DeriveRules` from the checkout whenever a class is missing or older than its source — on a fresh CI checkout, every run.
- [x] **Viewpoints include subclasses** — done (2026-10-11), see the change log.
- [x] **Junction labels** — done (2026-10-11), see the change log.
- [x] **Choice labels from reference data** — done (2026-10-11), see the change log.
- [x] **Undo for property edits** — done (2026-10-11), see the change log.
- [x] **Commit & version history** (Task 15) — done (2026-10-11), see the change log.
- [x] **Electron packaging** (Phase 5) — done (2026-10-11), see the change log.
- [x] ~~*Optional:* C4 external containers and components as subclasses~~ — declined (2026-10-11): C4 stays with what c4model.com defines.
- [x] **Git storage** (Task 19, Req 18) — done (2026-10-19): open from and commit to a Git repository by its link and an access token; a module that can be switched off. See the change log.
- [x] **Large models — performance** (Task 22) — done (2026-10-25): the blank-node route fixed, relationships checked against the tables, validation off the main thread and incremental, the model graph read from a copy in JavaScript, a repeatable benchmark (`npm run bench`). See the change log. Large diagrams drawn faster, the model tree updated by what changed, the model given to Oxigraph in the background (2026-10-25).
- [x] **Move a relationship's name** — done (2026-11-05): drag a name off the middle of its line, kept in the view as an `arch-vis:LabelNode` on the link, following the line. See the change log.
- [x] **Converter relationships grouped as "ModelConcept"** — recorded (2026-11-04), done (2026-11-06): see the change log.
- [ ] **A file with several models** — recorded (2026-11-04), not started: opening a file that holds more than one `arch:Model` — the BPMN converter's ArchiSurance example has three processes, the PlantUML one five diagrams — merges them into one: the tree's root holds every model's concepts and is named after one of them, not always the one la-gram opened as the model. Pick one model, or show each.
- [ ] **Derivation in la-gram, and derived relationships in the matrix** — recorded (2026-11-05), not started. la-gram would run meta's valid ArchiMate derivation rules (DR1–DR8) itself, so that a matrix of applications can show the relationships that run through their functions, services and parts. **Derivation runs only when the modeller asks for it, never on its own.** A probe ran the rules in la-gram's Oxigraph with the same results and, with two rewrites in a working copy, 9,099 relationships in 14 s. The brief, the findings and the decisions to take are in `.agents/tasks/derivation-in-la-gram/tasks.md`.
- [x] **Automatic layout with ELK** — done (2026-11-15): *Arrange view…*, a model opened with no geometry and *Render as new view* laid out by ELK in a worker, with bands from the metamodel (Req 21, key design decision 21; `.agents/tasks/elk-auto-layout/`). See the change log.
- [x] **The order of proposal: one rule, by the kinds of the two elements, named by the manifest** — done (2026-11-15): the ArchiMate orders are by kind of element and the manifest names them; core's `arch:relationshipProposalOrder` gives the rule, la-gram ranks by it (Req 4.2; key design decision 22; Linked.Archi meta compared the old and new rankings for every pair). See the change log.
- [ ] **Arrange view: write and redraw only what moved** — recorded (2026-11-15), not started. ELK runs in its worker, but writing its result and redrawing the diagram run on the main thread: the canvas pauses 0.5 s after arranging 500 elements and 2.1 s after 2 000 (4× CPU: 2.9 s and 11.3 s; `npm run bench -- --layout`). Updating the moved shapes and routes in place, rather than the view drawn again from the store, would shorten it.
- [x] **Offer unclassified types and report incomplete metamodels** — done (2026-11-16). la-gram lists unclassified types under *Other* (Req 2.24). Linked.Archi meta filled gaps in the groupings and taxonomies and published manifests for Architecture Decisions, Architecture Processes and Reference Architecture with Tactics. Architecture Processes is bundled (Req 1.14).
- [ ] **Review drawable types in the remaining asset sets** — recorded (2026-11-16), in Linked.Archi meta. Review UML and DoDAF taxonomy placements, define element types and relationships for the remaining EA-as-a-Service concepts, and decide whether Business Model Canvas, 4+1, TIME, and Zachman should define drawable types. Consider manifests for cloud services, quality attributes, platform design, and the ISO standards if those sets gain drawable types.
- [ ] **A line's shape kept, and curved lines** — recorded (2026-11-26), not started; with the next core-vis and kernel. *Line shape* (Req 22.9) sets a route once. A shape kept as a property of the line would route it again whenever an element it touches moves, or one moves into its way, and would let a line be drawn as a curve through its bends. core-vis has no term for how a line is routed: one goes into meta's core-vis first (its name and values to decide; whether a relationship type's notation may set a default), then the kernel's assets, then la-gram — the menu setting it, the *Appearance* tab showing it, the canvas drawing curves, a move re-routing the kept-shape lines in the same step, copy, merge and the exports carrying it. `.agents/tasks/line-shape/README.md`, *Later*.
- [ ] **A benchmark row for *Arrange relationships*** — recorded (2026-11-16), not started: `npm run bench -- --layout` times *Arrange view* only; a row routing the lines of 500 and 2 000 placements would catch a slow router (one change took routing 2 000 elements from seconds to 52 s before it was measured) and give the figures the worker move is judged by.
- [ ] **The router in the layout worker** — recorded (2026-11-16), not started: *Arrange relationships* and the routing after *Arrange view* run on the main thread (known limitation 14: up to 1.8 s for 1 000 lines, about 4.5 s for 4 000); in the worker the canvas stays responsive, and *Arrange view* could route above 500 placements (`ROUTE_AFTER_LAYOUT_MAX`).
- [ ] **Docking a line whose first turn is a short step** — recorded (2026-11-16), not started: a line that steps a few pixels one way and then turns the other is placed by the step, and may cross a line it could have docked beside (1 case in 242 of one tall element's lines to four others; known limitation 14). Placing it by its first turn longer than the spacing would do.
- [x] **Copy and paste on the canvas** — done (2026-11-12): copy, cut, paste by the context, *Paste as copies*, *Paste as references* and *Duplicate* on a diagram, and *Copy* in the model tree (Req 3.22, 10.17; key design decision 19; `.agents/tasks/copy-paste/`). See the change log.
- [x] **Pictures and looks per presentation context** — done (2026-11-08); follow-ups in the task's checklist. The Image tab per presentation context (a placement's style per context: `arch-vis:style` several, each for one context or for all) and an element's pictures per audience (`arch:prefVisNotation`, `arch:altVisNotation` → `schema:ImageObject` with `arch:inPresentationContext`), drawn as the icon where the element is drawn as its icon. Requirements, design and the checklist — to continue from — are in `.agents/tasks/pictures-per-presentation/`.
- [ ] **Git collaboration: merge, review, CI** — recorded (2026-11-05); Phase 1 done (2026-11-05): the merge, *Merge with the newer version*, the Conflicts tab, *Update from main…*; Phase 2 done (2026-11-05): the diff by element, the History tab's Git history (Task 21), *Open merge request…*; Phase 3 part 1 done (2026-11-06): the shapes' SPARQL-based rules and missing references in validation, and la-gram-git — check, fix, diff, merge, init — see the change log. Phase 3 part 2 done (2026-11-06): the release pipeline (the npm package and the image), the Dockerfile, the package's, templates' and Gitaly docs. la-gram-git 0.1.0 is on npm (2026-12-01), published by hand, without provenance and without the image; it is released by a tag of its own, `la-gram-git-v<version>` (`packages/la-gram-git/package.json`), and its next release, through the workflow by trusted publishing, publishes the image too; la-gram's `la-gram-v*` tags do not release it. Phase 4, shared rooms and branches, is not started. On GitHub, GitLab.com and self-managed GitLab:
  - la-gram merges a conflicting save with the newer version, triple by triple (*Merge with the newer version*, *Update from main*), and shows the conflicts that need a choice;
  - an element-level diff for review, and *Open merge request*;
  - a CI tool built from la-gram's engine, for parsing, the canonical form, SHACL including `sh:sparql`, and dangling references;
  - a shared room committed to Git by the person who shares it.

  Planned from `docs/git-collaboration-spec.md`, with its corrections; the plan is in `.agents/tasks/git-collaboration/tasks.md`.
- [x] **Git synchronization Stage 1: manual Pull from Git** — implemented (2026-11-17), Req 18.24: current-branch pull without committing, preserving local edits with the existing merge/conflict flow. [Plan and remaining stages](../../tasks/git-sync/README.md); *git-pull.test, git-module.test, git-merge.test, git-merge.spec*.
- [x] **Git synchronization Stage 2: regular checks and clean-only automatic pull** — complete (2026-11-18), (Req 18.25): Git status tab, manual Check, Off/1/2/5/10-minute settings and auto-pull Off by default; per-destination ownership, operation locks, lifecycle guards, pause/backoff and snapshot caching. *git-sync.test, git-module.test, settings-section.test, providers.test, git-merge.spec*.
- [x] **Git synchronization Stage 3: optional auto-commit** — complete (2026-11-18), (Req 18.26): destination opt-in, idle/interval, reconciliation, persistent pause/resume, immutable writes and uncertain-response recovery. Shared-room Phase 4 stays pending. [Checklist](../../tasks/git-sync/tasks.md).
- [x] **The History tab shows the Git history too** (Task 21) — done (2026-11-05), with Phase 2 of the Git collaboration plan: for a model bound to a file in Git, the file's commits beside the local checkpoints, with their changes by element and *Open this version*.
- [x] **Configuration** (Task 20, Req 19) — done (2026-10-19): the deployment's `la-gram.config.json` (allowed Git hosts and their kinds, token policy, module defaults, Git defaults) and personal settings (*File › Settings…*). See the change log.
- [ ] *Possible improvement:* **Catalog and matrix settings in the model** — a matrix's row and column types are kept per view in the browser (`localStorage`), so they are neither shared with collaborators nor saved with the model. Keeping them in the model would need vocabulary meta's core does not have (a view's settings, for a catalog its columns too); left as it is (2026-10-17).
- [ ] **Pin a dropped element in the Graph tab** — recorded (2026-11-10), not started: with a modifier key, a dropped element would stay where it is dropped, with a way to see and clear the pins (key design decision 17 releases every element but the middle one).
- [ ] **The Graph tab's force layout in a worker** — recorded (2026-11-10), not started: off the main thread a step's length no longer bounds a frame, so Force could lay out graphs above 800 elements instead of drawing rings, and drags above 100 elements could be live (`worker-src 'self' blob:` allows it).
- [ ] **Explicit Force motion and playback controls** — recorded (2026-11-30). Add Static and Live choices for Force, with Pause / Resume and Reheat from the displayed positions. Reuse the current scheduler and keep manual pause across tab switches. Show the effective layout and explain the reduced-motion and size fallbacks. Verify both modes, paused dragging, camera behaviour and the positions used by New view. Keep the current 100-element animation and 800-element Force limits while qualifying the controls.
- [ ] **Graph controls and scopes from rdf2docs** — recorded (2026-11-30). Add node and relationship label toggles, then evaluate advanced link strength, centre pull and damping with defaults matching the current layout. Design Whole model and Saved view scopes, view membership and model filters using the live RDF and Model Explorer navigation. Evaluate degree sizing with collision geometry, Grid and direct PNG or SVG as follow-ups.
- [ ] **Pilot a shared force layout with rdf2docs** — recorded (2026-11-30). Agree on inputs for node geometry, seed positions, focus and frame budgets. Qualify a layout-only entry point with both existing renderers before choosing a package boundary. Coordinate the graph-to-SPARQL check with rdf2docs. Compare the query's relationship IRIs with the graph's displayed edges in the selected named-graph scope, including a link between outermost neighbours and a view-membership case.
- [x] **Every bundled package's licence notice shipped with the app** — done (2026-11-12): `third-party-licences.txt` beside the web app and in the desktop renderer, linked from *About la-gram* (Req 15.5, 15.9; key design decision 18). See the change log.
- [ ] **The Chrome specs under the web policy** — recorded (2026-11-10), not started: `tests/browser/static-server.ts` sending the web deployment's `Content-Security-Policy` and `harness.ts` failing on CSP console errors, so every Chrome spec runs under it; today only the Electron spec checks the policy at run time.
- [x] **The camera sentence of *Keyboard and mouse › Graph tab*** — done (2026-11-15): `docs-site/reference/keyboard.md` names the *Forces* among what frames the graph again (Req 17.11).
- [x] **The glyphs the notations name, published** — done in meta (2026-11-17), published with its next deploy: the 58 badge glyphs LeanIX's, BPMN's, BPMN Lite's, UML's and Backstage's notations name are drawn beside each notation (`modelingLanguages/<language>/icons/glyphs/`) and copied to the site by `.scripts/copy-icon-assets.sh`. Nothing changes in la-gram: once they load, the palette shows them in place of the drawn figure and the canvas draws the badge. None of the five languages is bundled.

- [x] **Incoming links in the property panel** — not to be done: decided on 2026-11-17 that a concept's relationships, to and from it, are the Analysis tab's, and its Properties tab every other property (key design decision 26).
- [x] **View references: make, nest, link, open and change them** (Req 3.23) — done (2026-11-21): see the change log.
  `.agents/tasks/view-references/` (VR-1–12, VR-DD-1–8).
- [x] **Views as model concepts on a diagram** (Req 3.23, 2.16, 4.21, 11.9) — done (2026-11-21): see the change log.
  `.agents/tasks/views-as-concepts/` (VC-1–11, VC-DD-1–8).
- [x] **The core notation draws the core's three types; nesting may stand for Has Part** (Req 2.25, 3.12, 3.23, 4.21)
  — done (2026-11-22): see the change log. *palette-generator.test, view-canvas.test, workbench.spec*
- [x] **Depends On, the core's dependency type** (Req 2.25, 3.23, 4.21) — done (2026-11-22): see the change log.
  *palette-generator.test, relationship-ranking.test, model-session.test, view-canvas.test*
- [x] **Questions about dependencies, across languages** (Req 16.4) — done (2026-11-22): see the change log.
  *questions.test, questions-bench.test, workbench.test, workbench.spec*
- [ ] **Inferred dependencies kept out of a model on open** — recorded (2026-11-22), not started: a bare
  `arch:dependsOn` triple that a stated triple of one of its subproperties implies (`A am4:serves B` beside
  `B arch:dependsOn A`) is opened as a Depends On today (Req 4.22). Skipping it needs `rdfs:subPropertyOf` read
  where relationships are made from triples. Meta's DD-44 keeps such triples out of models instead.
- [ ] **A centred name clear of a badge in a top corner** — recorded (2026-11-27), not started: a name's lines are
  wrapped to the width beside the badge but centred on the whole box (`labelLayout`), so a long first line can run
  under the glyph; a box fitted to a long name (Req 22.13) shows it most. Its top lines could be wrapped narrower,
  or the block moved down to clear the badge, as a `Center` badge moves it.
- [x] **A suggested property's datatype from its range** — recorded (2026-11-28), done the same day (Req 3.27, DD-53).
- [x] **The ArchiMate exchange import's properties as custom properties** — recorded (2026-11-28), done the same day
  (Req 13.7, DD-55).
- [x] **Renaming a custom property** — recorded (2026-11-28), done the same day (Req 3.29, DD-55).
- [x] **Renaming a custom property across the model** — recorded (2026-11-28), done the same day, as a choice (Req
  3.29, DD-55).
- [x] **Embedded diagram preview** (Req 25, DD-54, L02). The workspace host draws saved geometry and notation from
  its existing kernel session. See [checks and file changes](../../tasks/embedded-diagram-preview/tasks.md).
- [x] **Embedded editing session** (Req 26, DD-56, L02). The browser package opens the workspace's
  live draft and loaded assets in the existing workbench. See the
  [editing session task](../../tasks/embedded-editing-session/tasks.md) for checks and file changes.
- [x] **Both released with la-gram, under its version** (Req 15.19, key design decision 90; PD-19) — recorded
  (2026-12-05), done the same day: built with la-gram's version, packed and installed beside the kernel la-gram
  pins on every run but la-gram-git's tag; staged on npm on la-gram's tag, approved with the Release —
  *embedded-packages.test, pull-deploy.test*.
- [x] **An exchange file's line ends** — recorded (2026-11-30), done the same day (Req 13.8–13.9, DD-63;
  `.agents/tasks/archimate-exchange/`, part 1).
- [x] **Folders from an exchange file, and the exchange export** — recorded (2026-11-30); the folders done
  (2026-12-01, Req 13.10, key design decision 72), the export done the same day (Req 13.11–13.17, key design
  decision 73): see the change log. `.agents/tasks/archimate-exchange/`, parts 2 and 3.
- [ ] **An export opened in Archi** — recorded (2026-12-01), not started, by hand: a real Archi model, kept outside
  the repository, exported from Archi, imported, exported here and opened in Archi — its elements, relationships,
  folders and diagrams as they were (`.agents/tasks/archimate-exchange/`, *Acceptance, by hand*). The tests read every
  export back with la-gram's import, and the files validate against the Open Group's schema; no tool but la-gram has
  read one yet.
- [ ] **An ArchiMate 4.0 model exported in the exchange format** — recorded (2026-12-01), for 0.7 (decision confirmed
  on 2026-12-05), not started. The
  export is offered for an ArchiMate 3.2 model only (Req 13.12), and a model made in la-gram is ArchiMate 4.0 unless
  3.2 is loaded first, so a model made here, saved and opened again, cannot be exported. Of ArchiMate 4.0's 44
  element types, 38 have the format's names, and its 11 relationship types all do, with the kinds of access and the
  directed association; Process, Function, Event, Service, Role and Collaboration are one type each where 3.x has
  one a layer (Business, Application, Technology Process…; Business Role). To decide when it starts: the rule giving
  each its layer — recommended (2026-12-01): from what is assigned to it, an application component for
  *Application …*, a node, device or system software for *Technology …*, else *Business …*, Role *Business Role*,
  counted in the message — and the viewpoints, 4.0's by the format's names where 3.x has one of that name. Read
  back, such a file is an ArchiMate 3.2 model: one way, not a 4.0 round trip. The ArchiMate 4 specification names
  the exchange format of 3.1 (C19C). With the module *ArchiMate 4 exchange (draft)* on, an ArchiMate 4 model is
  exported in the draft ArchiMate 4 exchange format (2026-12-09, Req 13.19–13.21, key design decision 95); this
  item is the 3.x format's, for a tool that reads no other. `.agents/tasks/archimate-exchange/`, *Later*.
- [ ] **The draft ArchiMate 4 exchange: profiles, the converter, multiplicity labels** — recorded (2026-12-09), not
  started (`.agents/tasks/archimate4-exchange/`, *Remaining*): a concept's profiles and the draft's type definitions —
  the next to work on, decided on 2026-12-09 (`.agents/tasks/archimate4-exchange/profiles.md`, *Decisions*: a
  specialization a subclass of its type, as meta's AM-DD-2 has it; a profile a mixin class the concept is also typed
  with; a model's own profiles in its own graph; a descriptor based on its parent's), after meta's `arch-vis:basedOn`
  for descriptors and the kernel's reading of a model's own profiles; `archimate2linkedarchi` reading a draft file as
  the import does, later (decided on 2026-12-09); a connection's `sourceMultiplicityLabel` and
  `targetMultiplicityLabel`, once la-gram draws a relationship's multiplicities. Each new version of the draft:
  `exchange-versions.ts`, the fixture, a check by hand.
- [x] **A concept of a subclass exported as its ArchiMate type** — recorded (2026-12-09), done (2026-12-09): see the
  change log. The type is the most specific of the version's types above the concept's classes; the specialization
  is left out and counted, in the draft too until its profiles are imported and exported
  (`.agents/tasks/archimate4-exchange/profiles.md`, gap X1).
- [ ] **The exchange export for a model of a custom metamodel built on ArchiMate** — recorded (2026-12-09), not
  started; from reading the code, not tried: *Export ArchiMate exchange…* is offered by the metamodels the model says
  it conforms to (`exchangeVersionOfMetamodels`), so a model that conforms only to a custom metamodel importing
  ArchiMate 3.2 or 4 (meta's AM-DD-2) would be greyed out as another metamodel's, though its concepts are now written
  as their ArchiMate types (key design decision 97). The version could be found through the metamodels' imports too.
- [ ] **The converter reads what the import now reads** — recorded (2026-12-01), not started, in the converters:
  `archimate2linkedarchi` keeps a concept's last `<name>` (the import: the first in each language, each in its
  language) and does not read the model's `<documentation>` and properties, a `Line`'s `<label>`, or a connection's
  `<sourceAttachment>` and `<targetAttachment>` (Req 13.22, since 2026-12-09). A file with those, imported and
  converted, differs there until it does — the import's choices follow what the export writes,
  so that a file exported here reads back whole.
- [ ] **Folders named in other scripts** — recorded (2026-12-01), not started, in the converters first: a folder's IRI
  is its labels in lower case, a–z and digits only, so a label in Cyrillic, Greek or CJK adds nothing to it — the
  top folders *Бизнес* and *Приложения* are both `{ns}folder/`, one folder with two names. The converters and the
  import name folders alike (key design decision 72): a fix (letters kept, or a digest where nothing is left) goes
  into the converter, then here.
- [ ] **The converter's folders after an item with no label** — recorded (2026-12-01), not started, in the
  converters: an `<organizations>` item with no `<label>` at all (the format allows one; Archi writes none) makes
  `ExchangeParser.parseFolders` read past the next `<item>` start, so the folders after it leave their parent — a
  folder *Inner* after such an item in *Business* comes out at the top, `{ns}folder/inner`. The import keeps it in
  *Business* (`business--inner`), so for such a file the two differ until the converter reads the label without
  consuming what follows it.
- [ ] **Rounded bends and line jumps** — recorded (2026-11-30), not started: display options for lines.
  `.agents/tasks/line-curves-and-jumps/`.
- [ ] **rdf2docs reads a route's stored ends as ends** — recorded (2026-11-30), not started, in rdf2docs: it docks
  every route from the nodes' centres, so an end placed on a cut corner gets a spur of a few pixels there.
- [ ] **core-vis: an end on the bounding box** — recorded (2026-11-30), not started, in meta: `arch-vis:points`
  says a route's ends lie on their nodes' outlines; one placed on the bounding box at a cut or rounded corner is
  not, strictly (Req 13.9 reads it as an end).
- [x] **A large model: validation after an edit, and the Properties tab** — recorded (2026-11-30), done the same
  day (Req 6.3, 6.4, 3.24; the kernel's KD-21, KD-22). See the change log.
- [x] **A selection on a large model** — recorded (2026-11-30), done the same day (key design decisions 64, 65, 67):
  16–24 ms a click with a model of 350 000 triples, from 120–160 ms. What remains is a few milliseconds: the
  context pad asking what may be appended, and the Properties tab reading the concept.
- [ ] **Uploaded files in a collaboration room** — recorded (2026-12-01), not started: a room's members do not have
  the files one of them uploaded, so a shared model that conforms to an uploaded metamodel opens without it for the
  others (known limitation 23).
- [ ] **The core's viewpoint rules on a large model** — recorded (2026-11-30), not started, in meta:
  `ViewElementConformanceShape` and `RelationshipEndpointConformanceShape` evaluate a `MINUS` over the whole model,
  about 0.7 s each at 350 000 triples whatever the nodes validated (known limitation 1).
- [ ] **A local recovery copy after a crash** — recorded (2026-12-02), not started: a renderer the system stops
  takes the changes not saved with it (Req 15.18). A copy kept as the model changes, in IndexedDB, offered when la-gram
  starts again. `.agents/tasks/large-model-footprint/` (LM-DD-7).
- [ ] **`CapabilityWithoutBehaviorRealizationShape` on a large model** — recorded (2026-12-03), not started, in
  meta: the slowest rule left, 2.5–4.3 s of a whole validation on the large models (its `FILTER NOT EXISTS` per
  capability), in 3.2 and in 4.0.

---

## Known limitations
- Validation on a large model (Req 6.3, 6.4): opening a model of 350 000 triples validates it whole, in the worker,
  in about 16 s. After an edit only what it can change is validated again, but the core's viewpoint rules take about
  0.7 s each whenever a view is among those nodes — an edit in a diagram, a relationship drawn — whatever else
  changed (queued, in meta).
- Memory on a large model (Task 23): importing an exchange file of 365 000 triples peaks the page's process at about
  3 GB while it is validated, 1.5 GB after; a TriG file of 527 000 triples, at 3.6 GB. The page keeps the model in
  script, and the validation worker keeps it in script for SHACL and in Oxigraph for the SPARQL-based rules; Oxigraph
  on the page holds it only once SPARQL asks. On Linux, a machine that runs out of memory stops the largest program,
  which may be la-gram's tab or window: the desktop app then says so (Req 15.18). It holds steady while editing.
- An exchange file's line ends (Req 13.8): placed once, on import or conversion. Once an element moves, the line
  is edited by la-gram's rules — a right-angled route stays right-angled, another route's end moves with its
  element — and not placed by the rule again. A model converted before `--emit-line-ends` keeps routes of bends
  alone, drawn from the elements' centres as before, until converted again.
- Narrow windows (Req 15.7, 15.13–15.15): in a window as narrow as a phone's, the panels' own content is not laid
  out for the width — the Properties tab's fields are cut off on the right — though the toolbar, the canvas toolbar
  and the tabs above them are (checked down to 320 px).
- The model tree's *Filter options* (Req 10.18–10.21): a property condition, or definitions and property values
  looked in, reads every concept's properties again after each change to the model, in one pass; on a model of
  many thousands of concepts an edit then takes longer while one is in force. *Show only* lists the types the
  model has: a type ticked whose last concept goes stays ticked, as a chip, until taken away there.
- The model tree draws every row it shows (Req 10.26): the filter now waits for typing to pause, but on a model of
  many thousands of concepts, a word of one or two letters still unfolds and draws most of the tree once applied.
- *Duplicate* in the tree (Req 10.27): one element at a time, never a relationship; the copy has none of the
  original's relationships, and the canvas's *Duplicate* (Req 3.22) still keeps names and definitions only.
- Placing from the tree (Req 10.28): *Add to current view* on an element the view shows selects it and asks
  nothing, though the view may not draw some of its relationships; dragging its row onto the diagram asks, and its
  right-click menu's *Draw relationships…* draws them (Req 10.29).
- *Draw relationships…* (Req 10.29): its dialog has no filter, so on the empty canvas of a large view every
  relationship the view leaves out is a tick box of its own, under its type; and the empty canvas's entry is shown
  whether or not there is anything to draw, which only choosing it finds out.
- No relationship from a concept to itself (Req 4.25): one a model already has — read from a file, say — is kept
  and drawn, and validation does not flag it.
- A relationship's multiplicity (Req 4.24) is drawn where it is computed to fall, not moved by hand, and is not
  kept clear of a name anchored at the same end (Req 3.15) or of another line's text.
- View references (Req 3.23): deleting a view is undone, with the references and the relationships that went with
  it, only while another diagram stays open. Deleting the open view opens another, whose undo history starts afresh
  (known limitation 3): the view and what went with it come back by restoring a checkpoint or a Git version (the
  History tab).
- The core notation (Req 2.16, 4.21, 3.23) is bundled from a linked-archi-meta checkout and not yet published on
  meta.linked.archi: la-gram loads the bundled copy in every asset mode (`remote-first` falls back to it), but
  `npm run sync-assets` from the published site fails on it until it is published. A reference whose view refines
  an element is not drawn inside the element's box on its own: nesting is the modeller's gesture, as for elements.

- A namespace move (Req 18.27–18.28): automatic checks and auto-commit do not follow a move made on the
  other side — *Pull from Git* does. Undo does not take a move back, made here or followed. Auto-commit is
  off for a moved model until turned on again: its setting is kept by model IRI. The local checkpoints of
  the History tab stay with the model's former IRI.
- Git synchronization is available outside shared rooms; unresolved conflicts and pending branch
  merges pause it. Regular checks need browser tab coordination and run while visible/online.
  Auto-commit is destination opt-in, requires durable local storage, and stays paused after uncertain
  writes until remote confirmation and an explicit Resume or manual Save. Recovery reads at most one
  file-history page; older or unprovable writes require manual reconciliation.

1. ~~**One placement per element per view.**~~ An element may be placed more than once since 2026-11-06 (Req 3.14), and a relationship drawn more than once; Exchange imports draw them so.
2. ~~**Visual groups and free-standing labels** are not drawn~~ — drawn since 2026-11-06 as figures (Req 3.13): groups, notes, and the core-vis shapes from the toolbar; an Exchange file's `Container` and `Label` import as a group and a note, and lines from them (since 2026-11-06) as lines standing for no relationship; `archimate2linkedarchi` writes them so since 2026-11-07 (core-vis 0.7).
3. **Store-led changes are not undoable** from the canvas (a collaborator's edit, an import, a model-level delete started from the tree for a concept not on the canvas). Property-panel edits are, while a view is open: the undo history belongs to the open view and is reset when another opens.
4. ~~**SPARQL constraints** only on a server (Phase 3).~~ They run in la-gram itself since 2026-11-06, with Oxigraph (Req 6.4), and in `la-gram-git check` (advisory there for now).
5. ~~**Published shape issue:** `ViewMustDeclareViewpointShape` in the ArchiMate viewpoint shapes puts `sh:severity sh:Warning` on the node shape; SHACL does not propagate it to the property shape, so a view without a viewpoint reports a Violation rather than a Warning. Fix belongs in `linked-archi-meta`.~~ Fixed upstream — the property shapes now declare their own `sh:severity` in both languages (`ViewMustDeclareViewpointShape` / `ViewpointCompletenessShape` in 3.2, `ViewDeclaresViewpointShape` / `ViewpointCompletenessShape` in 4.0), and both bundled copies are re-synced from `linked-archi-meta` (`assets/archimate3/archimate3.2-viewpoint-shapes.ttl`; `assets/archimate4/archimate4-viewpoint-shapes.ttl` on 2026-09-26). A view without a viewpoint reports a Warning. Every other bundled asset matches `linked-archi-meta`.
6. **Folders from an Exchange file** (Req 10.10, 13.10). The import writes a file's folders as the ArchiMate converter does, its odd choices too (key design decision 72): two folders of one name side by side are one, and a label with no letter a–z or digit adds nothing to the folder's IRI, so folders named in Cyrillic, Greek or CJK at one level are one (Queued next). An element the import leaves out — of a type the ontology does not define — is in no folder, where the converter lists it. After an item with no label at all, the converter moves the folders that follow out of their parent and the import does not (Queued next). A concept made here starts in no folder. *Recent* folders (Req 10.14) are remembered for the session only. Exported (Req 13.13), a folder lists only what is written, so imported again its positions close up where the element left out was, and two folders of one name are one list.
7. **A relationship's name on its line** (Req 4.17–4.18). Its box is fitted to the name as drawn, measured with the browser's text metrics since 2026-11-06 (in jsdom, the wrapping estimate). A moved name's kept bounds are the box when it was last placed: renamed, the name stays centred where it was, its width and height in the view not written again until it or its line moves. A tool that moves the line without writing the label node again leaves the name at its bounds. Emptying a name removes it in the language shown; a name in another language, or an `rdfs:label`, stays, and is drawn once the view is next reconciled with the store.
8. **Appearance** (Req 3.15–3.18): a placement in a font of its own is wrapped by that font's measured widths in a browser; in jsdom, and for la-gram's own font everywhere, by the 0.55em-a-character estimate. A relationship's name is laid out in its size but la-gram's font. The Figure tab offers what a notation declares — its own figure and its `arch-vis:alternativeStyle`s — and the generic icon and shape-only figures; ArchiMate's other figures for which meta declares no shape (a process's arrow, a node's 3D box beside its box) are not among them. The exchange format carries no gradient, icon colour or text placement (Archi keeps them in its own files), so an imported or converted diagram has none. A model converted before the converter's 1.3.0 has its colours as `rgba(r,g,b,100)` (`255` when the file gave no alpha); la-gram reads them as meant, and reconverting writes them as CSS colours. A picture linked by its address is not in a PNG export: the browser draws the exported SVG without fetching what it links to; one kept in the model as a `data:` URI is. The desktop app draws https and `data:` pictures only (its content security policy). A label expression is an element's placement's only: a relationship's line shows its name (for the presentation chosen) and a figure its text, as before, and the exchange format carries none, so an imported or converted model has none. A label shows as many lines as its box holds (an element's name, three at least, Req 22.14).
9. **The Graph tab's force layout** (Req 17.9–17.12). Collisions are circles round the boxes, so boxes side by side keep more room than they need. Laid out at once, a layout gets at most 1.5 s of steps, and a step runs whole: under the benchmark's 4× throttling a step outgrows a 12 ms slice from about 550 elements, and at the force limit the budget ends the layout early, with boxes that may touch — at 800 elements 129 steps, alpha 0.012; the longest task after the call 765 ms, one task (the frames' p95 was 17 ms; a slice is at most 12 ms plus a step). Above 800 elements Force draws rings, and depth 5 on a large model can get there: on the benchmark's largest model (500 000 triples) depth 5 is 239 elements, laid out at once, its longest task 112 ms; the graph model's largest tree, 3 000 elements, is drawn in rings, its longest task 5.1 s (the walk, `cy.add` and the rings layout in one task). Animation stops at 100 elements on that CPU, with little margin: the 100-element tree came to rest 2.7–3.5 s after its call, against the 3 s the limit allows. Where elements are dragged is not kept: a reload, or another middle element, lays the graph out again. The forces (Req 17.13) are a circle's: below a *Collision radius* of 1.0× boxes may come closer than at the default, and overlap (at 0.5× the circle, 33 px, is narrower than half a box, 60 px); and a *Link distance* below the collision diameter (133 px at 1.0×) brings linked boxes no closer than that (at 40 px, the example model's lines round "Web shop" are 133 px). The panel's shape is read when the graph changes; a drawing made in the same moment as the tab is shown (*Show relationship graph* from the right-click menu) is laid out for an even shape, before the pane has its size. Cytoscape.js's render loop keeps one frame callback a frame while the drawing exists, hidden tab included, as before.
10. **Packages that ship no licence file** (Req 15.9) — `oxigraph`, `clownface` and a few of the RDF/JS packages — are listed in `third-party-licences.txt` with the licence their `package.json` declares, their author and their source repository, not a licence text: there is none in the package to copy.
11. **Copy and paste** (Req 3.22): *Paste as copies*, *Paste as references*, *Duplicate* and the right-click menu's pastes paste what this window copied or pasted last — a page may not read the clipboard without asking; only Ctrl/⌘+V (and the desktop app's Edit › Paste) reads what another window copied. The desktop app's Edit menu has *Cut*, *Copy* and *Paste* only. A potential derivation the model does not state is not copied from the tree.
12. **Automatic layout** (Req 21). The layout runs in a worker, but its result is written and the diagram redrawn on the main thread: arranging 500 elements pauses the canvas 0.5 s, 2 000 elements 2.1 s (Apple M4 Pro, Chrome; four times that with the CPU throttled 4×). Above 2 000 elements, or after 10 s, the grid is used. A model opened with no geometry is laid out on its first diagram only, where every element is placed. Above 150 elements a layer no longer keeps the elements in their type and name order, and above 500 ELK spends less effort on crossings (Req 21.13), so a diagram of 151 elements is arranged differently from one of 150 with the same relationships. The bands are the manifest's: a language whose manifest names no `arch:diagramGroupOrder` (Basic) has none.
13. **What is proposed first** (Req 4.2): an order cannot lift a relationship the tables permit only by derivation above one they permit directly. So between two ArchiMate 4.0 events Composition comes first — 4.0 gives Triggering there only as derived — and between a path or a network and the elements it connects a derived Serving comes before the Association the figures draw. Where the closure sizes of two orders' classes decide and neither's classes are subclasses of the other's, the result is la-gram's, not core's rule.
14. **Arranging relationships** (Req 22.2) runs on the main thread, and above 500 elements *Arrange view* keeps ELK's routes (Req 21.1) — *Arrange relationships* routes them afterwards: 1 000 lines among 500 elements pause the canvas up to 1.8 s, 4 000 among 2 000 about 4.5 s, before the routes are written. In a narrow gap shared by several lines, the outer ones bend closer than 24 px to the elements beside it. A line between elements that overlap, or one of which holds the other, keeps its route; so does a line from a figure to a line. A kept line's diagonal segments — one drawn straight, centre to centre — are not weighed as crossings, and its end on a side is held as a straight line's is, whichever way it runs. Lines sharing a channel are spread only as far as the elements beside it leave room, so a crowded channel's lines may still run together. The lines on one side of an element are docked by their first turn: a line that first steps a few pixels one way, then turns the other, is placed by the step and may cross a line it could have docked beside.
15. **The split view** (Req 24). Dragging a palette entry or a tree row places it in the pane in use; dropped on the
    other pane, nothing is placed — the other pane is pressed first. A pane closed takes its history of views and its
    undo steps with it. Two panes on one large view draw it twice: twice the time to open it and the memory to hold it.
    Dragging an element from one pane into the other, more than two panes, and the split kept over a reload are
    queued (`.agents/tasks/split-view/`, *Later*).
16. **Fit to text** (Req 22.13). A box is fitted when asked, not when its name changes: renamed, it keeps its size
    until fitted again. In la-gram's own font names are wrapped by the 0.55em-a-character estimate (limitation 8), so
    a fitted box may be a little wider or taller than the drawn text needs. *Fit height to text* keeps the width, so a
    word longer than a line is broken in it; *Fit to text* or *Fit width to text* gives it room. A name under an icon
    or in a container's band has the lines it has (three, two): its height alone does not fit it, and fitting it says
    so.
17. **Suggested for ‹type›, values proposed** (Req 3.24–3.25). They are worked out when the concept is read, and read
    again after an edit or once writes to the store pause (250 ms), so a burst of writes — a collaborator's, an
    import — costs one reading. Counts are over the concept's kind (the kernel's KD-14): a type that a metamodel marks
    neither abstract (`arch:isAbstractClass`) nor places under one is counted over with its parent, so an extension's
    unmarked grouping class would widen the counts. A property proposes its 50 most used values, none when five or more
    concepts each have one of their own (the kernel's KD-16); below five, values that each identify a concept are still
    proposed, and above it a property whose values are mostly unique, with one shared, proposes them all. A number, a
    date or a choice proposes nothing.
18. **Several values** (Req 3.26). + and *+ Add a value* follow a shape's `sh:maxCount`, and leave out booleans and
    the dates la-gram keeps; a property no shape limits may be given more values than its vocabulary means it to
    have. A property's datatype comes from its shape or its range only (Req 3.27); one declared neither way, and
    with no value yet, is text.
19. **Custom properties** (Req 3.28, 3.35). A pair is not queried as a predicate: a SPARQL query reaches its value
    through `schema:additionalProperty`, `schema:name` and `schema:value`, unless it is converted to a property. An
    edited value, or a renamed pair, keeps the pair's IRI, which then no longer says what the pair says. Its value is
    plain text, also when it reads as an address. Converted across the model, every value is written as the selected
    concept's shape for the property says, though another type's shape may say otherwise; a value's datatype is
    checked by its lexical form only (`300` is taken as an `xsd:byte`), and a choice by its value or name, not by its
    meaning. A name typed for a new property is words only — letters, digits, `_`, `-` and spaces — run together
    (`SLA tier` → `m:SLATier`); any other name is typed as an IRI.
21. **Several selected** (Req 3.34). A differing value is typed — a link's address too — or chosen from its shape's
    values, not picked among the model's concepts; it is written as the add row writes text (English for
    documentation properties). Suggested properties, findings, and renaming or converting a property are each concept's,
    when it is selected alone. Only the canvas selects
    several: the model tree selects one.
20. **The Properties tab's findings** (Req 3.32) are the last validation run's: a value edited shows its finding gone
    once validation has run again, a second or so later on a large model. A finding about one of a property's several
    values shows under the first of them; only a custom property's are placed by their value (`sh:value`).
22. **The ArchiMate exchange export** (Req 13.12–13.16). What the format has no place for is left out and counted —
    elements and relationships of types ArchiMate 3.2 does not have and what draws or ends on them, shapes, catalogs
    and matrices, a viewpoint 3.2 does not have — or not written: a gradient, text alignment and position, a
    picture, a line's dash and its ends' symbols, a relationship's name moved along its line, a look for one
    presentation, a label expression, a concept's statements but its names, definitions and custom properties. A
    reference to a catalog or a matrix is written as a note with its text. Names and definitions in several
    languages are each written; a tool that keeps one name per concept takes one of them — la-gram writes English
    first. No export has been opened in Archi yet (Queued next).
23. **Uploaded files** (Req 1.15–1.18). They are kept in this browser only: a collaboration room's other members do
    not have them, so a model shared there that conforms to an uploaded metamodel opens without it for them (Queued
    next). A file is found by what it types only under the upload's own bases; a file that names nothing and types
    nothing under them is found by no IRI, and is used only in an upload without a manifest. A manifest's claim
    covers its whole base: a part published elsewhere on the same base is not fetched. An earlier upload stays in
    memory until reload after a later one stands for it, though it is no longer kept. Re-uploading files added
    without a manifest replaces each document's graph, but an ontology dropped from the new upload stays loaded
    until reload.
24. **The draft ArchiMate 4 exchange format** (Req 13.19–13.21), a test feature, listed in *Settings* and off by
    default, which follows the draft as it changes: a file written to one draft may not be read once the format is
    published. Profiles and type definitions are not imported, only counted; a connection's multiplicity labels are
    neither read nor written. The documentation site lists the module, its switch and its messages, not the draft
    format itself.
25. **A line's given ends** (Req 13.22): the converter does not read a connection's attachments yet, so a file that
    gives ends where its bends would give others, imported and converted, differs there (Queued next).
26. **A concept's specialization in the exchange export** (Req 13.13, 13.16, 13.21): the concept is written as its
    ArchiMate type and the specialization left out, counted — in 3.x, which has no place for one, and in the draft
    until its profiles are imported and exported (Queued next). A class a concept is also typed with that is not
    under its type, such as a profile that is no specialization, is left out without being counted.

---

## Change log

### 2026-12-09 — A concept of a specialization exported as its ArchiMate type

- **A concept of a class under one of the format's types** (Req 13.13, 13.16, 13.21; key design decision 97;
  `.agents/tasks/archimate4-exchange/profiles.md`, gap X1): the export read only a concept's own classes, so a
  concept of a subclass of an ArchiMate type, a custom metamodel's or the model's own (`ex:Microservice`, under
  Application Component), was left out of the file with its relationships, placements and lines, in 3.x and in the
  draft alike; one typed with both lost its specialization without a word. Now its type is the most specific of the
  format's types above its classes, read in every graph: a class under Contract is a Contract, not a Business
  Object; under ArchiMate 4's Composition, a Composition, not an Aggregation. The specialization is left out and
  counted for each concept written — *Left out: the specializations of 2 elements, written as their ArchiMate
  types.* — in the draft too, until its profiles are imported and exported together.
  *archimate-exporter.test, archimate4-exchange.test*
- Typecheck and the unit tests pass; the app and the documentation build. The browser suite was not run: nothing
  drawn or clicked changed.

### 2026-12-09 — The draft's module in the documentation; how profiles are held, decided

- **The module in the documentation** (Req 13.19): the Modules tab lists *ArchiMate 4 exchange (draft)*, off by
  default, what it does and what la-gram says with it off (`docs-site/guide/settings.md`); its id,
  `archimate4-exchange`, is with the others in `reference/configuration.md` (what `unavailable` shows) and
  `reference/url-parameters.md`; *Import ArchiMate exchange…* and *Export ArchiMate exchange…* say what each does
  with it on and off, and the export's message for an ArchiMate 4 model, which the module changed
  (`guide/files.md`). The draft format itself is not described. Decision confirmed on 2026-12-09.
- **Profiles and specializations, decided** (`.agents/tasks/archimate4-exchange/profiles.md`, *Decisions*): a
  specialization is a subclass of its type (meta's AM-DD-2); a profile that is not one is a mixin class the concept
  is also typed with, the types it may be assigned to a shape; a model's own profiles are in the model's own graph,
  unless a custom metamodel the model conforms to declares them; a specialization's descriptor is based on its
  parent's (`arch-vis:basedOn` widened to descriptors, in meta). In the draft's XML a specialization is a profile,
  `specialization="true"`. Nothing built yet: meta, then the kernel, then la-gram. Recorded beside it: a concept of a
  subclass is left out of the exchange export today (Queued next; known limitation 26).
- The documentation builds.

### 2026-12-09 — The draft's module listed again, off

- **Listed in *Settings*, off by default** (Req 13.19; key design decision 95), as the maintainer asked: the module
  is offered everywhere again, unticked, and the messages say how to switch it on. The way to offer a module only
  where asked for (`offered: false`, `?<id>=on`) is gone. A deployment that makes it `unavailable` still shows
  nothing of the draft. *exchange-archimate4.test, workbench.test, workbench.spec*
- **Profiles and specializations, explored with what Linked.Archi has** (`.agents/tasks/archimate4-exchange/profiles.md`,
  rewritten): meta's AM-DD-2 already makes a specialization a subclass of its type, so the proposal recorded earlier the
  same day (a profile a resource of the model, with terms of its own in core) is withdrawn. A profile that is not a
  specialization would be a class the concept is also typed with, its attributes properties with a shape; a
  specialization's look a descriptor of its own, its stereotype a label expression, `«{type}»`, for each presentation
  context. Gaps recorded: a subclass's descriptor replaces its parent's; the export leaves out a concept typed with a
  subclass only. Awaiting decision; nothing changed in meta, the kernel or la-gram's code.
- Typecheck, the unit tests and the browser tests pass.

### 2026-12-09 — The draft's module shown only where asked for; an influence's strength and a line's ends in 3.x

- **Nothing of the draft where it is not asked for** (Req 13.12, 13.19; key design decision 95): *ArchiMate 4 exchange
  (draft)* was listed in *File › Settings… › Modules* for everyone, and an ArchiMate 4 model's greyed-out export named
  it. A module can now be one not offered unless asked for (`offered: false`, `modules.ts`): listed where the
  deployment names it, where the address has `?archimate4-exchange=on` — which switches it on, kept as a choice in
  *Settings* is — or where a choice is kept on this machine. Not offered, an ArchiMate 4 model's export is greyed out
  as before (*Only an ArchiMate 3.2 model can be exported in the exchange format.*) and a draft file is refused with
  *This version of the ArchiMate exchange format cannot be imported.* *modules.test, exchange-archimate4.test,
  workbench.test, workbench.spec*
- **An influence's strength and a line's given ends from a 3.x file** (Req 13.22; key design decision 96;
  `.agents/tasks/archimate-exchange/`, AX-21, AX-22): 3.1 has both, and the import read them from draft files only. A
  relationship's `modifier` is `am:influenceStrength`, as the converter writes it; a connection's `sourceAttachment`
  and `targetAttachment` are its route's ends, in place of those worked out. The export writes them back — an end
  only where its bends do not give it, so that a file whose ends were worked out on import exports as before, and one
  that gave its own reads back the same. A 3.x export counts the multiplicities it leaves out.
  *archimate-exchange-roundtrip.test, archimate4-exchange.test*
- **Profiles and specializations**: proposed for core in `.agents/tasks/archimate4-exchange/profiles.md` — a profile
  a resource of the model assigned to a concept, which keeps its type — awaiting decision.
- Typecheck, the unit tests and the browser tests pass.

### 2026-12-09 — The draft ArchiMate 4 exchange format, a test feature

- **Import and export in the draft format** (Req 13.19–13.21; key design decision 95;
  `.agents/tasks/archimate4-exchange/`): an ArchiMate 4 model can be exported, and a file of the draft ArchiMate 4
  exchange format imported as an ArchiMate 4 model, by the 3.x import and export, each now given a version
  (`exchange-versions.ts`): its namespace, the ontology, metamodel and viewpoints it maps to, its element types in its
  order, and whether it holds what the draft adds. The draft is work in progress, so this is a module,
  *ArchiMate 4 exchange (draft)*, off by default; off, a draft file is refused and an ArchiMate 4 model's export is
  greyed out, each saying how to switch it on (Req 13.12). A 3.x file and an ArchiMate 3.2 model's export are as
  before. *exchange-archimate4.test, workbench.test, workbench.spec*
- **What the draft adds** (Req 13.20–13.21), read from a draft file only and written back: a relationship's
  multiplicities, an influence's strength, an element drawn as its icon, text alignment, where a relationship's name
  was moved to, and a line's ends where the file gives them; ArchiMate 4's viewpoints by name (*Process
  Cooperation*). A multiplicity of no form the format takes is left out and counted. Profiles and type definitions
  are not imported: the import warns how many profiles it skipped. A made-up model of every ArchiMate 4 element type
  (`fixtures/archimate4-roundtrip.xml`) is imported, exported, imported again with the same triples, and exported
  again as the same file. *archimate4-exchange.test, archimate-exporter.test*
- Typecheck, the unit tests and the browser tests pass.

### 2026-12-07 — Lines highlighted along themselves

- **A band along the line** (Req 11.14; key design decision 94): a selected line showed only its handles, and a
  hovered or marked one lit up the box around it — on a diagonal or bent line, the diagram beside it. A line's
  outline is now a path through its waypoints (`line-outline.ts`), shown as a band: light when hovered, blue under the
  handles when selected, and in each marker's colour — another line of a relationship selected, a search match, the
  other pane's selection, a collaborator's. An export still leaves it out. *view-canvas.test, workbench.spec*
- **Lines drawn red, and blue, again**: the rules colouring a line with a validation finding and another line of a
  relationship selected named a `path`; the renderer draws a line as a `polyline` (`.la-connection`), so neither
  showed. They name it now; *workbench.spec* checks the blue one.
- Typecheck, the unit tests and the browser tests pass.

### 2026-12-07 — The other placements of what is selected, outlined

- **Outlined, not selected** (Req 3.14; key design decision 93): clicking one placement of an element placed more
  than once selected that one alone and showed nothing of the others. They are now outlined — solid, in the
  selection's blue, lightly tinted — and stay unselected, so moving, resizing and deleting still act on the one
  clicked; a view's other references the same, a relationship's other lines drawn in blue. The outline follows the
  selection, and a placement made or taken away by an edit, an undo or a collaborator (`markSameConcept`,
  `la-same-concept`). An export shows none of it. *view-canvas.test, workbench.spec*
- The guide's *Placed twice* said a click selected every placement, which la-gram did not do: it now says what a
  click selects and what is outlined, and that *Select on canvas* in the tree selects every placement.
- Typecheck, the unit tests and the browser tests pass.

### 2026-12-07 — Draw relationships later, those chosen; Match to the smallest or the median

- **Draw relationships…** (Req 10.29, 10.28, 11.9; key design decision 91): relationships declined when an element
  was placed from the tree could be drawn again only one at a time, from *Append*'s *Existing relationships* tab. The
  right-click menu of an element or a view reference — while the view does not draw some of its relationships with
  what it shows — of several selected, and of the empty canvas, for the whole view, now has *Draw relationships…*:
  a dialog of what the view does not draw, the same walk the drop question makes (`undrawnAt`), as the view is now,
  under their types, each ticked at first with *All* and *None* for a type; *Draw* draws those ticked as one undoable
  step and says how many, and how many it left (one ending on a relationship left out). The drop question, answered
  as before, names it under its list. *view-canvas.test, workbench.test, workbench.spec*
- **Match to** (Req 22.15, 22.1, 22.8; key design decision 92): ▾ beside *Match size* picks what *Match width*,
  *Match height* and *Match size* match to — *To the largest*, as at first, *To the smallest* or *To the median* —
  the reference *Sizes…* sets, remembered per browser and named in the buttons' tooltips. A pick resizes nothing,
  since the three buttons share it, and la-gram says what they match to now. Folded into the menu beside *Arrange
  view*, the three follow *Match size*. *canvas-toolbar.test, workbench.test, workbench.spec*
- The documentation's canvas guide has *Draw them later* and the *Match to* menu; *Stored data* says when the match
  reference is written.
- *workbench.spec*'s connect from an element to another placement of it found the second placement by the node IRI
  `addElementToView` returned, but the canvas keys the first by node IRI by the element's IRI (0.6.0), so it failed
  whenever the second node's IRI sorted first — on a copy of `HEAD` too. It now connects from the placement above to
  the one below, by where they are.
- Typecheck, the unit tests and the browser tests pass.

### 2026-12-06 — la-gram-git 0.1.2 released, and the docs' examples take it

- **Released** by its tag: on npm as `latest`, staged by trusted publishing and approved there, with provenance
  (`sha512-oeoUGSAq…`); the image `ghcr.io/linked-archi/la-gram-git` as `0.1.2`, `0` and `latest`, each for
  `linux/amd64` and `linux/arm64`. The image, pulled anonymously, says `0.1.2` on Node.js 22. Installed from npm
  on Node.js 20, which its `engines` still allow (the kernel `0.1.8` it is built on asks for 22, but is bundled,
  not installed), `check` finds the smoke model well and `merge` takes the other side's change; the workflow
  tests on 22 only.
- **The docs' examples of a published version take 0.1.2**, on the kernel la-gram 0.6.0 is on: *Container
  image*'s tags; la-gram-git's README, its tags and the commands that copy the image (npm shows the README with
  the next release); *la-gram-git in CI*'s pinned version and the Gitaly guide's install, which had named 0.1.0.
  Console transcripts — the `--version` examples, *Developing la-gram*'s image build — keep the version they were
  recorded with.

### 2026-12-06 — la-gram-git 0.1.2

- **The command line on kernel `0.1.8`**, where 0.1.1 was built on `0.1.5`; its own code (`src/cli/`) is unchanged.
  It brings Oxigraph 0.5.13 in place of 0.5.11, which corrupted its memory now and then under heavy use (kernel
  `0.1.6`; the package's `oxigraph` range is `^0.5.13`), and the bundled metamodels as meta.linked.archi published
  them on 2026-12-04, core-vis 0.11 and its shapes among them (kernel `0.1.7`), which `check` validates a model's
  style sets and the styles based on them against.
- **Checked as the workflow checks it**: typecheck and the 2,427 unit tests; built (`build:cli`), packed and
  installed, `la-gram-git --version` says `0.1.2`, and `la-gram-git check` finds the smoke model and the
  documentation's example well. Released by its own tag, `la-gram-git-v0.1.2`, in the environment `la-gram-git`.

### 2026-12-06 — la-gram 0.6.0 released

- **Released** by its tag, `la-gram-v0.6.0`, on the version `release-0.6.0` set (#10): the workflow's run passed,
  `release` and `embedded-npm` approved in the environment `production`. The GitHub Release *la-gram 0.6.0* has the
  five desktop apps (macOS on Apple silicon and Intel, Windows x64, Linux x64 and arm64), the web app with its
  documentation (`la-gram-web-0.6.0.tar.gz`), their sums (`SHA256SUMS.txt`) and the build record.
- **Installed by app.linked.archi**, by itself: the version's page, <https://app.linked.archi/la-gram/v0.6.0>, is
  served, and `downloads/` has the five desktop apps under names without the version, each with the sum the
  Release gives.
- **Its two packages, released with it for the first time**: `@linked.archi/la-gram-canvas` and
  `@linked.archi/la-gram-session` `0.6.0`, staged by trusted publishing and approved on npm, `latest` for both, with
  provenance (`sha512-n7tJc2Ho…`, `sha512-Bkcz38sK…`); each asks for the kernel `0.1.8` as its peer. The workspace
  installs both from npm at that version.
- **Released without** an export opened in Archi, by hand, which stays queued (*Queued next*). What 0.6.0 adds is
  in the entries below, back to la-gram 0.5.0 (2026-12-01).

### 2026-12-05 — Kernel 0.1.8

- **The kernel `0.1.8`**, from npm, its exact version in `package.json`, as both packages' peer and in the lockfile
  (`sha512-0rNwdCEX…`). *kernel-package.test*
- **A presentation switch reads the metamodels once** (the kernel's KD-34): the palette reads the copy of the
  metamodel graphs the store keeps until one of them is written to, where each switch copied them all again,
  about 0.4 s of a palette's 0.56 s on ArchiSurance's metamodels.
- **An element placed twice keeps its IRI on the placement first by node IRI** (the kernel reads a view in IRI
  order, linked-archi-meta's DD-45), whichever store holds the view; the test expected the placement added first
  and failed about half the time on `0.1.8`. Design, *An element placed more than once*. *view-canvas.test*
- **An uploaded file found by the document its name is in** (Req 3.15; the kernel's KReq 3.6): a manifest naming a
  part by an individual in it — `arch:presentationContextScheme acme:AcmeContexts` — finds the file that names
  that scheme, under `https://meta.linked.archi/` too, where only what a file says it is counts. The guide's
  *Metamodels* lists the lookup's four levels.

### 2026-12-05 — The packages for other apps, released with la-gram on npm

- **la-gram's version** (Req 15.19, key design decision 90; the platform's PD-19): `la-gram-canvas` and
  `la-gram-session` carry it, webpack writing `package.json`'s into each manifest, which leaves it out; each names
  la-gram's repository, where npm's provenance looks for it. They had been packed by hand at `0.1.0` and copied
  into the workspace as archives, rebuilt under that version after each change. *embedded-packages.test*
- **Built and installed on every run**: the workflow's `embedded` job, but on la-gram-git's tag, builds and packs
  both, installs them into an empty project beside the kernel la-gram pins, from npm, which refuses a peer that
  is not the kernel's version, and checks each one's version, licence, notice and entry. *pull-deploy.test*
- **Staged on la-gram's tag**: `embedded-npm` stages the two files on npm — trusted publishing, provenance, a
  pre-release under `next`, never for the alpha — in the environment `production`, after the same jobs as
  `release`, so one review in GitHub admits both; `release` now waits for `embedded`. Each version is public once
  approved on npm. No token: each package is created on npm before its first release, by staging the alpha's
  file by hand (queued, with la-gram 0.6.0). *pull-deploy.test*
- `RELEASING.md` (*The packages on npm*, the first release, each release's approvals), `DEVELOPING.md` and the
  README say so.
- Typecheck and the unit tests pass; the job's steps, run by hand, install `0.6.0-alpha` of both beside kernel
  `0.1.7`, and npm refuses them beside `0.1.6`.

### 2026-12-04 — Placed again, asked about every relationship with what the view shows

- **Placed again, drawn or not** (Req 10.28, 3.14, key design decision 87): an element the view shows already,
  dragged in again from the tree, asks about its relationships with what the view shows whether its other
  placements draw them or not — *"‹name›" has 1 relationship with what this view shows. Draw it to this placement
  too?* — and draws them to the placement just made, a relationship drawn already once more. It asked first only of
  those the view did not draw, so with every line drawn it asked nothing. Left out: one drawn to the new placement
  already, and one with the element it is dropped inside, which the nesting shows. *view-canvas.test,
  workbench.spec*
- Typecheck, the unit tests and the browser tests pass.

### 2026-12-04 — Kernel `0.1.7`

- la-gram takes `@linked.archi/kernel` `0.1.7`, the release with the shared styles and core-vis 0.11, pinned exactly
  in `package.json`, the packages' peers and the lockfile (`DEVELOPING.md` › *Updating the snapshot*). It bundles
  the assets as meta.linked.archi publishes them.
- A clean install, typecheck, 2,420 unit tests (*kernel-package.test* among them), the build and 124 browser and
  Electron tests pass.

### 2026-12-04 — Merge verification for `next-alpha-0.6.0`

- Resolved the merge of local `6bc4d9e` with upstream `62e21b6`. Kept the incoming colour and shared styles
  requirements (Req 3.37–3.41), the incoming change log, and the local video output ignore rule.
- A clean install resolves kernel `0.1.6` from the lockfile. Typecheck and the web build fail on styles APIs
  such as `drawnLook` and `style-sets.js`. The unit run had 1,744 passes and 7 failed tests, with 22 failing files
  including suites that could not load. The strict documentation build passed.
- In a temporary checkout with kernel `0.1.7` packed from `d7a4b55`, typecheck and the web, Electron, CLI and
  strict documentation builds passed. All 124 browser and Electron tests passed. The unit run had 2,419 passes,
  with only the exact-pin test failing because the temporary install uses `0.1.7` and the lockfile names `0.1.6`.
- A clean build needs the kernel release and the matching pins tracked in the
  [shared styles task](../../tasks/shared-styles/README.md).

### 2026-12-04 — Placing again asks; one menu for a connect between two already related; no relationship to itself

The maintainer's review of *placing asks* and *reuse after a type pick* (two entries below): dragging an element
from the tree did not seem to ask; a connect between two related elements offered *Use the existing / New* alone,
without the types; and a relationship from an element to itself should not be possible. In la-gram only, on the
kernel's `0.1.7` archive unchanged.

- **Placing again asks** (Req 10.28, 3.14, key design decision 87): a first placement asked already — dropped into
  a new view, put back after Delete, with *Add to current view*, answered late — but a further placement of an
  element the view shows, its relationships to what the view shows not drawn, asked nothing. It asks now, of what
  the view does not show (no line, no nesting), *… that is not drawn. Draw it to this placement?*, and draws them
  to the placement just made. *view-canvas.test, workbench.spec*
- **One menu for a connect between two the model relates** (Req 4.20, 4.2, 4.3, key design decision 88): with no
  type chosen — the pad's *Connect*, the toolbar's — nothing is drawn, and *The model already relates these two*
  lists what the model has between them, either way, under *In the model*, then every type the pair permits under
  *New: ‹source› → ‹target›*; a type picked there that the model has asks *Use the existing / New*. Between two it
  relates by nothing, the best-ranked is drawn with *Change relationship type* open, as before; key design decision
  81 now serves a relationship made meanwhile. `RdfReuseCheck` says whether the type was chosen
  (`RDF_TYPE_CHOSEN_HINT`). *view-canvas.test, workbench.spec*
- **No relationship from a concept to itself** (Req 4.25, key design decision 89): from a placement to itself,
  to another placement of its element, or between two references to one view — refused by the rules for a line
  and a moved end, and by `RdfModeling.connect` for every caller; said when let go on another placement; no
  *Connect these two…* for two placements of one element; no nesting offer inside another placement of itself.
  One a model has is kept. *rdf-rule-provider.test, view-canvas.test, workbench.spec*
- **Tests**: 2,419 unit tests pass; *kernel-package.test* fails as before (the `0.1.6` pin against the `0.1.7`
  archive). Browser suite: 119 pass; *git-merge.spec*'s *automatic conflicts…* fails as before, and *the name, the
  icon and la-gram's menu* failed once on the About dialog's icon not loaded yet, and passes run again.
- **Docs**: *The canvas* — *Its relationships*, *Connecting*, *Connect these two*, *Nesting*, *Reuse a
  relationship*, with a screenshot of the menu (`guide/canvas/connect-existing-or-new.png`); `DEVELOPING.md`'s
  list of screenshots.

### 2026-12-04 — Styles complete for each presentation, managed in File › Settings… › Styles

The maintainer's review of the first version below: changing, renaming and deleting a style belong in Settings,
with a link from the Style row, and a style should be complete for each presentation — the element's own look
too, reusing the styles. On linked-archi-meta's branch, changed (a named style's look for a presentation, a style
of its set based on it; a concept's looks drawn only through its saved look) and the kernel's `0.1.7`, repacked
(`basedOnContextLooks`, `detachedLooks`, `styleSetsEditChange`).

- **A style per presentation** (Req 3.38, 3.39, key design decision 83): a named style has a look for every
  presentation and, where an audience sees it otherwise, one for that presentation; what is based on it is drawn,
  for a presentation, with its look there first. The Style row's pick takes away what the style gives in the
  scope. *workbench.test, view-canvas.test, workbench.spec*; the kernel's *style-sets.test, appearance.test*
- **File › Settings… › Styles** (Req 3.39, 19.5, key design decision 86): the model's sets, a grid of looks — a
  row a style, a column a presentation — a look opened with the Appearance tab's fields (`look-fields.ts`, the
  tab's own, moved out of the panel), styles and sets made, renamed and deleted, *Apply* one undoable step. The
  Style row keeps *Save as style…*, *Detach* and *Save as ‹name›’s look*, and links there with *Manage styles…*;
  *Update*, *Rename…* and *Delete…* are gone from it. The Settings dialog takes the editor as a `custom` field.
  *style-sets-editor.test, dialogs.test, workbench.test, git-module.test, workbench.spec*
- **An element's own look is a style of its own** (Req 3.40, key design decision 84): *‹name›’s look* at the foot
  of the Appearance tab, a preview a presentation, opened with the same fields; drawn only on its placements given
  it, for a presentation its look there first — a look for one presentation was drawn wherever the element was
  shown; *Delete ‹name›’s look…* after asking. *workbench.test, workbench.spec*
- **Detached in every presentation** (Req 3.39–3.41, key design decision 85): a style or a look deleted, *Detach*,
  and a paste into another model write what the base gave on each presentation's style. *workbench.test*; the
  kernel's *clipboard.test, concept-styles.test, style-sets.test*
- **Tests**: 2,407 unit tests pass; *kernel-package.test* fails as before (the `0.1.6` pin against the `0.1.7`
  archive). The browser suite passes, 119 tests, but *git-merge.spec*'s *automatic conflicts…*, as below.
- **Docs**: *Appearance* (*Styles*, *An element's own look*, *Per presentation*), *Settings* (*Styles tab*, with
  its screenshot), *Properties*, *Copy and paste*, *File formats* (the style terms); the Appearance tab's screenshot.

### 2026-12-04 — Named styles to share; an element's own look

Asked for with the colour codes: a standard set of styles, shared, and a colour of its own for one element — the
maintainer's booking system, drawn blue as an application component, keeping another colour that its placements
take when asked, and the same per presentation as names and pictures are. On linked-archi-meta's core-vis 0.11
(DD-47; branch `core-vis-0.11-styles`) and kernel `0.1.7` (KReq 4.16, KD-33), installed from its packed archive
until it is published.

- **Named styles** (Req 3.38–3.39, key design decision 83): the Appearance tab's Style row picks a named style of
  the model's style sets — the selected's style based on it, drawn with its values where it sets none, following
  it — or none; *Save as style…* makes the look shown one, in a set asked for; *Update “‹name›”*, *Rename…*,
  *Delete…* (what is based on it keeps its look), *Detach*. The fields fall back to the style's values.
  *workbench.test, view-canvas.test, workbench.spec*
- **An element's own look** (Req 3.40, key design decision 84): *Save as ‹name›’s look* keeps the look shown as
  the element's — or a relationship's — own; its other placements are drawn as its type until given *‹name›’s look*
  from the Style list. *Looks by presentation*, at the foot of the Appearance tab — which an element or a
  relationship picked in the tree has too, with the fold alone — gives its own fill, line and font colour for every
  presentation and for each, the latter drawn wherever it is shown there. Its look is no property: neither the
  information tab nor the Properties tab lists `arch-vis:conceptStyle`, nor a model's `arch-vis:usesStyleSet`. Both
  as the maintainer asked after trying the first version, which had the fold in the information tab and listed the
  look among the properties. *workbench.test, property-panel.test*
- **Copies, paste, the painter and the exchange file** (Req 3.41, key design decision 85): kept based on the style
  where the target may be — the kernel detaches otherwise — and the exchange file written with the looks as drawn,
  a line without a fill. *archimate-exporter.test*; the kernel's *clipboard.test*
- **Tests**: 2,402 unit tests pass; the one that fails, *kernel-package.test*, checks the kernel pinned at `0.1.6`
  against the `0.1.7` archive installed with `--no-save`, and passes once `0.1.7` is published and pinned. The
  browser suite passes but for *git-merge.spec*'s *automatic conflicts leave the active tab alone…*, which fails
  the same at `b85289f` with kernel `0.1.6`: not this change.
- **Docs**: *Appearance* (*Styles*, *An element's own look*); *Properties* (the tabs of a tree pick).

### 2026-12-04 — The tree's filter waits; Duplicate into folders and for elements; placing asks; reuse after a type pick; colour codes

Asked for together, all in la-gram, on kernel `0.1.6` unchanged.

- **The filter waits for typing to pause** (Req 10.26, key design decision 82): a large model's tree was filtered
  and drawn again for every letter typed. 0.3 s after the last key, Enter at once, an emptied box and the words
  set from outside at once. *model-explorer.test, workbench.spec*
- **Duplicate into the folder** (Req 10.27): a view's copy — from the tree or the canvas's *Duplicate view* — is
  filed in the folder the view is in, in the same change, and revealed; a view made in a folder of the tree is
  revealed there too, as Req 10.22 said it was. *workbench.test, workbench.spec*
- **Duplicate an element in the tree** (Req 10.27, key design decision 79): another of its types, " (copy)" after
  each of its names, with its definitions, properties, custom properties, and names and pictures for each
  presentation; not its views, folder membership (filed as the original is), relationships, provenance or
  identifiers. In no view, selected, one undoable step. *element-duplicate.test, model-explorer.test,
  workbench.test, workbench.spec*
- **Placing from the tree asks before drawing** (Req 10.28, key design decision 80): an element dragged from the
  tree or added with *Add to current view*, and a view's reference made from it, with relationships to what the view
  shows, asks *Draw relationships* — *Draw all N* or *Draw none* — once placed; the lines join the placement's undo
  step. *Append*'s *Existing relationships* draws as before. `Dialogs.confirm` takes a `cancelLabel`.
  *view-canvas.test, workbench.spec*
- **Reuse after a type pick** (Req 4.20, key design decision 81): a type picked in the menu a connect's drawing
  opens — the pad's *Connect* arrow — which the model already relates the two by, asks as a line drawn of that type
  does; *Use the existing* takes the new line's place, one step. Before, only the type drawn first was checked.
  *view-canvas.test, workbench.spec*
- **A colour by its code** (Req 3.37): after each colour's swatch in the Appearance tab, its code — typed with
  Enter, or pasted, set at once: hex with or without `#`, short or long, with an opacity or keeping it, `rgb()`,
  `rgba()`; anything else marks the box. *property-panel.test, workbench.test, workbench.spec*
- **Not done here**: a standard set of styles and a default colour for some elements, asked for with the colour
  codes, waited for the maintainer's choice of design — made the same day, in the entry above.
- **Docs**: *Model tree and folders* (*Filter*, *Menus*, *Duplicate*), *Drawing on the canvas* (*Its
  relationships*, *Reuse a relationship*), *Models and views* (*Duplicate a view*), *Appearance* (*Colours*).

### 2026-12-03 — Large models: a lost window said, the import in a task of its own, Oxigraph 0.5.13

Task 23, after the entry below. On kernel `0.1.6`, pinned exactly with the lockfile and the packages' peers, and
`oxigraph` `^0.5.13` in la-gram and la-gram-git; the kernel packed, not yet published.

- **The desktop app says when its window's renderer goes** (Req 15.18, key design decision 76). *la-gram stopped*
  says why — on Linux, a renderer the system stopped is said to be what it does when memory runs out — that changes
  not saved are lost and History checkpoints are kept, with *Reload* (no model reopened) and *Close*. A window still
  unresponsive 20 s after Electron says so gets *Wait* and *Reload*. *renderer-gone.test*, *electron.spec* (the
  renderer killed with `SIGKILL`, as the system does).
- **The import in a task of its own** (Req 13.18): loading ArchiMate 3.2 ends with the palette and the panels made
  again, about a second, and in the same task as the import it held the page 5.5 s at once. Now 3.1 s.
  *exchange-import-store.test*.
- **The kernel** (KD-31): Oxigraph 0.5.13, where 0.5.11 corrupted its memory now and then under heavy use — a
  segmentation fault in Node, a crashed renderer in Chrome while validating a generated 300 000-triple model; and the
  terms of a write checked once (0.75 s of the import).
- **meta**: ArchiMate 4.0's `TechnologyServingBusinessDirectlyShape`, found at 20 s by the kernel's new budget test,
  now 0.2 s.
- **The benchmark** (`DEVELOPING.md` › `npm run bench`): exchange files, imported; `--nesting`; the longest hold of
  the UI thread, the worker's timing with its slowest rules, the renderer's peak memory. *bench-model.test* (nesting).
- **Measured in Chrome**: the large exchange file's import holds the page 3.1 s at most, its 3 013 findings come
  after 23 s, validated in 15 s (SHACL 8.7 s, the rules 5.9 s); the renderer peaks at 3.0 GB, where 2.6 GB was the
  target. Part F's spike — SHACL over the worker's Oxigraph copy, to drop its n3 copy — took more than 40 times as
  long, and was not taken.
- **Measured in the desktop app**: the client's TriG opens in 2.1 s, its findings after 24 s, the renderer at
  3.4 GB at most; the large exchange file imports in 5.2 s, its findings after 23 s, at 2.5–2.8 GB.
- **Validation, a module** (Req 6.16, key design decision 77). *File › Settings… › Modules › Validation*, on unless
  switched off, `?validation=off`, and a deployment's `modules.validation`. Off, nothing is copied, kept or run for
  validation — no worker — and the Validation tab says so, with *Switch on*; the model checks still run on request.
  The client's TriG in Chrome: the renderer at 1.7 GB at most and 0.75 GB afterwards, against 3.5–3.7 GB and
  1.9–2.3 GB with validation on. *create-app.test, modules.test, mount-ui.test, validation-panel.test, workbench.spec*
- **A large model, not validated by itself** (Req 6.17, key design decision 78). Past *Settings › Validation › Validate
  by itself, models up to* — 200 000 triples by default — a model that opens, is imported or grows past it is not
  validated, none of it copied for validation; the Validation tab says how large it is, with *Validate anyway* (until
  another model opens) and *Limit…*, and a note says it once. The client's TriG then opens as with validation off.
  *create-app.test, mount-ui.test, validation-panel.test, workbench.spec*
- **Docs**: *Settings* (*Modules tab*, *Validation tab*), *Validation* (*Switching validation off*, *A large model,
  not validated by itself*), *Configuration* (`modules`), *URL parameters* (`<module-id>=off`), *Troubleshooting*
  (*A large model closes the tab or the window*).
- **Design**: the store's section and *Off the UI thread* describe the kernel as it is now.

### 2026-12-02 — Large models: faster rules, Oxigraph for SPARQL alone, the import as one change

Before this, a 527 000-triple model opened in the desktop app held the renderer at 4.8 GiB, with its findings 51 s
after opening. A 365 000-triple exchange import held the page for 12 s. On Linux, a machine short of memory killed
that renderer. The work, its numbers and what is left are in `.agents/tasks/large-model-footprint/`. Tried on the
kernel packed from its checkout, not yet released.

- **meta**, not yet on meta.linked.archi.
  - core-vis-shapes 0.6.1's `NestedNodeShape` joins inside each branch; it took 112 s.
  - The two `SinglePointOfFailureShape`s count the providers; they took up to 11 s.
  - The SPARQL-based rules went from 111 s to 12 s, with the same findings.
  - ArchiMate 4.0's `TechnologyServingBusinessDirectlyShape` tests the served element in a `FILTER EXISTS`; it took
    20 s on a generated model. This one is not yet committed.
- **The kernel** (KD-28, KD-29, KD-30).
  - Oxigraph is given the model when SPARQL asks, in one native load.
  - A whole-model change is applied in the validation worker as a reload, its Oxigraph copy built natively.
  - The validation's timing names the SPARQL-based rules that took 500 ms or more.
  - A timing test runs each bundled SPARQL-based rule on 300 000 generated triples with nested nodes and fails over
    10 s. It fails on `0.1.5`'s assets. It also found ArchiMate 4.0's `TechnologyServingBusinessDirectlyShape` at
    20 s, which meta rewrote (0.2 s).
- **la-gram.**
  - The exchange import is one change, in bulk (key design decision 75) — *exchange-import-store.test*.
  - The console note of a slow validation names its slowest rules — *create-app.test*.
  - `npm run bench:model -- --nesting <share>` draws that share of each view's nodes inside a container, as the
    kernel's copy of the script does — *bench-model.test*.
- **Measured in the desktop app.**
  - The TriG model: renderer peak 4.8 → 3.4–3.7 GiB, findings 51 → 27 s, the UI held at most 2.1 s.
  - The exchange import: the UI held 12 → 5 s, findings 43 → 27 s.

### 2026-12-02 — Shared project notes

- Give asset loading (Req 1.19) and the Suggested properties module (Req 3.36) distinct IDs in the
  requirements, design, code references and tests. The specification records the kernel's bundled
  assets and the checklist marks ArchiMate folder import complete.
- Keep unresolved work in the backlog, including taxonomy review and the graph-to-SPARQL check.
  Correct the troubleshooting guide's Git collaboration limits.

### 2026-12-02 — la-gram-git 0.1.1 and its image

- la-gram-git 0.1.1, released on 2026-12-01, is the first release through the workflow: staged on npm by
  trusted publishing, approved there, with provenance; and the first image, `ghcr.io/linked-archi/la-gram-git` —
  `0.1.1`, `0` and `latest`, each for `linux/amd64` and `linux/arm64` — made public once the organization allowed
  public packages (*Settings › Packages*, *Package Creation*), and pulled anonymously.
- The docs say so: the home page's la-gram-git row names the image; *Container image* takes 0.1.1 for its
  example tags and says 0.1.0 is on npm only; la-gram-git's README pulls and copies `0.1.1`, 0.1.0 having no
  image (npm shows the README with the next release); `RELEASING.md` records the first releases and how the
  image was made public.

### 2026-12-01 — la-gram-git staged on npm, approved there

- The workflow's `npm` job stages la-gram-git (`npm stage publish`, the same packed file, `--access public`,
  the dist-tag, `--provenance`) instead of publishing it: the version is public once a maintainer approves it
  on npm, with two-factor authentication — the package's *Staged Packages* tab, or `npm stage approve`. npm's
  trusted publishing now always allows staging and lets a package allow direct publishing and dist-tag changes
  too, which it marks *Not recommended*; with both left off, neither a changed workflow nor a GitHub account
  alone can publish a version. The dist-tag goes with the staged version (npm's publish request carries it),
  so no dist-tag permission is needed; provenance is signed before the version is staged. Staging needs npm
  11.15.0 or later, which the job installs (`npm@11`). The image is still pushed after the job, on the one
  approval in GitHub; a staged version rejected on npm leaves its image tags to delete by hand.
- `RELEASING.md`: the trusted publisher with both boxes unchecked, a configuration no release has used expiring
  after 48 hours, and the approval on npm in each release's steps. Req 20.9; key design decision 43.
- *pull-deploy.test* (the job stages, and runs no `npm publish`).

### 2026-12-01 — Time limits for CI's runners

- Two workbench tests timed out on CI once la-gram 0.5.0 was merged, the same tree having passed in its pull
  request and in the tag's run: *sets every look…* at 72.6 s of its 60 s, *leaves out the advice…* at 21.5 s of
  the 20 s default. That runner was slow (the suite 336 s, about 235 s on others), and the two take 34–45 s and
  13–18 s on the others, as they did before 0.5. Nothing had made them slower.
- A CI runner is four to six times slower than a developer's machine; the tests that switch presentation are
  about 13 times slower. Each switch generates the palette again over a new copy of every metamodel graph,
  and Node 22, the version CI tests on, takes about four times as long as Node 26 to collect it: in a profile of
  the two picture tests, garbage collection took 6.8 s of 13.3 s on Node 22, 1.0 s of 6.1 s on Node 26. Making
  the switch cheaper is queued (*A presentation switch without a copy of the metamodels*).
- With `CI` set, a test and a hook have 60 s (20 s otherwise; a hook had Vitest's 10 s); the two tests that
  switch presentation many times have 180 s (60 s otherwise). `DEVELOPING.md` › *npm test* says so.
- *workbench.test*; `vitest.config.ts`.

### 2026-12-01 — The kernel from the public npm registry

- `@linked.archi/kernel` is installed from npm, pinned to `0.1.5` exactly, in place of the archive in `vendor/`, which
  is gone: the published tarball is the same bytes (SHA-256 `a2b0665e…`, the lockfile's integrity unchanged), so
  la-gram runs the same kernel. `npm ci` takes it from `registry.npmjs.org`, CI too, with no token: the package is
  public. *kernel-package.test* keeps the pin — an exact version, resolved from the registry, the canvas and
  session packages' peers the same. `DEVELOPING.md` says how to take a new release, and how to try a kernel change
  before it is published.
- la-gram-git 0.1.0 is on npm, published by hand: the docs say so (the home page, the la-gram-git reference, the
  container image, whose first tag comes with the next release); `RELEASING.md` records it.
- `npm audit fix`: `cross-spawn` 7.0.6 → 7.1.2, a critical advisory (command injection on Windows when spawning batch
  files), reached through the build's `webpack-cli` and the desktop packager's `@electron/packager` only; `npm audit`
  finds nothing now.
- *kernel-package.test*.

### 2026-12-01 — Documentation for 0.5: the site for people who use la-gram; Git storage set up

- The documentation site is for people who use la-gram and la-gram-git. What is for whoever builds, releases or
  hosts it is kept beside the code: hosting the web app and running the collaboration server in `HOSTING.md`;
  the architecture, building, testing and benchmarks, the bundled assets, writing the documentation and the
  specifications in `DEVELOPING.md`; releasing in `RELEASING.md`, which gains the commands of a release to copy.
  *la-gram-git in CI* and the container image — what it holds, how to run it, its tags — moved to *Reference*;
  building the image went to `DEVELOPING.md`; the Gitaly merge driver's guide stays with its package. The site's
  links to what moved go to the files on GitHub, and the agents' files and the conventions point there.
- *Git storage* › *Set up*: what it needs, and the tokens step by step — on GitHub a fine-grained token,
  *Contents: Read and write* (Read-only to open, pull and read the history), *Pull requests: Read and write*,
  *Metadata* as GitHub adds it and nothing else, or a classic token's `repo`; on GitLab a personal, project or
  group token with `api` (`read_api` to read only), a project or group token's role for a protected branch; a
  self-hosted host and cross-origin requests; what a deployment sets. *When something fails* gives each error as
  la-gram says it, and what to do.
- **Fixed** (Req 18.4): the token asked for to open a private GitLab project, and the documentation, named
  `read_repository`, which reaches the Repository Files API alone — opening reads the project, its branches and
  commits too, which `read_api` does. *git-open.test* (fails without the fix).
- The example model in the alpha (`/la-gram-alpha/?model=docs/examples/shop.ttl`): a button on the documentation's
  home page, beside the release's, with what the alpha is; an entry under *Getting started*; a link in the README.
- The README, lean: what la-gram is and does, each with its documentation page; where to try it; la-gram-git;
  Linked.Archi's sites and repositories; how to start developing; the repository's folders; the licence. The
  checklist for finishing a change says what goes where (`.agents/conventions.md`).
- *git-open.test*, *pull-deploy.test*.

### 2026-12-01 — Palette icon fallback tests

- The palette icon fallback tests advance the image probe and the batched SVG replacement on the same simulated
  clock (Req 2.26). This keeps the checks reliable when CI is busy — *mount-ui.test*.

### 2026-12-01 — Loader test fixture

- The loader test opens and draws 500 placements of one concept, then opens a single-placement diagram immediately
  (Req 11.13). This keeps the Validation panel's findings small and lets the test use the default timeout again
  — *workbench.test*.

### 2026-12-01 — A metamodel uploaded as several files or a folder

- *Metamodels › Upload metamodel or asset files…* opens one dialog that takes several files or a folder, chosen
  (*Choose files…*, *Choose folder…*) or dropped on it; files or a folder dropped on la-gram's window are taken the
  same way. A metamodel of one's own whose IRIs resolve nowhere loads from its files alone: every file is registered
  before anything loads, so the order does not matter, and each is found by every IRI it can be referred to by — its
  ontology with or without the `#`, a notation set it declares — and loaded into the graph its own IRI names. A part
  the folder lacks is reported as *Not among the uploaded files* instead of being fetched for 10 s. Before, one file
  at a time: a manifest uploaded first had its parts fetched and reported unavailable, the parts uploaded after it
  were attached to the first loaded metamodel, `<…/onto>` asked for as `<…/onto#>` was not found, and a notation file
  naming no ontology was refused (Req 1.15, 1.16; key design decision 74; `.agents/tasks/local-asset-upload/`).
- The notation's icons are drawn from the images in the upload, on the canvas, in the palette, the menus and the
  tree, and in an exported SVG or PNG (Req 1.17).
- Uploads are kept in the browser and taken again before the startup metamodels, so a model that conforms to an
  uploaded metamodel opens with it after a reload; the Metamodels menu offers them under *Uploaded*, and *Forget
  uploaded files…* removes them (Req 1.18). One message says what an upload loaded, from how many files, and what was
  not used, unavailable, unreadable or left out; *Show loaded assets…* names each uploaded document's file.
- Kernel `0.1.5` repacked with `UploadedAssetSource.addFiles`, `claims` and `resourcePathFor` (its KReq 3.6–3.8,
  KD-27) and installed with the lockfile.
- *uploaded-files.test* (kernel), *uploads.test, upload-ui.test, workbench.spec*.

### 2026-12-01 — The ArchiMate exchange export

- *File › Export ArchiMate exchange…*, after *Import ArchiMate exchange…*, saves an ArchiMate 3.2 model as an
  ArchiMate Model Exchange File named after it (`Shop.xml`); for a model of another metamodel the entry is greyed
  out, its title saying why. The file holds everything the import reads — the model's, the concepts' and the views'
  names in each language, documentation and properties, one property definition per identifier and name; an
  access's kind (*Write* written too, which the schemas default differently), a directed association, junctions, a
  relationship to a relationship; the folders; the diagrams with their viewpoints, nested nodes, those that overlap
  in drawing order, groups, notes, view references, lines with their bends and what a line from a note says, each
  node's and line's style — under the identifiers the import kept, so a file imported and exported has its own.
  What the format cannot hold is left out and counted in the message (Req 13.12–13.17, key design decision 73;
  `.agents/tasks/archimate-exchange/`, part 3). Checked by reading back: a file imported, exported and imported
  again holds the same statements (`fixtures/archimate-roundtrip.xml`, one of each: 503), the exported file holds
  the original's model, and a model made in la-gram or converted is exported again as the same file. The files
  written validate against the Open Group's 3.1 schema.
- The import reads what the export writes (Req 13.11): each name and definition in its own language — before, a
  concept's first name only, and a relationship's and a view's in English whatever the file said; the model's
  documentation and properties, a view's documentation, a `Line`'s label.
- **Fixed** (Req 13.11): an imported view lost its viewpoint. *Application Cooperation* was looked for among the
  loaded viewpoints' names (*Application Cooperation Viewpoint*) and never found; it is resolved now as the
  converter resolves it. *workbench.test* (fails without the fix).
- **Fixed** (Req 13.11): a relationship type spelt with *Relationship* after it (`ServingRelationship`), as
  ArchiMate 2.1's files and some tools write it, was skipped as unknown — the payment platform fixture's ten
  relationships among them. It is that type now, as the converter reads it. *archimate-importer.test* (fails
  without the fix).
- *archimate-exporter.test*, *archimate-exchange-roundtrip.test*, *archimate-importer.test*, *workbench.test*,
  *workbench.spec*.

### 2026-12-01 — An exchange file's folders, imported as the converter writes them

- *File › Import ArchiMate exchange…* brings the file's folders (`<organizations>`) into the model, so the tree shows
  them as it shows a converted model's — before, only a file converted with `archimate2linkedarchi` kept them (known
  limitation 6). They are written as the converter writes them: the same folder IRIs (`{ns}folder/business--actors-roles`,
  the labels from the top down), the same list entries — named by the kernel's new `folderEntryIri`, its
  `PartIri.listItem` — at the same positions, and each concept and view in the same folder. A file imported and the
  same file converted hold the same folders, checked on a file of one case of each converted by the converter
  (`fixtures/converters/archimate-folders.xml` and its conversion): folders three deep, a member listed twice, one
  in two folders, an empty folder, two of one name side by side, relationships and views in folders, an element of
  an unknown type (the import leaves it out, and keeps its place), an item with an empty label. The import says how
  many folders it wrote (Req 13.10, key design decision 72; `.agents/tasks/archimate-exchange/`, part 2).
- Kernel `0.1.5` repacked with `folderEntryIri` (its KReq 4.15, KD-26) and installed with the lockfile.
- *archimate-importer.test* (the folders read, written, and against the converter's output), *exchange-folders.test*
  (the model trees of the file imported and converted).

### 2026-12-01 — Several selected on the canvas, all marked in the tree

- **Fixed** (Req 10.6): with several elements or relationships selected on the canvas, the tree marked only the first.
  It marks each now, as several selected in the tree are — on one of them, the right-click menu is for those of its
  group (*Move 2 elements to folder…*, *Copy 2 elements*), and Ctrl/⌘+C copies them. While the tree follows the
  selection, the folders around each are unfolded and the first is scrolled to; off, each is marked where its row is
  in sight. *model-explorer.test*, *workbench.test* (fails without the fix).

### 2026-11-30 — The model tree: following the selection, drags shown, rows by their type, the header in sight

- **Fixed** (Req 10.14, 10.23): with a diagram open, an element dragged onto a folder in the tree was not moved when
  let go. Its drag also starts the canvas's, whose end stops the release on the document's capture phase, and the
  tree listened on the bubble phase: it stayed in its drag until the next click anywhere, which then moved the rows
  into the last folder under the pointer and unfolded it. The tree now hears the release in the capture phase.
  *model-explorer.test* (fails without the fix), *workbench.spec*.
- **Fixed** (Req 10.23): after a drop in the tree, the tree went to whatever was selected on the canvas, which could be
  anywhere in it. The canvas's drag cleared its selection as it started and, let go off the canvas, selected it
  again, which the tree followed. A drag from the tree now keeps the canvas's selection. *view-canvas.test*,
  *workbench.spec* (both fail without the fix).
- **Fixed** (Req 10.25): the tree's header and filter scrolled away with its rows. The page's stylesheet made the tree
  a block that scrolled whole; it is now a column whose rows scroll under the header and the filter. The tree's
  scrolling at its edges during a drag (below) needs it too. *workbench.spec* (fails without the fix).
- **Follow the selection** (Req 10.6, 10.22; key design decision 70). A switch in the tree's header, a crosshair, on
  by default and remembered in this browser. Off, a concept selected on the canvas — or in a catalog, from the Graph
  or the Validation tab — is marked where its row is in sight, and nothing unfolds or scrolls. *Show in model tree*
  reveals either way.
- **Drags shown, moves in place** (Req 10.23; key design decision 70). A row something takes shows the grab cursor.
  While it is dragged, a ghost by the pointer names it (*+1* for another selected) and says where letting go puts it —
  *Move into Applications*, *Drop on a folder of Elements, or on the diagram* — the rows dragged fade, the rows that
  take them are outlined, and the tree scrolls near its edges. A move unfolds nothing, dropped or from *Move to
  folder…*, the switch on or off: the folder flashes, or the row in sight around it; a folder unfolded by resting on
  it during the drag folds again.
- **Rows by their type** (Req 10.24; key design decision 71). An element's row, and its type's, show the type's fill
  colour as a tile with its glyph, as the notation draws it for the presentation chosen; a relationship's, its type's
  line and ends. The model's folders show a folder, open while unfolded, and views their kind.
- *model-explorer.test* (the switch; the ghost, the outlines and the grab cursor; the folds put back and the flash; a
  drop under the canvas's drag; the icons), *view-canvas.test* (a drag from the tree keeping the selection),
  *workbench.test* (a canvas selection with the switch on and off, a drop and a move leaving the folds, ArchiMate
  4.0's icons), *workbench.spec* (a real drag onto a folder with a diagram open and another element selected there;
  the header in sight while the rows scroll, and scrolled by a drag at the edge). Docs: *Model tree and folders*.

### 2026-11-30 — Changes made together, validated once

- **Fixed** (Req 6.3): validating at once (`validationDelayMs: 0`), every change to the store asked for a validation
  of its own since validation follows every change to the model (earlier today) — nine for five viewpoints chosen
  in a row, a thousand for 500 elements made. The changes made together are now validated once, right after them.
  *create-app.test* (fails without the fix). *opens a large diagram under the loader* is given 60 s: see *Queued
  next*.

### 2026-11-30 — The collaboration server's snapshot in TriG

- **A room's snapshot is TriG, as la-gram writes the model** (Req 9.9; key design decision 69). Beside a room's
  N-Triples, the server wrote a Turtle copy, with prefixes of its own. It now writes `<room>.trig` with the kernel's
  `ModelIO`: the model's graphs, the prefixes of the metamodels it declares — what *File › Save* writes once the
  model is opened, byte for byte, so a snapshot kept in Git passes `la-gram-git check`. Over HTTP,
  `/rooms/<room>.trig` too; `/rooms/<room>.ttl` stays, as la-gram writes Turtle; a room that does not exist is an
  empty text. A `<room>.ttl` an earlier server wrote is no longer written.
- **The server runs the kernel's TypeScript**, with nothing built first: `server/typescript-hooks.mjs` transpiles a
  `.ts` module with la-gram's TypeScript and compiler options (`module.registerHooks`, else `module.register`).
  It needs la-gram's development dependencies, as `npm ci` installs them. Its own Turtle writer and prefix table
  are gone.
- *room-snapshot.test* (TriG and Turtle as `la-gram-git` writes them; a converted model's folders and former IRI in
  their graphs; an empty room), *workbench.spec* (the server's files, `.trig` and `.ttl` over HTTP). Docs:
  *Collaboration server*.

### 2026-11-30 — The DD-15 graphs as the converters fill them

- **The model graph is the curated model** (Req 5.10; the kernel's KReq 7.2, KD-24). Saved as TriG, N-Quads or
  JSON-LD, a model's folders, their list entries and the folder each concept is in go into `{ns}graph/model` with the
  model resource, as meta's DD-15 says and the converters write them; they went into `{ns}graph/semantic`. What
  replaced what — `dcterms:replaces`, `dcterms:isReplacedBy`, a former IRI's `owl:sameAs` — goes into
  `{ns}graph/provenance`. A model's own `owl:sameAs`, and a `dcterms:isPartOf` something not a folder, stay in the
  semantic graph. A converted model opened and saved keeps every statement in its graph: of a converted model of
  527 724 triples, 50 933 statements of folders and 3 of an alias were written elsewhere before.
- The RDF panel partitions a view's or a selection's statements as the whole model would be partitioned
  (`storePartitionContext`).
- A TriG file saved before with folders in it differs from how la-gram writes it now: `la-gram-git check` says so,
  and `la-gram-git fix` rewrites it. The graph names and the statements are the same.
- Kernel `0.1.5` repacked, still unpublished: SHA-256 `efdcd00e…`, with the kernel's fix for loading a large batch
  at once (KD-25) beside this change. *converter-models.test* (on the converter's
  fixture: each statement in its graph; 59 were elsewhere with the kernel before); the kernel's *model-io.test*

### 2026-11-30 — TriG wherever no format is named; the packages' npm scope

- **TriG by default** (Req 5.9, 9.8, 18.6; key design decision 37). *File › Save* wrote TriG, but *Save to Git…*
  proposed `models/<model name>.ttl`, and a path's extension decides its format, so a model kept in Git was
  Turtle, its graphs flattened, unless the path was changed. It now proposes `models/<model name>.trig`, and
  *Save as* or `App.saveModel` given no format write TriG. A file kept as Turtle stays Turtle: its path decides.
  The collaboration server still keeps a room as N-Triples with a Turtle snapshot (Req 9.9). *git-save.test
  (fails without the change), git-config.test, git-module.test, workbench.test; workbench.spec, git-merge.spec
  (its two clients now keep the model in Git as TriG: saves, merges, conflicts, pulls, auto-commit)*
- **The npm scope.** `la-gram-canvas` and `la-gram-session` are `@linked.archi/la-gram-canvas` and
  `@linked.archi/la-gram-session`, under the scope of the kernel and `la-gram-git` (2026-11-29). Packed, they are
  `linked.archi-la-gram-canvas-0.1.0.tgz` and `linked.archi-la-gram-session-0.1.0.tgz`; a host imports them by
  the new names. README, *Building*.
- **Compared with a converter's TriG.** A model of 527 724 triples written by the ArchiMate converter, opened and
  saved: the same four graphs (`{ns}graph/model`, `semantic`, `views`, `provenance`), nothing in the default
  graph, every triple kept; elements, relationships and views in `semantic`, the geometry in `views`, the run and
  its agents in `provenance`, on both sides. The model graph differed: see the entry above, *The DD-15 graphs as
  the converters fill them*. A converter's numbers are written back as Oxigraph keeps them, the same values: a
  double without its `.0`, and the folders' list positions, which the converters write as `xsd:int`, as
  `xsd:integer`.

### 2026-11-30 — A viewpoint chosen is validated at once

- **Fixed** (Req 6.3): a view without a viewpoint kept its warning after a viewpoint was chosen for it in the
  toolbar, until an element was added or moved. Validation was scheduled by the events that announce element and
  relationship edits, and choosing a viewpoint announces none; now it follows every change to the model, as the
  validation engine already did. *create-app.test* (fails without the fix)

### 2026-11-30 — The Metamodels menu offers fourteen at first

- **A default list** (Req 19.8; key design decision 68). The Metamodels menu offers at first ArchiMate 4.0 and
  3.2, C4 Model, EDGY 23, UML 2.5.1, ADMIT, ATAM, DoDAF 2.02, EA on a Page, TOGAF, UAF 1.2 and the Architecture
  Decisions, Architecture Processes and Reference Architecture extensions; the catalogue's 15 others wait in
  *File › Settings… › Metamodels*, which now keeps a user's choices both ways. A deployment sets its own with
  `metamodels.offered` in `la-gram.config.json` — a list, or `"all"`. *offered-metamodels.test, config.test,
  workbench.test, workbench.spec*
- **Docs**: *Metamodels*, *Settings*, *Configuration*; the Metamodels menu's screenshot taken again, and the
  Validation tab's, whose two Info findings now come in the other order (validation after an edit, the kernel's
  KD-21).

### 2026-11-30 — Suggested properties off by default; the tree keeps its icons

- **Suggested properties off by default** (Req 3.36; key design decision 65). A module may now be off of its own
  (`defaultOn: false`): the user's choice wins, then the deployment's (`modules.suggestions`), then the module's.
  With it off, la-gram was much faster on a large model. *modules.test, mount-ui.test, workbench.spec*
- **The tree keeps each element's icon** (key design decision 67): read once an element and presentation until the
  model is written to, not again for every row at every selection — about 50 ms a click with a model of 350 000
  triples. *mount-ui.test*
- On that model, in Chrome, with both: a click to the next frame takes 16–24 ms whichever tab is open, from 88 ms
  (and 120–160 ms before the Properties tab's work earlier today); the first click on a type, up to 104 ms.

### 2026-11-30 — Suggested properties, a module; a model opens with the metamodels it declares; unloading at once

- **Suggested properties, a module** (Req 3.36; key design decision 65). *Suggested for ‹type›* can be switched off
  in *File › Settings… › Modules*, or for a session with `?suggestions=off`, to see what it costs on a large model.
  Off, nothing is suggested at a selection; *Add a property…* and a value's proposals still offer what they did. On
  a model of 350 000 triples, in Chrome, a click to the next frame with the Properties tab open: 88–96 ms on, 88 ms
  off — what remains is the same on every tab.
- **A model opens with the metamodels it declares** (Req 9.17; key design decision 66). Opening a model unloads
  the metamodels it does not declare and loads those it does: an ArchiMate 3.2 model opened after a 4.0 one had both
  loaded, 4.0's palette, shapes and rules beside 3.2's. A file that declares none keeps what is loaded. Opening
  that model from la-gram's start, with 4.0 loaded, now leaves 3.2 alone, its findings shown after 27 s, from 33 s.
- **Unloading a metamodel at once** (the kernel's KD-23). Unloading ArchiMate 4.0 with a model of 347 000 triples
  open held the page for 34 s — and seemed to stop la-gram: the store read the whole model back after dropping each
  of the metamodel's documents. Now it reads nothing back: 0.7 s, then the model is validated again in the
  worker, the page in use meanwhile. Kernel `0.1.5` repacked (SHA-256 `23db6fe2…`).
  *create-app.test, property-panel.test, workbench.spec; in the kernel: rdf-store.test*

### 2026-11-30 — The Properties tab: a selection reads again only what it does not have

- **Suggestions, shapes and findings kept** (Req 3.24, 3.32; key design decision 64). With the property panel's own
  Properties tab open, every click asked the catalog for the concept's suggestions — the same for every concept of
  its types — only to count *Suggested for ‹type›*, folded; every selection, on any tab, read the type's shapes from
  the whole shapes graph; and each row searched all of the model's findings for its own. Now the suggestions are kept
  by the concept's types until the model is written to or the metamodels change, the shapes by type while the shapes
  graph stays the same, and the findings by concept, indexed once from each report the Validation tab has. On a model
  of 350 000 triples, in Chrome, a click to the next frame: 80–96 ms with the Properties tab open, from 160 ms; 80–88
  ms with any other tab, from 120 ms. The first click on a type not shown since asks once (216 ms there).
  *property-panel.test*

### 2026-11-30 — A large model: validation after an edit, and the Properties tab

- **Validation after an edit** (Req 6.3, 6.4; the kernel's KReq 6.5, KD-21). Every edit stamps the model
  (Req 9.16), and every concept points to the model: the validation engine followed each edit back from the model
  to every concept, so the whole model was validated after every edit. On a model of 350 000 triples that was
  400 s each time, most of it one ArchiMate 3.2 principle, with the worker's memory high throughout. Now a triple
  nothing reads — the stamps, the edit's activity — is validated on its own subject and object; the walk back from
  a change follows only the predicates the shapes and checks read; and a SPARQL-based rule runs only for the nodes
  among its targets. Measured in Node on that model: 130–150 ms after a definition, a rename, an element created or
  deleted; 1.5–2 s after a relationship created or deleted; the whole model, on opening, 16 s. In Chrome, from the
  production build: the findings shown 34.5 s after opening, from 397 s; after an element moved, 9 nodes in 1.8 s,
  from the whole model in 402 s; after a definition typed or a property added, under 0.2 s.
- **ArchiMate 3.2's `BusinessProcessOwnershipShape`** (linked-archi-meta): looks first for what is assigned to the
  process, then at its type. The same findings, in 67 ms on that model instead of 421 s.
- **The Properties tab** (Req 3.24; the kernel's KReq 4.14, KD-22). *Add a property…* and *Suggested for ‹type›*
  read the concept's peers and what they have of the properties offered, from the store's copy of the model. What
  they read of the model whole is kept until the model changes: 41–48 ms a selection on that model, measured in
  Node, from 450–530 ms. In Chrome, adding a property holds the page for 228 ms, from 1 210 ms. The page and the
  worker hold steady while editing: about 200 MB of script each, and 3 GB for the browser's processes together.
- The console names a validation that took over a second by part, the SPARQL-based rules and the references
  included (`slowValidationNote`). Kernel `0.1.5` repacked (SHA-256 `23db6fe2…`), the lockfile changing only its
  integrity.
  *create-app.test; in the kernel: validation-engine.test, sparql-constraints.test, property-catalog-reads.test*

### 2026-11-30 — An exchange file's lines leave their elements where the author drew them

- **The ends placed** (Req 13.8; key design decision 63; `.agents/tasks/archimate-exchange/`, part 1). An exchange
  file gives a line's bends, never its ends; the import aimed each end at its element's centre, so most lines left
  their elements slanted where the author saw them leave straight across or straight up or down (Archi places them
  so by default, and records that nowhere). Now the import places each end from the bend next to it — or, for a
  line with no bends, from the middle of what its two elements share — on the facing side, level with it or in line
  with it, at the nearest corner where neither, and writes it as the route's first or last point. A line with no
  bends between elements that share a height or a width is one straight line now. The ArchiMate converter writes the
  same, with its new `--emit-line-ends` (on by default): one file imported and converted holds the same routes,
  checked on a file of one case of each (`fixtures/converters/archimate-line-ends.xml` and its conversion). Checked
  on a real diagram, kept outside the repository: all 33 of its lines on the ones its author's tool draws.
- **An end on the bounding box** (Req 13.9). A route's first or last point on its element's bounding box but off
  its outline — an octagon's cut, a rounded corner, an ellipse, a junction — is drawn where its segment, carried on
  into the element, meets the outline. It was taken for a bend, and a spur drawn to it from the centre.
- Views drawn in la-gram are drawn as before: their routes hold their ends on the outline.
- **Docs**: *Files* (*Import ArchiMate exchange*). *line-ends.test, archimate-importer.test,
  connection-docking.test, workbench.spec*

### 2026-11-29 — Public npm scope

- The app and local workspace bundles consume `@linked.archi/kernel`. The CLI package is
  `@linked.archi/la-gram-git`. Release jobs, bundled CI templates, the container build and installation
  docs use the new scope and archive filename. See the [kernel migration checks](../../tasks/kernel-migration/README.md#public-npm-scope).

### 2026-11-29 — Linked.Archi's mark on the canvas; the NOTICE

- **The mark** (Req 15.16; key design decision 62). Each diagram shows Linked.Archi's mark with *linked.archi* at
  its bottom right, a link to https://linked.archi. It lies over the diagram: exports never have it, a catalog or a
  matrix shows none, and with two views at once each diagram has its own.
- **The licence** (Req 15.17). la-gram stays Apache-2.0, now with a `NOTICE` — *la-gram, part of Linked.Archi* —
  shipped beside `LICENSE` in `la-gram-canvas`, `la-gram-session` and `la-gram-git`, and shown in *About la-gram*
  with a link to Linked.Archi. The README and the documentation's home ask whoever builds on la-gram to keep the
  mark, and say that the Linked.Archi name and mark are not licensed with the code. A watermark required by the
  licence was weighed and left for later. *linked-archi-mark.test, help.test, package.test, cli-build-assets.test,
  workbench.test, workbench.spec*

### 2026-11-29 — Narrow windows: nothing cut off

- **The toolbar** (Req 15.7; key design decision 61). Below 1100 px it cut its last items off the window's edge —
  *Share* at 1024 px, then the panel toggles, *Viewpoint*, *Presentation* and the view selector — and nothing else
  offered them. Now, past its steps by width (now the bar's own width, container queries), it takes steps measured as
  it is resized and as what it shows changes: la-gram's menu as its icon and *Share* as its dot, then *Presentation*,
  *Viewpoint*, the panel toggles, back and forward with *New view* and *Split*, and *Metamodels* into *More* (⋯),
  then the model's name, its unsaved-changes dot staying. la-gram's menu, *File*, undo and redo, the view selector,
  ⋯ and *Share* — now a button, reached with the keyboard — always stay. ⋯'s sections open in place, the choice in
  force ticked; menus near the right edge open leftwards; Esc closes a toolbar menu.
- **The canvas toolbar** (Req 15.15) keeps to one row: align and distribute, then the sizes, the grid and
  relationships, then *Line shape* and *Order* fold into the ▾ beside *Arrange view…*, each a section; at 900 px it
  took three rows.
- **The side panels** (Req 15.13): below 1100 px they lie over the canvas, which keeps the window's width; narrowing
  closes them, widening shows them again. At 900 px the tree and the palette left the canvas 390 px.
- **The bottom tabs** (Req 15.14) stay on one line, scrolling sideways; *SPARQL Query* broke onto two lines.
- The guide's *Narrow windows* is rewritten, and the canvas page says how its toolbar folds. *app-toolbar.test,
  canvas-toolbar.test, app-shell.test, workbench.test, workbench.spec*

### 2026-11-29 — The model tree's Filter options: types, properties, in no view, findings

- **Filter options** (Req 10.18–10.21; key design decision 60). A funnel beside *Filter by name, type or IRI…* opens
  a panel beside the tree, which stays in sight and narrows as choices are made. *Look for the words in*: names,
  types and folders, IRIs by default, definitions and property values when ticked — the placeholder names them,
  remembered in this browser (`la-gram:explorer-filter-in`). *Show only*: *In no view* (the elements and
  relationships no view holds), *With findings* (what the Validation tab lists, the model checks' too), and the
  model's types with their counts — element types under the palette's groups, relationship types, the kinds of view,
  unclassified types — a type keeping its specializations, a group's box ticking all its types. *Properties*: any
  property the model's concepts have, as the Properties tab names it, with *has a value*, *is* one of its values,
  *contains* words or *has no value*: Application Component and *Owner has no value* lists the components without
  an owner. Each condition is a chip under the box with ×, and *Clear*; the funnel counts them. Another model, or
  the search's *N more in other views*, clears them. What they read of the model is read when one first needs it.
  The tree's rows now carry their type's name, so a word of the type finds a concept in the model's own folders too,
  and *Relationships* and *Derived relationships* start folded rather than folded by hand, so the filter shows what
  it keeps in them. The guide's *Filter options* has a screenshot of its own; the workbench and Validation
  screenshots show the funnel and *Advice…*. *tree-filter.test, model-explorer.test, model-tree-facts.test,
  workbench.spec*

### 2026-11-29 — The model tree's filter: every word, and IRIs

- **Every word, and IRIs** (Req 10.9). *Filter by name, type or IRI…* keeps the rows that hold every word typed,
  each in the row's name, the type or folder it is in, or its IRI: "service pay" finds the one service whose name has
  "pay", "serving hosting" Hosting's two Serving relationships. It looked for the text as one string: "pay card"
  found nothing. In an IRI a word is looked for in its last part (`web-shop`), so that a word of the model's namespace
  does not find every concept, and an IRI pasted in the whole IRI. The Validation settings' filter and the choice
  dialog's match every word too. *model-explorer.test*

### 2026-11-29 — Advice switched off in validation

- **File › Settings… › Validation** (Req 6.13; key design decision 59; the kernel's KReq 6.4, KD-20). Each loaded
  shapes document that gives advice is listed by its title — the core shapes, ArchiMate 4.0's element shapes and
  principle shapes — its shapes one to a row: a checkbox with the shape's name and severity (*Single Point of
  Failure (Info)*), what it checks, what its findings say (*“Service … is provided by only one technology element
  (…).”*) and its IRI, a link to its page; a shape with no label is named from its IRI in words (*View Declares
  Viewpoint*). A finding of advice has *Switch off…*, which opens the tab at its shape's row, scrolled to, marked and
  focused. A filter over the list, *Filter by name, message or IRI*, keeps the shapes holding every word typed, and
  *All* and *None* act on those. The form dialog gained what this needs: a field's `notes` and `link`, a group's
  `list` layout, a section's `filter`, and `focusField`. Unticked, a shape is left out of validation;
  *None* leaves out a document whole, and the advice it gains later. A rule — a shape that reports Violations — is
  not listed: the relationship shapes and the core's rules always run. Kept in this browser; la-gram-git checks
  everything. The Validation tab's header has *Advice…*, which opens the tab, and *N shapes switched off* after its
  summary opens it too. Uploading
  a document of `sh:deactivated true` statements did this before, until the page was reloaded.
  *shape-switches.test, validation-panel.test, dialogs.test, workbench.test, git-module.test, workbench.spec; the
  kernel's shape-switches.test*

### 2026-11-29 — The RDF panel's header within the panel

- **The header wraps, ⤢ and × stay** (Req 5.7). Since *provenance* and 🔍 joined it, the header was wider than the
  panel at its first width, 440 px, by 75 px: *Download* was cut off, and ⤢ and × out of sight. *RDF*, ⤢ and × now
  hold the first row, at its ends, and the controls between them wrap onto further rows, right-aligned — two at
  440 px, three at the narrowest, 280 px. The guide's screenshot and its alt text show the two rows.
  *workbench.spec*

### 2026-11-29 — The principle findings, and the example's Shop server

- **The ArchiMate principle findings** (linked-archi-meta's principle shapes, 4.0 and 3.2, in the kernel's `0.1.5`
  archive, repacked). In both versions a single point of failure is now a service one node, device or system
  software provides, not a service one application component realizes: a component may run on several nodes, which the single
  deployment finding checks. A service two technology elements provide is no longer reported as redundant, and
  two applications serving one function no longer as redundant support. A business object is reported when two
  components write it, not when they read it; technology serving the business directly is reported for devices
  and system software too, once per relationship; a component exposing a service through its function or its
  interface, a component deployed on a device and a capability influencing a goal are no longer reported.
- **The example model's Shop server** (`docs-site/examples/shop.ttl`). Under the new rule the example had no
  Info finding left, so a node in no view now hosts both components and alone provides a Hosting service: the
  Validation tab shows "1 warning(s), 2 info(s)" for the view and *1 more in the model*, Hosting's. The
  Validation, Graph, Model tree, Properties and Files pages, la-gram-git's reference and *Writing the
  documentation* quote the new findings and counts; the screenshots are regenerated. The kernel's
  interoperability fixture is the same file, and its expected findings are these three. *kernel-interoperability.test*

### 2026-11-29 — Realization first from a component to a service

- **Realization first from internal active structure to a service** (Req 4.2; linked-archi-meta's DD-38). Connecting
  an application component to a service drew an Assignment: every relationship the ArchiMate tables permit from
  internal active structure to a service is derived, and the general order, strongest first, put Assignment before
  Realization. Meta's taxonomies, 4.0 and 3.2, now give an order for those pairs — Realization, Serving, Assignment —
  and the first proposal changes for 23 pairs (9 in 4.0, 14 in 3.2). From an interface, Assignment to the service it
  exposes is drawn directly and stays first. *relationship-ranking.test*
- **Which flows involve application interfaces?** — a question of meta's for 4.0 and 3.2, under *Analysis* in the
  SPARQL tab's Questions menu, fitting the Application Cooperation viewpoint: the flows whose source or target is an
  application interface. *questions.test, workbench.test*
- **Bundled assets**: ArchiMate 4.0's and 3.2's taxonomies, manifests and questions, from linked-archi-meta, in the
  kernel's `0.1.5` archive, repacked.

### 2026-11-29 — A relationship's multiplicity

- **Multiplicity by a line's ends** (Req 4.24, DD-58; the kernel's KReq 4.13, KD-18; linked-archi-meta's DD-46). How
  many concepts may be at each end of a relationship — core 0.8.0's `arch:sourceMultiplicity` and
  `arch:targetMultiplicity`, or a language's subproperties of them, ArchiMate 4.0's and UML's — is drawn by each end
  that has one, as the model writes it, whether *Relationship names* is on or not, and follows a change made in the
  property panel, by a collaborator or undone. ArchiMate 4.0 gives relationships multiplicity (its Section 5.6), and
  a model could hold it with nothing showing it. *rdf-renderer.test, view-canvas.test; the kernel's multiplicity.test*
- **The language's own property suggested** (Req 3.24; the kernel's KD-19). An attribute a language declares for a
  type with `arch:domainIncludes` — ArchiMate 4.0's multiplicity — is suggested for that type (*Suggested for
  ‹type›*, *For ‹type›* in *Add a property…*), and not for others: it was under *More* for every concept, as core's
  `arch:templateResource` was, which is now offered for deliverable templates only. Of the core's multiplicity and a
  language's that both apply, only the language's is. *the kernel's multiplicity.test*
- **Bundled assets**: core 0.8.0 and core-shapes 0.5.0, ArchiMate 4.0's ontology, taxonomy and element shapes, from
  linked-archi-meta, in the kernel's `0.1.5` archive, repacked.

### 2026-11-29 — Converting a property; findings on custom properties; a suggestion's language

- **Converting a property** (Req 3.35, DD-57; the kernel's KReq 4.12, KD-15). A custom property's details have
  *Convert to*: a property picked, or typed — a name typed is a new property in the model's namespace (`m:teamOwner`)
  — and *Convert*; a property's own row has *Convert to* *Custom property*. Here or across the model, as a rename, in
  one undoable step. Each value is written as the add row would write one of the property; a value it does not take
  stays a custom property, and a warning names it. A custom property could not be queried as a predicate, and a
  property from a vocabulary not loaded could not be made a custom one, without retyping every value.
  *property-panel.test, workbench.spec; the kernel's custom-properties.test*
- **Findings on custom properties** (Req 3.32; the kernel's KD-17). A finding about one pair shows under its custom
  property's value, by the result's `sh:value`; it was listed at the top. *property-panel.test,
  validation-engine.test; the kernel's shacl-validator.test*
- **A suggestion's language** (Req 3.33). A row of *Suggested for ‹type›* has the add row's language field beside a
  text value. Its text was added in English for documentation properties and in none otherwise. *property-panel.test,
  workbench.spec*
- **No values that identify one concept** (Req 3.25; the kernel's KD-16). A property five or more concepts have, no
  two the same value, proposes none. *the kernel's property-usage.test*
- **Kernel 0.1.5, repacked again.**
- **Docs**: *Properties* (*Convert a property*, *Suggested for ‹type›*, *Findings*, *Values proposed*, *Several
  selected*).

### 2026-11-28 — The Properties tab for several selected

- **Several selected** (Req 3.34). With several elements selected on the canvas, the Properties tab is theirs: a
  property all have alike is edited, removed or added to on each; one that differs, or that some lack, is a row whose
  value makes it the same on all, and whose bin removes it from all; *+ Add property* adds to each. Each change is one
  undoable step. The tab showed the first selected only.
  *property-panel.test, workbench.spec*
- **Docs**: *Properties* (*Several selected*).

### 2026-11-28 — Suggested for ‹type›: counted over the concept's kind, and current

- **Counts by kind** (Req 3.24; the kernel's KD-14). A concept's counts and values cover its type's subtypes, and its
  parent type when a concept can be of that type: a Microservice, under Application Component, is counted among
  the Application Components, and the tooltip and *Used for Application Component* say so. An abstract grouping —
  ArchiMate's *Application Domain Element* — is not counted over. They were by the concept's own type alone, so an
  extension's subtype was counted apart from its parent's concepts.
- **Current.** The panel reads the concept again once writes to the store pause, so a value another concept gets —
  from a collaborator, or a write no edit announces — counts without selecting it again.
- **Kernel 0.1.5, repacked again.** `PropertyUsage.over`. *property-panel.test, property-picker.test, workbench.spec;
  the kernel's property-usage.test*
- **Docs**: *Properties* (*Suggested for ‹type›*).

### 2026-11-28 — The Properties tab: Show IRIs, a filter, findings, a text value's language

- **Show IRIs** (Req 3.30). A switch above the list puts each property's prefixed name under its name, in the list
  and the fold — what the list is sorted by; **off** at first, remembered per browser.
- **Filter properties** (Req 3.31). Words typed keep the properties whose name, IRI, prefixed name or a value has
  them, each with all its values, and the suggestions by name; *‹n› of ‹m›*; Esc empties it.
- **Values proposed from the model** (Req 3.25; the kernel's KD-13). A property from a vocabulary that is not loaded,
  suggested on a type none of whose concepts has it, proposes what the model's concepts have, under *Used in this
  model*. It proposed nothing there.
- **Findings on the rows** (Req 3.32). The selected concept's validation findings show under the property they are
  about, with their severity; the rest — a missing value, the concept as a whole — at the top of the Properties tab.
  They were in the Validation tab only.
- **A text value's language** (Req 3.33). The add row and *+ Add a value* take a language tag beside a text value:
  the concept's values' language, else English for documentation text, else none. Text was added in English for
  SKOS and Dublin Core properties, in none otherwise, with no choice.
- **Kernel 0.1.5, repacked again.** `PropertySuggestion.valuesInModel`.
  *property-panel.test, workbench.spec; the kernel's property-usage.test*
- **Docs**: *Properties* (*Properties tab*, *Findings*, *Values proposed*); *Stored data* (`la-gram:property-list-iris`).

### 2026-11-28 — Properties from vocabularies not loaded, suggested for every type

- **Suggested for ‹type›** (Req 3.24; the kernel's KD-13). A property the model uses from a vocabulary that is not
  loaded is suggested for every type, after the rest, *on other types*: it has no declared domain, so its use is all
  that is known of it. A switch above the rows, *From vocabularies not loaded, used on other types (n)*, leaves those
  out; **on** at first, remembered per browser. They were suggested only where others of the type had them.
- **Fix: la-gram's change records were offered as properties.** The provenance agent's `schema:name` and
  `schema:softwareVersion`, and an edit's statements, were listed under *Used in this model*; the catalog leaves
  provenance records out.
- **Kernel 0.1.5, repacked again.** `PropertySuggestion.outside`; provenance records skipped.
- **A metamodel says it per type.** A Metamodel Studio form whose field names `https://schema.org/about` makes it
  offered for the form's types, under *For ‹type›*, required as the field asks: proven in metamodel-studio's kernel
  checks. *property-panel.test, workbench.spec; the kernel's property-usage.test, custom-properties.test;
  metamodel-studio's consumers.test*
- **Docs**: *Properties* (*Suggested for ‹type›*); *Stored data* (`la-gram:suggest-outside`).

### 2026-11-28 — Embedded editing session

- **Embedded workbench** (Req 26, DD-56, L02). The workspace stages its current draft at the selected view
  in a packaged la-gram workbench, uses native editing and returns the edited RDF for the workspace to apply.

### 2026-11-28 — A property from outside offered again; a checkbox at the start of its cell

- **Add a property…, Suggested for ‹type›** (Req 3.6, 3.24; the kernel's KD-13). A property from a vocabulary that
  is not loaded, typed as its IRI with an address as its value (`schema:about`), is offered again under *Used in this
  model*, and in *Suggested for ‹type›* on the next concept of the type, its value a link with the others' proposed
  first. It was offered only when its value was text, so it had to be typed again.
- **Kernel 0.1.5, repacked again.** The catalog offers a link by a property no loaded vocabulary declares — not a
  relationship drawn, not a custom property's pair, not RDF's own — and `takesLinks` is true for one whose values in
  the model are links.
- **The Properties tab** (Req 3.27). A boolean's checkbox starts its value's cell; it took a field's width and was
  drawn in the middle. *workbench.spec; the kernel's property-usage.test, custom-properties.test*
- **Docs**: *Properties* (*Add a property…*'s table, a property from a vocabulary not loaded, *Is abstract*).

### 2026-11-28 — Properties in the order of their prefixed names

- **Add a property…** (Req 3.24; the kernel's KD-10). Each group is sorted by the prefixed name shown under each
  entry, as text, then by name; a property no prefix covers comes after, by its IRI. It was sorted by prefix, then
  by name, so the prefixed names were out of order wherever a vocabulary's names differ from its local names
  (`ad:hasDecisionGoal`, *has decision goal*) or a model's properties are named apart from their IRIs.
- **The Properties tab** (Req 3.6). The added properties are listed in the same order; they were listed by name.
- **Kernel 0.1.5, repacked again.** `compareProperties` and `PropertyCatalog.curie`.
  *property-panel.test, workbench.spec; the kernel's property-usage.test*
- **Docs**: *Properties* (*Properties tab*, the order of *Add a property…*).

### 2026-11-28 — Renaming a custom property across the model, and *Add* on a suggestion

- **Rename across the model** (Req 3.29, DD-55). When something else in the model has a custom property of the
  same name, a choice under its *Name* says where to rename it: *Only here*, at first and again after each rename,
  or *Across the model (n)*, with how many have it. Across the model, every element, relationship and view with
  the name, and the model itself, has it renamed in one undoable step, each pair keeping its IRI. A rename reached
  only the selected concept.
- **Kernel 0.1.5, repacked again** (the kernel's KReq 4.11). `customPropertyOwners`, `customPropertyRenameInModel`
  and `renameCustomPropertyInModel`; a pair several of them share is renamed once.
- **Suggested for ‹type›** (Req 3.24, DD-50). Each row has *Add*, shown as a bin is. It adds what the value holds:
  an address typed in a link's field, which leaving the field does not add, too. With nothing in the value, it puts
  the focus there. A row had no button, unlike the add row and *+ Add a value*.
  *property-panel.test, workbench.spec; the kernel's custom-properties.test*
- **Docs**: *Properties* (*Rename a custom property*, *Suggested for ‹type›*); *File formats* (a pair keeps its IRI
  when renamed).

### 2026-11-28 — Renaming a custom property

- **Properties tab** (Req 3.29, DD-55). Clicked, a custom property's name shows itself as a field, *Name*, before
  its IRIs. Enter or leaving the field renames the property on the selected concept, every value of it, as one
  undoable step. Each pair keeps its IRI. Esc puts the name back; an empty name or the same name changes nothing.
  A name was set when the property was added and could not be changed afterwards.
- **Kernel 0.1.5, repacked again** (the kernel's KReq 4.11). `customPropertyRename` gives the change and
  `renameCustomProperty` makes it. A pair another concept links to is copied for the renamed concept, not renamed
  under the other. A value the concept already has by the new name is not added twice.
  *property-panel.test, workbench.spec; the kernel's custom-properties.test*
- **Docs**: *Properties* (*Rename a custom property*).

### 2026-11-28 — The ArchiMate exchange import's properties as custom properties

- **Import** (Req 13.7, DD-55). An exchange file's properties — an element's, a relationship's, and now a view's —
  are custom properties, `schema:PropertyValue` pairs, as the ArchiMate converter writes them: read as it reads
  them, with their `schema:propertyID`, and named as it names them, so a file imported and the same file converted
  hold the same pairs. They were predicates named after the definition's name (`{ns}property-{slug}`), written so
  that of two values of one name only the last stayed; and properties written straight in an element, as some
  tools write them, were skipped.
- **Kernel 0.1.5, repacked again.** `customPropertyQuads` takes a source's property ID, and leaves out a name or a
  value the source lacks. *archimate-importer.test; the kernel's custom-properties.test*
- **Docs**: *Files* (*Import ArchiMate exchange*).

### 2026-11-28 — Custom properties, as the converters keep them

- **Kernel 0.1.5, repacked again** (the kernel's KReq 4.10, KD-12). `custom-properties.ts`, exported: a concept's
  `schema:PropertyValue` pairs read, added — named `{concept}/property/{digest}` as the converters name them —
  edited and removed, and taken with the concept when it is deleted. The catalog offers the model's by name and
  resolves a name typed to one. The archive in `vendor/` and the lockfile's integrity change; the workspace and
  metamodel-studio install the same bytes.
- **Add a property…** (Req 3.6, 3.28, DD-55). A name typed that is no prefixed name with a known prefix and no IRI is
  *＋ Custom property: ‹name›*, a pair with its value as plain text; it was a property minted in the model's
  namespace (`owner` → `m:owner`). The converters keep a name no vocabulary declares as a pair, so one model held
  "Owner" two ways. `m:owner` is still typed with its prefix.
- **The Properties tab** (Req 3.28). A pair is a property by its name, its value edited, removed, grouped, suggested
  and proposed as any; it was a read-only link named by a digest, its name and value hidden. A converted model's
  pairs are listed so too. *property-panel.test, property-picker.test, property-catalog.test, workbench.spec; the
  kernel's custom-properties.test*
- **Docs**: *Properties* (*Custom properties*, and the examples as pairs), *File formats* (a custom property's
  name), README.

### 2026-11-28 — Embedded diagram preview

- The browser canvas package draws saved diagrams using la-gram's renderer and RDF label readers. The workspace's
  strict-CSP host and browser interoperability checks cover geometry, appearance, routing, drawing order and
  a Studio extension. *verify-host.mjs, verify-interoperability.mjs*

### 2026-11-28 — + on a single value

- **The Properties tab** (Req 3.26, DD-52). A single value has +, before its bin, shown as the bin is. It opens an
  empty value under the row, as *+ Add a value* does under a group; added, the property is a group of two.
  Another value of a property with one took *+ Add property* and picking the property again. Not for a shape's
  maximum of one, a boolean, *Created* or *Modified*. The row's actions keep a place each, so the bin stays at the
  end. *property-panel.test, workbench.spec*
- **The row that adds a value** (Req 3.26, DD-52). The row + and *+ Add a value* open is the add row for the
  property, as *+ Add property*'s: its value, *Add* and ×; *Add* or Enter adds the value, a pick fills it. It had ×
  only, and added on Enter, a pick or leaving the field: two ways of adding a value that worked differently.
  *property-panel.test, workbench.spec*
- **Docs**: *Properties* (*Properties tab*).

### 2026-11-28 — Values proposed, several values as a group, a datatype from the range

- **Kernel 0.1.5, repacked again** (the kernel's KReq 4.8–4.9, KD-9 to KD-11). A suggestion lists `values`, what the
  type's concepts have, with how many, the most used first; `PropertyCatalog.datatypeOf` gives a property's
  `rdfs:range` datatype; a group is sorted by namespace, then by name. The archive in `vendor/` and the lockfile's
  integrity change; the workspace and metamodel-studio install the same bytes.
- **The picker** (Req 3.24). Each group by namespace, as the prefixed name shows it, then by name, so that a
  vocabulary's properties stay together: by count, entries moved about from one concept to the next.
- **Suggested for ‹type›** (Req 3.24, DD-50). How many of the type have a property shows while its row is pointed at
  or in use, and stays once its name is clicked, which shows its IRI as a listed property's does. A count beside
  every name made the fold read as numbers.
- **Values proposed** (Req 3.25, DD-51). An empty value — a suggestion's, the add row's, *+ Add a value*'s — lists
  what others of the type have, the most used first, *on 1 of 2*: for text a picker of them, a new value typed last;
  for a link, those first. Added as the others have it, in its language or of its datatype.
- **Several values** (Req 3.26, DD-52). A property's values are a group: the name once with how many, a rule down
  the values, no divider between them, and *+ Add a value* under them unless the shape allows no more. The name
  shown once over rows that otherwise looked like separate properties did not say they were one property's.
- **A property's datatype** (Req 3.27, DD-53). From its shape, else its range: *Is abstract* is *true* or *false*,
  saved as an `xsd:boolean`, a checkbox once listed; it was saved as the text "true". A value's own datatype is kept
  when it is edited; an integer edited was written as text. *property-panel.test, workbench.spec; the kernel's
  property-usage.test*
- **Docs**: *Properties* (*Properties tab*, *Suggested for ‹type›*).

### 2026-11-28 — Suggested properties: what the type has, counted by the kernel

- **Kernel 0.1.5, repacked** (the kernel's KReq 4.8, KD-9). `PropertyCatalog.suggest` gives each suggestion
  `usage`, how many of the model's concepts of the type have it, and `required`, from a shape's `sh:minCount`;
  within a group, required first, then the most used. The archive in `vendor/` and the lockfile's integrity
  change; the version stays `0.1.5`, unpublished. The workspace and metamodel-studio install the same bytes.
- **The picker** (Req 3.24). *Used in this model* listed every property used on any concept, by name. An entry now
  says, at the end of its line, *required* and *on 3 of 4*, and in its tooltip, in words; the required and the
  most used come first.
- **Suggested for ‹type›** (Req 3.24, DD-50). Folded between the list and *+ Add property*, closed at first: what
  the concept has no value of, of what its type declares and what others of its type have, as rows ready for a
  value. A value typed or chosen adds it, and the focus goes on to the next; a link picker takes the focus without
  opening its list (`focusQuietly`). *property-panel.test, property-picker.test, named-picker.test, workbench.spec*
- **Docs**: *Properties* (*Suggested for ‹type›*).

### 2026-11-27 — Shared kernel 0.1.5

- la-gram and the workspace install the same packed kernel release. The migration task records the API
  freeze, clean install, 102 browser checks including Electron, two la-gram-git model checks, and the
  42 browser cases that pass between both editors. [Kernel migration checks](../../tasks/kernel-migration/README.md#verification)

### 2026-11-27 — The Properties tab: a list, and adding from + Add property

- **A list, a row a value** (Req 3.6; design, *Adding a property*). Properties were cards three across, the name
  above each field and a × at the card's far corner: read across and down, a long value cut to a third of the pane,
  the × beside the next card. Now the name is on the left — once for a property's values — the value beside it,
  and a bin at the end of the row, shown when the row is pointed at or in use, named for what it removes
  (*Remove Cost: 100*). The list keeps to 820 px.
- **+ Add property** (Req 3.6). The picker, the value and *Add* took two full-width rows whether or not anything was
  being added. *+ Add property* opens a row on the list's columns; *Add* or Enter adds and closes it, the focus back
  on *+ Add property*; × or Esc leaves it. The picker's list, in the name's column, is sized to its entries (320 px).
  *property-panel.test, workbench.test, workbench.spec*
- **Docs**: *Properties* (*Properties tab*).

### 2026-11-27 — Names and Pictures by presentation folded; pictures in the Image tab

- **Folded** (Req 3.19, 3.20). *Names by presentation* and *Pictures by presentation* took a row a presentation
  context — five or more — in every element's information, whether or not any was used. Each is now a fold, closed
  at first, its title saying how many are set (*Names by presentation 1 of 5 set*), and kept as it is left from one
  element to the next until la-gram is opened again (`_openFolds`, `_renderFold`).
- **Pictures by presentation in the Image tab** (Req 3.20). The element's own pictures sit with its pictures, at the
  foot of the Image tab, under the placement's; an element picked in the model tree has an Image tab for them
  (`_hasContextPictures`). Their errors are said under their own fields. *property-panel.test, workbench.test,
  workbench.spec*
- **Docs**: *Properties* (*Names by presentation*, its own section; the tabs); *Appearance* (*Image tab*, *An
  element's own picture*, with its fields); *Models and views* (a name for executives).

### 2026-11-27 — The canvas toolbar's switches as pictures

- **Switches as pictures** (Req 11.2). *Relationship names*, *Notation only* and *Shapes* were labelled in words,
  as wide as their labels, and on a narrower window the toolbar wrapped onto a second row. Each is now a 26 px
  picture — "Tx" over a line between two ends; a box and a paint drop, struck through while on (read as
  "custom colour removed"); a square, a circle and a triangle, with ▸, ▾ while the row is open — named in its
  tooltip (*Relationship names — show relationships' names on their lines*) and to a screen reader (`aria-label`).
  On is shown pressed, in blue; the *Shapes* row open too.
  *canvas-toolbar.test, workbench.spec*
- **Docs**: *Canvas* (*Tools*: the switches, their pictures; *Relationship names*, *Shapes*); *Appearance*
  (*Notation only*).

### 2026-11-27 — Fit to text; a name shows as much as its box holds, and says when it is cut short

- **Fit to text** (Req 22.13; key design decision 49; design, *Arrange options*). A long name was cut after three
  lines, whatever the size of its box, and a modeller had to guess a size by dragging. *Fit to text* makes each
  placement the size that shows all of its text: *Fit height to text* keeps the width, *Fit width to text* the
  height, and *Fit to text* grows both in the default size's proportions, then no taller than the text needs. Never
  smaller than the default size; about the centre; a container never smaller than what it holds; one undo step.
  From an element's or a figure's right-click menu (the three, for the selected), *Sizes…* (*Each fit to its text*,
  *Change* saying which) and a toolbar button after *Default size*, with ▾ beside it for the same three: the one
  picked fits at once and is what the button does next (width and height at first), marked in the menu. The renderer says whether a text shows at a size (`RdfRenderer.textFitsAt`, laid out as drawn), and
  `fittedSize` in `layout/arrange-geometry.ts` finds the least size by halving. Fitting is asked for, never done on a
  rename: a name shows in every view placing it.
- **A name's lines follow its box's height** (Req 22.14). Inside its shape, a name has as many lines as the box
  holds inside its padding, three at least, so a box made taller shows more of it; text left out — an element's
  name, a figure's text, a relationship's name — ends the last line shown in "…" (`wrapLines`). A group's tab text is
  measured in its font, as the tab is sized, so a name the tab fits is not cut short. The rename box places text set
  at the bottom by the lines the box holds. *notation-shapes.test, arrange-geometry.test, canvas-arrange.test,
  canvas-toolbar.test, rdf-label-editing.test, workbench.test, workbench.spec*
- **Docs**: README; *Canvas* (*Fit to text*, *Sizes…*, the right-click menu, the toolbar's buttons, a name's lines
  and "…" under *Rename in place*); *Stored data* (`la-gram:arrange-sizes`'s `fit`).

### 2026-11-26 — A relationship's type from the property panel; IRIs as links

- **A relationship's *Type*** (Req 4.23; `DiagramCanvas.retypeRelationship`, `relationshipTypeChoices`). An
  element's *Type* in the Properties tab was a choice of types; a relationship's was read-only, its type
  changed only from its line's right-click menu, and not at all for one not drawn in the open view. Now it
  is a choice as an element's is: the relationship types the metamodel permits between its two ends, in
  the order the line's menu proposes them, grouped by category. Drawn in the open view, it changes as the
  line's *Change relationship type…* does; picked in the model tree, in the model, in place (the kernel's
  `retypeRelationship`), recorded on the open view's undo stack. A link stated only as a triple keeps its
  type read-only.
- **IRIs** (Req 3.4, 3.11): the *IRI* button beside *Type* shows the type's IRI alone — not `rdf:type`, the
  property's — and every IRI the panel shows (under *ID*, behind a field's name or a link) that is a web
  address is a link that opens what it names in a new window; the desktop app opens it in the system's
  browser. *property-panel.test, view-canvas.test, workbench.test, workbench.spec*
- **Docs**: README; *Properties* (the IRIs, *Type*, *Change type*). Also *Open beside* in the right-click
  menu lists of *Model tree* and *Canvas*, which the split view's change had left out.

### 2026-11-26 — How to release: `RELEASING.md`, not the documentation site

- *Developing › Releasing* is `RELEASING.md` at the repository's top: it is for maintainers, so it is kept
  with the code and no longer published with the app. The same text — the workflow job by job, the
  server's install, the one-time setup, each release — its examples on to 0.5.0. README's *Releasing
  la-gram* and *Releasing la-gram-git*, a shorter copy of it, are one paragraph pointing there. The
  documentation's pages link to it on GitHub.

### 2026-11-26 — Two views at once: the split view

- **The split view** (Req 24; key design decision 48; `.agents/tasks/split-view/`; `split-view.ts`). A modeller looked
  at one view at a time; opening another replaced it. Now *Split*, beside the *View* list's ＋, puts a second pane
  beside the first — *Side by side* or *One above the other* — showing the same view, then any other: a diagram, a
  catalog or a matrix, and one view in both. The divider is dragged (each pane at least 15%), moved with the arrow
  keys or reset by a double-click; the orientation and its place are remembered. The pane last pressed is the pane in
  use, marked in the accent colour, and everything about the open view follows it — the *View* list, *Back* and
  *Forward* (each pane its own history), undo (each its own steps), the keys, the canvas toolbar, the palette, the
  panels, search, export. *Open beside*, from a view's right-click menu in the model tree and a view reference's on
  the canvas, opens a view in the other pane. A change in either pane, a panel, a collaborator's or Git's shows in
  both; a view deleted closes its pane; another model opened closes the split. *Sync selection* (on by default)
  outlines, dashed, in the other pane what is selected in the pane in use. Each pane has its own canvas; the one not
  in use takes no keys, no clipboard and none of the events about the open view, and is drawn from the store after
  each change — checked in the browser: Delete in the pane in use leaves the other view as it was. *split-view.test
  (the frame; the workbench), view-canvas.test, model-explorer.test, mount-ui.test, workbench.spec*
- **Docs**: README; *Models and views* (*Two views at once*); the specification's Requirement 24.

### 2026-11-26 — A loader while something large opens

- **The loader** (Req 11.13; key design decision 47; `busy.ts`). Opening a large model or diagram held the page for
  seconds with nothing to show it was working. Now a spinner and what is opening — *Opening shop.trig…*, *Opening
  Landscape (2,941 shapes)…* — are over the workspace until it is open: for opening a model (*File › Open…*, from Git,
  from a link), importing an ArchiMate exchange file, and opening a diagram of 500 shapes and lines or more from any
  of the ways in. The loader is painted before the work starts, and turns while it runs (Chrome's screencast, frame by
  frame, during a 2.5 s draw); it fades in after a quarter of a second, so a quick open does not flash it. A smaller
  diagram opens at once, as before. *busy.test, workbench.test, workbench.spec*
- **Docs**: README; *Files* (*Open*), *Models and views* (*Open a view*).

### 2026-11-26 — What a Git action did stays on screen until closed

- **Kept until closed** (Req 18.31). A Git result — *Committed abc12345 to … — https://…*, a pull's outcome, a merge's
  conflicts, a refusal — went after four seconds (eight for an error), often before it was read, and with it the
  commit's address. Now every message the Git module gives stays in the corner until its × closes it; several stack.
  *Pulling … from …*, a step on the way, still goes by itself. *dialogs.test, git-module.test*
- **Links in messages.** A web address in any message is a link, opened in a new tab (the desktop app opens it in the
  browser). Only http(s); a full stop or a comma after it is left out; the rest stays text. *dialogs.test*
- **Docs**: README; *Git storage* (*Messages*).

### 2026-11-26 — Save to Git from the Git tab

- **Save to Git in the Git tab** (Req 18.25). The tab offered *Check for remote changes*, *Pull from Git* and *Git
  settings…*; committing meant going to *File › Git*. Its first button is now *Save to Git*: the menu's action itself,
  asking for the commit message as the menu does, committing to the bound repository, branch and file. Enabled
  whenever the model is bound and no Git operation is running — in a shared room and with conflicts too, as the menu
  offers it. *git-sync.test, git-module.test*
- **Docs**: README; *Git storage* (*Git status and regular checks*).

### 2026-11-26 — Drawing order: to the front, to the back

- **What is drawn above what is saved** (Req 22.11, 22.12; key design decision 46; `.agents/tasks/drawing-order/`). A
  view's shapes were drawn in the order the store returned them, by IRI hash, and a moved shape went on top until the
  next reload, so two overlapping shapes could swap after a save. Now a node's `arch-vis:zOrder` (core-vis 0.10,
  linked-archi-meta's DD-45) orders it among the shapes in its place, the same in every window and tool; a move keeps
  the order. *drawing-order.test, rdf-ordering.test*
- **The four** — *Bring to front*, *Bring forward*, *Send backward*, *Send to back* — for the selected elements and
  figures: the right-click menu (one of several selected keeps the selection, with or without folders), the canvas
  toolbar's *Order* menu, and Ctrl/⌘+Shift+], Ctrl/⌘+], Ctrl/⌘+[, Ctrl/⌘+Shift+[. A step goes past the next shape it
  overlaps. One undoable step; said only when nothing changes. *drawing-order.test, canvas-toolbar.test,
  workbench.test, workbench.spec*
- **New placements in front of what they overlap**: from the palette, the tree, *Append*, a paste or *Duplicate*, and
  one taken into a container. Over nothing, nothing is written. *drawing-order.test, canvas-clipboard.test*
- **The ArchiMate exchange import** keeps the file's order as zOrder where nodes in one place overlap (Req 13.1).
  *archimate-importer.test*
- **Kernel `0.1.5-k02b.1`**: the K02b candidate with drawing order, packed from kernel `a9f0b38` as `k02b.0` was, and
  pinned in la-gram and the workspace. A figure's right-click menu on one of several selected no longer offers *Move
  to folder…*: a figure is in no folder.
- **Docs**: README; *Drawing on the canvas* (*Order*, the right-click menu, the toolbar), *Keyboard and mouse*,
  *File formats*; the in-app *Keyboard shortcuts*.

### 2026-11-26 — Search on the canvas and in the RDF panel

- **The diagram's search** (Req 23.1–23.5; key design decision 45; `.agents/tasks/search/`). Ctrl/⌘+F, or 🔍 in the
  canvas toolbar, opens a find bar over the diagram: it finds the open diagram's elements and relationships by name
  and by type's name ("application component" finds every one), and notes, groups, shapes and view references by
  their text. Every match is outlined, the current one selected and scrolled into view; Enter and Shift+Enter, or
  ↑ ↓, step through them in reading order; *Select all* selects them all; "4 more in other views" opens the model
  tree filtered by the same text. An edit, undo, a collaborator's change or another view searches again. The
  desktop app had no find, and the browser's reads the page, not the diagram. *canvas-search.test, find-bar.test,
  canvas-toolbar.test, workbench.test, workbench.spec*
- **The RDF panel's search** (Req 23.6). 🔍 in its header, or Ctrl/⌘+F in the panel: every match in the text shown
  highlighted, the current one scrolled to, case ignored unless *Aa*; searched again whenever the text changes. The
  matches are painted with the browser's highlights, so the panel's text and its click-to-select are as they were.
  *text-search.test, rdf-panel.test, workbench.spec*
- **Ctrl/⌘+F** (Req 23.7): the RDF panel's search in it, the model tree's filter in the tree, the diagram's elsewhere
  while a diagram is open — or, with nothing focused, where the pointer was last pressed. The browser's own stays
  in the SPARQL editor, over a catalog or a matrix, and under a dialog. *model-explorer.test, workbench.test*
- **Docs**: README; *Drawing on the canvas* (*Search*), *RDF panel* (*Search*), *Model tree*, *Keyboard and mouse*.

### 2026-11-26 — The Graph tab zooms as far for a mouse as for a trackpad

- **The wheel's zoom** (Req 17.14; design, *Relationship graph*). On Linux with a mouse the Graph tab zoomed 0.8% a
  notch — about 90 notches to zoom in twice as far — and on a Mac's trackpad sixteen times over in 1 000 px of
  scrolling: the drawing library takes a wheel whose events are all one size for notches, each a fixed small step,
  and any other wheel pixel by pixel, and the panel slowed both by 0.3. la-gram now zooms each event by its length in
  pixels: a notch 15–18%, 1 000 px of a trackpad four times, a pinch as far as the fingers spread, no event more
  than 1.41×. *wheel-zoom.test, workbench.spec*
- **Docs**: *Relationship graph* (*Navigate*).

### 2026-11-26 — Line shape: one line, or a few, routed as chosen

- **Line shape** (Req 22.9, 22.10; key design decision 44; `.agents/tasks/line-shape/`). A modeller could route
  every line of a view, or of the selected elements, but not tidy one line. *Line shape* gives the selected lines a
  shape in one undoable step, written as their route (`arch-vis:points`), so every tool reading core-vis draws it:
  ***Straight*** (the bends out, centre to centre, as a new line), ***Right angles*** (the router, around the
  elements, the other lines staying), ***Horizontal first*** and ***Vertical first*** (one bend at the corner of the
  two centres; straight between facing sides where the corner would fall inside one). From a button in the canvas
  toolbar, after *Arrange relationships*, with a menu of the four with their pictures, enabled when a line is
  selected; and from a line's right-click menu, for it or for every line selected with it. Lines ending on a line or
  on their own element, held by a collaborator, or — but for *Straight* — between placements that overlap are left as
  they are, and said. *line-shapes.test, canvas-arrange.test, canvas-toolbar.test, workbench.test, workbench.spec*
- **Kept lines in the router** (Req 22.2; design, *Arrange options*). `routeOrthogonal` takes the lines it is not to
  route: it weighs crossing them, docks beside their ends — a bent one in the order of the bent lines, so neither
  crosses the other — and runs beside them in a gap; it never moves them. With none it routes as before.
  *Arrange relationships* on a selection now passes the view's other lines, so the lines of a few elements no longer
  dock on top of, or run along, the lines around them; and it routes the selected lines too — with only a line
  selected it routed every line of the view, and its dialog offered no choice. *orthogonal-router.test,
  canvas-arrange.test*
- **Later**: a shape the line keeps — routed again when an element moves — and curved lines, once core-vis has a term
  for how a line is routed (*Queued next*).
- **Docs**: README; *Tidy a diagram* (*Give a line a shape*), *Diagrams* (the line's right-click menu).

### 2026-11-25 — la-gram on GitHub: one workflow releases la-gram and la-gram-git; the server installs releases

- **GitHub only** (Req 15.12; key design decision 43). la-gram's repository is https://github.com/linked-archi/la-gram,
  with its history (`.agents/tasks/github-move/`). `.gitlab-ci.yml` is gone: `.github/workflows/la-gram.yml` builds,
  tests and releases both products. la-gram's menu (*Source code*, *Report a problem or an idea*, *Every release, on
  GitHub*), its version pages (the Release at its tag, the source at its tag, the alpha's commit), the documentation's
  footer and links, and la-gram-git's `package.json` and image labels name it. The build takes the commit for the
  version's page from GitHub's `GITHUB_SHA`, none on a tag. *version-page.test, help.test*
- **la-gram's release** (Req 15.8, 15.11). A tag `la-gram-v<version>` makes the GitHub Release, once its reviewer
  approves in the environment `production`: the five desktop apps, the web app with its documentation as one file,
  their sums and an attestation of each. app.linked.archi installs the newest release and the alpha itself, only a
  file whose attestation says this workflow built it from the release's tag or `main` (`ops/pull-deploy/`): no job
  connects to the server, and no key to it is kept. *pull-deploy.test*
- **la-gram-git's release** (Req 20.9). A tag `la-gram-git-v<version>` (checked against its `package.json` by
  `version`) publishes the one packed file, once approved in the environment `la-gram-git`: to npm with provenance,
  by trusted publishing — its first publish by `NPM_TOKEN`, that environment's only secret, deleted after — and as
  `ghcr.io/linked-archi/la-gram-git`, built on GitHub's amd64 and arm64 runners and tagged with the version, its
  major version and `latest`. *pull-deploy.test, package.test*
- **Docs**: README (*Releasing la-gram-git*, *Releasing la-gram*), *Developing › Releasing* (the workflow job by job,
  the server's side, the setup, each release), *Hosting the web app*, *Container image*, *la-gram-git in CI*,
  `ops/pull-deploy/README.md`. `release-pipeline.test`, which read `.gitlab-ci.yml`, is gone; what it checked of the
  operating page moved to *pull-deploy.test*.

- **2026-11-24 — shared kernel migration (KM-1–15; Req 1.9).** Model and asset imports now use the pinned kernel
  package. Web/Electron compile its TypeScript, the CLI bundles it, and all targets copy its assets. App-dependent
  tests remain here; shared tests live in the kernel. The migration manifest names every removed copy and its
  destination, and `api-usage.md` inventories the exported names used by the app. *kernel-package.test*, the
  existing unit/browser suites, CLI checks and workspace *verify-interoperability.mjs* verify the transition.
  Documentation now describes package ownership, not a second asset synchronizer.


### 2026-11-23 — la-gram's documentation links are absolute

- *la-gram documentation* in la-gram's menu and About, and the documentation links of *Keyboard shortcuts*
  and *Download the desktop app…*, open the published documentation wherever la-gram runs:
  https://app.linked.archi/la-gram/docs/, and from an alpha build https://app.linked.archi/la-gram-alpha/docs/
  (`laGramDocs`, by `BUILD.channel`). They followed the app's address before, so an installation on another
  host had to serve the site itself (Req 15.5). *Third-party licences* stays the file beside the web app.
- Tests: *help.test*, *workbench.spec*. Docs: *User guide* (la-gram’s menu), *Hosting the web app*.

### 2026-11-23 — unit tests: 20 s a test

- `vitest.config.ts` sets `testTimeout: 20_000`. The CI `test` job failed three tests at Vitest's 5 s
  (*workbench.test*: importing an ArchiMate exchange file, switching metamodel; *relationship-ranking.test*:
  after a 3.2 business process): 2–3 s on a developer's machine, past 5 s on the shared runner, which ran
  the suite in 514 s. A test that hangs still fails.

### 2026-11-23 — ArchiMate's relationship hints name ArchiMate's classes

- **The bundled ArchiMate ontologies, refreshed from meta** (linked-archi-meta's DD-40): the domain and range hints
  of 4.0's Composition, Aggregation, Association and Specialization, and of every one of 3.2's relationships, name
  ArchiMate's own classes, where they named `arch:Element`. What la-gram offers is unchanged: the relationship tables
  decide for both versions (Req 4.2), and ArchiMate's order of proposal lists every relationship, so no hint orders
  one. No ArchiMate relationship names a core class now, so the comments in `class-hierarchy.ts` and
  `relationship-manager.ts`, and the design, no longer give one as the example of a type a table governs whatever
  its hints name.
- The assets (`archimate4-onto.ttl`, `archimate3.2-onto.ttl`) and both comments are the kernel's too, file for file.
  No test changed; the suite passes as it was.

### 2026-11-22 — A language's relationship types for its own elements

- **Between two languages, the core's types** (Req 4.2, 4.21; linked-archi-meta's DD-40): connect, change type and
  the "+" menu no longer offer a language's relationship type between one of its elements and another language's.
  With C4 and EDGY loaded beside ArchiMate, C4's *Uses* and EDGY's *Enterprise Relationship* were offered between an
  ArchiMate component and an EDGY capability, and because a language's type was permitted the core's were not, so a
  line drawn so could not be changed to one of them. Now the core's are offered there, in change type too.
- **Why they were offered.** EDGY's *Enterprise Relationship* is abstract, the superclass of its Link, Flow and Tree,
  and was read as a type with no hints, which admitted every pair. C4's `uses` named `arch:Element`, which matches
  any element. Now an abstract relationship class (`arch:isAbstractClass`) is never offered, as the palette never
  listed one, and a type no shape covers whose hints name only core classes, or none, relates only its own
  metamodel's elements (`model-manager/own-metamodel.ts`): the documents a loaded manifest names as its concepts,
  and what they import; else the document that declares it; else its namespace. An extension's type that names its
  own class at one end and `arch:ModelConcept` at the other, a decision's *Modifies*, still relates any concept there.
- **In meta** the languages name their own classes: C4's `uses` (the Structurizr extension adds its nodes),
  Basic's `connection`, Backstage's ownership, TechDocs delegation and scaffolding, and BPMN Lite's sequence flow and
  data association. C4's and Backstage's relationship shapes list their pairs as ArchiMate's do, the qualified
  relationship and the direct triple alike, so validation rejects such a line too, and la-gram reads them as
  relationship tables (`relationship-table.ts`). Backstage's Dependency is then offered from a Component or a
  Resource to an entity of any kind, as its shapes permit; validation warns where the target is not a Component
  or a Resource.
- **Basic's Connection** relates Basic's three element types, no longer any element, and is no longer generic.
  Basic now publishes an order of proposal, Aggregation, Connection, Association: from a group node to a node
  Aggregation is drawn first and the menu asks, and between two nodes Connection comes before Association.
- The assets (`basic-onto.ttl`, `basic-tax.ttl`, `basic-metamodel.ttl`; `core-onto.ttl` and `core-notation.ttl`,
  whose notes now cite DD-40, into which meta folded DD-43), `relationship-manager.ts`, `own-metamodel.ts`, the
  comments in `relationship-table.ts`, `class-hierarchy.ts`, `interfaces.ts`, `catalogue.ts` and `bundled-assets.ts`,
  `cross-language-relationships.test.ts` and `relationship-manager.test.ts` are the kernel's too, file for file.
  *cross-language-relationships.test, relationship-manager.test, basic-metamodel.test*

### 2026-11-22 — Questions about dependencies, across languages

- **Two core questions** (Req 16.4; linked-archi-meta's DD-44): *What depends on this element?* and *What does this
  element depend on?*, under *Analysis* in the SPARQL tab's *Questions* menu. Each follows, one or two steps out,
  every predicate a loaded language declares a subproperty of the core's `arch:dependsOn`, and of
  `arch:dependencyOf` read the other way — ArchiMate's serving, TOGAF's used by — reading the alignment from the
  metamodel, as no reasoner runs here. A row is the concept, how many steps away, the concept between and the
  predicates followed.
- **The bundled languages aligned**: ArchiMate 4.0's and 3.2's `serves` are subproperties of `arch:dependencyOf`,
  the decision extension's `dependsOn` of `arch:dependsOn` (also TOGAF, UML, Backstage and LeanIX in meta, which
  la-gram loads from there). Nothing on the canvas reads `rdfs:subPropertyOf`, so drawing and the offered
  relationships do not change. A model must not be saved with a reasoner's inferred `arch:dependsOn` triples:
  la-gram opens each as a Depends On (Req 4.22), as DD-44 says.
- Each answers 350 000 triples within the 1 s limit of the timing test. The assets (`archimate4-onto.ttl`,
  `archimate3.2-onto.ttl`, `arch-decision-onto.ttl`, `core-questions.ttl`) and `questions-bench.test.ts` are the
  kernel's too, byte for byte.
  *questions.test, questions-bench.test, workbench.test, workbench.spec*

### 2026-11-22 — Depends On: the core's dependency between concepts no language relates

- **A fourth core relationship type** (Req 4.21, 3.23; linked-archi-meta's DD-40, core 0.7.0): `arch:DependsOn`,
  its predicate `arch:dependsOn` and the inverse `arch:dependencyOf`, from a concept to one it needs. Between two
  elements no loaded language relates, or an element and a view, connect, change type and the "+" menu offer
  *Association*, then *Depends On*, then *Has Part* and *Refines* (`CORE_ORDER` in `relationship-manager.ts`). Until
  now a model could relate concepts of different languages only by an association with no direction, or by a part
  or a refinement; an impact question follows a dependency's direction.
- **Drawn dashed** (Req 2.25): the core notation draws it as a dashed line with an open arrowhead at the concept
  depended on, so it is not taken for Has Part or Refines, drawn solid. Nesting does not draw it.
- **Written the other way round**: a file's bare `arch:dependencyOf` triple opens as a Depends On from the dependent
  to what it needs, its `arch:dependsOn` stated, as any declared inverse is read (Req 4.22).
- The assets (`core-onto.ttl`, `core-notation.ttl`), `relationship-manager.ts` and the comments naming the core's
  types in `bundled-assets.ts`, `notation-resolver.ts` and `interfaces.ts` are the kernel's too, file for file, with
  the palette and session tests. la-gram's `catalog.ttl` still says core 0.6.0 until meta's catalogue is generated
  again.
  *palette-generator.test, relationship-ranking.test, model-session.test, view-canvas.test*

### 2026-11-22 — The core notation draws the core's three relationship types; nesting may stand for Has Part

- **A descriptor for each core type** (Req 2.25, 4.21; linked-archi-meta's DD-42): the core notation,
  `core/core-notation.ttl`, described Refines only. It now describes the three: Association a solid line with
  nothing at either end, Has Part and Refines a solid line with an open arrowhead at the target. They are the lines
  Req 2.25 gave them, so nothing is drawn differently; stated as data, every tool that reads the notation draws them
  alike.
- **Nesting may stand for Has Part** (Req 3.12, 3.23): its descriptor has `arch-vis:nestedEnd arch-vis:TargetEnd`,
  the part inside the whole. A view's reference dropped into an element's box offers *Has Part* (the element having
  the view as a part), then *Refines*, then *None*; an element dropped into one no loaded language relates it to is
  offered the same two, Has Part first. Where a language relates the two, its own relationships are offered, as
  before. A Has Part the model already has between a container and what is nested in it is shown by the nesting,
  with no line, and the drop asks nothing.
- `arch:Element` and `arch:QualifiedRelationship` get no core descriptor: one would reach every class that nothing
  nearer describes, and replace the built-in look of every language that publishes no notation.
- The asset is the kernel's too, byte for byte, and so are the comments in `bundled-assets.ts`,
  `notation-resolver.ts` and `palette-generator.ts` and the palette test.
  *palette-generator.test, view-canvas.test, workbench.spec*

### 2026-11-21 — A view is a model concept on a diagram: its references its placements

- **A reference is its view's placement** (Req 3.23; `.agents/tasks/views-as-concepts/`, VC-1–11, VC-DD-1–8), as an
  element's box is the element's: a view is a model concept, and a reference had been drawing that pointed at one —
  no relationship ended on it, nesting it meant nothing, the panel showed a figure. It is still drawn as a figure,
  and wherever a concept is asked for it now answers with its view.
- **Selected, the view** (VC-1, VC-10): the panel shows the view — its information, *Properties*, *Analysis* (its
  relationships) and *Appears in views* — with the reference's own *Text*, *Opens*, *Appearance* and *Image*; the
  tree reveals the view's row, which carries the *In the open view* dot and *Select on canvas* while the open
  diagram references it. Selecting the view elsewhere selects its references. Pointed at another view, the panel
  follows. F2 and *Rename* rename the view, every reference to it with it (VC-2); its own text is the panel's.
- **Relationships with a view** (VC-3, VC-4, VC-9): *Connect* on its pad, or a line drawn to or from it, draws a
  relationship whose end is the view — the view's class its type for the rules, so where no language relates the
  two, the core's Association, Has Part and Refines (Req 4.21). Made, a reference draws its view's relationships
  to what the diagram shows. Pointed at another view, it loses the old view's lines. A note's line to it stands
  for no relationship, as before.
- **Nesting** (VC-5): dropped into an element's box, it asks what that stands for — *Refines*, the view refining
  the element, shown by the nesting. The answer is the notation's: linked-archi-meta has a **core notation** now,
  `core/core-notation.ttl`, bundled with the core (`coreNotation`), consulted after every language's default set
  and never the active one (Req 2.16). Its Refines draws as before, solid with an open arrowhead.
- **Zoom in** (VC-6): an element or a relationship a view refines (`arch:refines`, or `arch:refinedInto` from a
  file) offers *Zoom in* on its pad — the view opens, or a menu lists several — and *Zoom in: …* in its menu,
  whether or not a reference is drawn; Back comes back (`ViewManager.viewsRefining`, `open-view`).
- **Deleting** (VC-7, VC-8): deleting a view deletes the relationships with it, everywhere, and the confirmation
  counts them beside the references; a reference's *Delete view from model…* deletes its view so. Taken off the
  view, the view and its relationships stay.
- **Copy and paste** (VC-11): a relationship with a view, copied with both placements, ends on that view when pasted
  in the same model; into another model it is left out, the reference a note.
- The model-manager and metamodel-manager parts and the asset are the kernel's too, file for file (VC-DD-8).
  *view-manager.test, palette-generator.test, bundled-assets.test, clipboard.test, view-canvas.test,
  rdf-rule-provider.test, rdf-label-editing.test, property-panel.test, model-explorer.test, workbench.test,
  workbench.spec*

### 2026-11-21 — A figure's text can be emptied

- **Emptied text** (Req 3.13, 3.23): neither the property panel's *Text* nor the canvas (F2) took an empty text —
  the panel put the name back, and a view reference emptied showed its view's name — so a figure, once given text,
  could not be made blank. Now a note's, a group's or a shape's text emptied goes, and a view reference's is
  written empty (`""@en`): each draws nothing, one undoable step. A reference with none of its own still shows its
  view's name, held greyed in the panel's *Text*; × beside a text of its own takes it away to show that name again.
  `addFigure` writes an empty text given it, so copying the view keeps a blank reference blank; an edit of a
  property replaces an empty value as any other (`editProperty`). The model-manager change is the kernel's too.
  *view-manager.test, view-canvas.test, rdf-label-editing.test, property-panel.test, workbench.test*

### 2026-11-21 — View references: made from the tree, opened, re-pointed, named after their view

- **Making one** (Req 3.23; `.agents/tasks/view-references/`, VR-1–3): a view's row dragged from the model tree
  onto the open diagram makes a reference to that view where it is let go — on the diagram, or inside the element's
  box, the group or the shape under the pointer — one undoable step, selected; the tree's *Reference in the open
  view* makes one at the centre. It is made as any figure is (`addFigure`, in the figure-create command), 120 × 55
  with no text of its own, so undo, collaboration and nesting come as for a note. Only a diagram takes one; the open
  view's own row makes nothing on its own diagram and, let go there, a toast says why. `explorer-drag-start`
  carries the row's kind; `DiagramCanvas.startCreateReference`, `placeReference`.
- **Its text** (VR-4): with none of its own it shows the name of the view it opens, as that name is now — a name
  written on a view redraws the references to it in the open diagram (`ViewManager.referencesTo`, from the store's
  changes), so a rename in the tree, the panel or by a collaborator shows at once. F2 or the panel's *Text* gives it
  text of its own; emptied, the view's name again; the panel shows the view's name greyed while it has none.
- **Opening and changing its view** (VR-7, VR-8): double-click, *Open view* on its pad and in its right-click menu,
  and the panel's *Open* open the view it opens (`open-referenced-view`); a double-click no longer edits its text,
  F2 does. One whose view is not in the model says so. The panel's *Opens* — the view's name, *Open* and *Change…*,
  the model's other views by kind — points it at another view in one undoable step, `ViewManager.setReferenceView`,
  its quads read first (`setReferenceViewQuads`): the view it opened leaves the holder with its last reference there.
- **Deleting a view others reference** (VR-10): the confirmation says what goes with it — "3 references to it, in 2
  other views, are deleted with it." With another diagram open, the deletion is now a step on its undo stack, and
  undo brings the view back with its references; the open diagram drops the references to it at once, where it
  kept drawing them until it was next redrawn, and the toolbar's *View* list follows an undone or redone deletion.
- **Referenced from** (VR-11): a view's information tab lists the views holding a reference to it, from its
  `arch:inView`, each opening that view.
- **Nesting and lines** (VR-5, VR-6): the figure rules, unchanged, now held to a reference by tests — it goes inside
  an element, a group or a shape and holds nothing; lines from and to it stand for no relationship.
- **The right-click menu on figures**: right-clicking a group, a note, a shape or a reference opens la-gram's menu, as
  the guide said it did; it had opened the browser's. A reference's starts with *Open view*; drawing gets none of the
  model's entries — *Move to folder…*, *Show in model tree*, *Delete from model…*.
- The model-manager part (`interfaces.ts`, `view-manager.ts`, its test) is the kernel's too, file for file (VR-DD-6).
  *view-manager.test, view-canvas.test, model-explorer.test, property-panel.test, rdf-label-editing.test,
  rdf-rule-provider.test, workbench.test, workbench.spec*

### 2026-11-21 — A reference to another view: drawn, imported, kept with its view

- **References to other views** (Req 3.23, 13.4; DD-42): a reference to another view, which the ArchiMate
  converter writes as an `arch-vis:ViewReferenceNode` since core-vis 0.9 (it wrote a note before), was not
  drawn at all once typed so: la-gram drew a node standing for no element only as a group, a shape or a
  note. It is now a fourth figure, a *view reference* (`FigureKind` `reference`, its view `FigureInfo.view`),
  drawn as a blue-grey box with a small view in its top left; selected, the panel says *View
  reference* and which view it opens. It holds nothing, and is edited as a note is. Its view is presented in
  the view holding it (`arch:inView`), written with the first reference and taken with the last; deleting a
  view deletes the references to it, undoably; *Duplicate view* and paste copy one, and one pasted into a
  model without its view is a note. An Exchange file's `Label` with a `<viewRef>` naming one of its views
  imports as a reference, wherever it is drawn; one naming none is a note. The bundled core-vis and its
  shapes are 0.9 and 0.5.0, from a local linked-archi-meta checkout. The model-manager change is the
  kernel's too (`linked-archi-kernel`, L01's rule). *view-manager.test, archimate-importer.test, appearance-render.test*

### 2026-11-21 — Model settings shows where the model is kept in Git, and the Git account

- **Model settings' *Git* part** (Req 18.30): with Git storage on, *Model settings* ends with *Address* — the
  bound file on its branch as the host's page addresses it, `…/blob/main/models/shop.ttl` on GitHub,
  `…/-/blob/main/…` on GitLab, which *Open from Git…* reads back as the same file (`fileLink`, beside
  `parseRepositoryLink`) — and *Your Git account*, as *Settings › You* shows it, its hint saying whether it is
  recorded with the edits. A model not in Git shows *Not in Git*. The Git module gives the part
  (`MountedUi.addModelSettingsInfo`, `git-model-settings.ts`), so a build without Git has none, and stopping
  the module takes it away; mount-ui shows what a module gives read-only and applies none of it.
- **Read-only fields** (`FormField.readOnly`): shown to select and copy, unlike a `disabled` one, and never the
  field focused first. *You*'s *Git account* is one now.
- Tests: *git-model-settings.test* (bound, not in Git, no account, not recorded), *link.test* (the file's
  link, read back), *git-module.test* (the part on a bound model; gone when stopped), *dialogs.test* (a
  read-only field), *workbench.test*, *git-merge.spec* (the address in the dialog, read-only). Docs: *Models
  and views* (*Model settings › Git*), *Git* (*Save to Git*, *Who commits*), *Settings* (*You tab*).

### 2026-11-20 — who made a change: the user and their Git account; the alpha beside the release

- **The provenance names the user** (Req 9.16; key design decision 39): the IRIs read as what they are,
  `{ns}provenance/edit-{uuid}` and `{ns}provenance/user-{digest}` (`mp:edit-…`, `mp:user-…`); the id stays
  opaque. A user is a `prov:Person` with `schema:name`, `schema:email`, and their Git account —
  `schema:sameAs` its page, `schema:alternateName` its username; the digest is of the account's page, else
  the address, else the name, so one user is one resource on every machine and the IRI carries nothing
  personal. What is known of the user when an activity starts replaces what the model had. Meta's *IRI
  Minting*, *Provenance of edits*, and DD-27 say the same. Decision confirmed on 2026-11-20.
- **The Git account** (Req 18.29; key design decision 41): with a token for a host, la-gram reads the account
  it acts for (`GET /user`, GitLab and GitHub), once a session, in the background, and keeps it with the
  personal settings. *File › Settings… › You* shows it (*Git account*), uses its name when none is given, and
  records it with the edits unless *Record my Git account with my edits* is unticked.
- **Who commits**: *Save to Git* and the other Git writes set the commit's author from *You* — GitLab's
  `author_name` and `author_email`, GitHub's `author` (only with both) — the token's owner the committer, so
  the History tab names who wrote a change. A checkpoint's author is *You*'s name, else the Git account's,
  else the collaboration name (Req 9.10).
- **Who made each change** (Req 9.14): the diff by element gives each change the edit its later version
  records — who, when, with which la-gram — where that record is new, so a change made in a text editor names
  nobody. The History tab shows it beside the concept (*by Ada Lovelace, 20/11/2026, 16:40:31*), with the
  account and the tool on hover; a merge request's description adds *— changed by Ada Lovelace, 2026-11-20
  16:40 UTC*.
- **The alpha** (Req 15.10; key design decision 40): `package.json` says `0.3.0-alpha` — `alpha` because
  pre-release labels sort as text, and `0.3.0-snapshot` would sort after `0.3.0-rc.1`. On the default branch,
  `web` builds for the channel `alpha` (`LA_GRAM_CHANNEL`), and `alpha-deploy` copies the app and its
  documentation to `/la-gram-alpha/` (`LA_GRAM_DEPLOY_PATH-alpha`) and its version's page to
  `/la-gram/v0.3.0-alpha/`, which names the commit it was built from; while `package.json` says a release it
  deploys nothing. The alpha keeps its `localStorage` under `alpha:` and its checkpoints in
  `la-gram-history-alpha` (`storage-scope.ts`): one origin with the release, it would otherwise share and
  overwrite the release's settings, tokens, bindings and checkpoints. The server's nginx site has the
  `/la-gram-alpha/` location; the environment `alpha` and the deploy variables scoped to it are set up once
  (*Releasing*, *Before the first release*). Decision confirmed on 2026-11-20 (the path
  `/la-gram-alpha/`).
- Tests: *provenance.test* (the IRIs, a user by their account, details replaced), *model-diff.test* (who made
  a change; none where the record is old; the Markdown), *providers.test* (the author on GitLab and GitHub,
  the account), *git-accounts.test*, *git-module.test* (the account read once, the author),
  *workbench.test* (*You*: the account, its name, the switch), *storage-scope.test*, *version-page.test*,
  *release-pipeline.test* (the alpha jobs, the version). Docs: *Settings* (*You tab*), *Properties*,
  *History*, *Git*, *File formats and vocabulary*, *Hosting the web app*, *Releasing*.
- Not tried: the pipeline's alpha jobs on GitLab, and the nginx location on the server.

### 2026-11-20 — who changed what, and when: the provenance of edits

- la-gram records who changed a concept, when and with which la-gram, as it is edited, inside each edit: the
  store hands what a local edit changed to `EditProvenance` (`model-manager/provenance.ts`) at the end of its
  outermost write, so the stamps are part of its undo step and its notification (Req 9.16; key design
  decision 39; meta's DD-27, *What a modeller records of its edits*, and *IRI Minting*, *Provenance of edits*).
  - On the concept — the model, an element, a relationship, a view: `dcterms:created` and `dcterms:modified`,
    shown on the Properties tab as any property; a value set by hand stays.
  - In the provenance graph: the editing activity that last changed it (`prov:wasGeneratedBy`) and when
    (`prov:generatedAtTime`); the activity — one person's edits in one la-gram, from opening or saving to the
    next save, `{ns}provenance/{uuid}` — with its times, la-gram at its version
    (`https://app.linked.archi/la-gram/v{version}`) and the person (`{ns}provenance/{digest}`).
  - Minimal: an activity no concept names any more is removed in the same edit, with a person or a la-gram
    version nothing names.
  - Not recorded: opening, importing, a new model, undo and redo, merging, pulling, restoring a version, a
    namespace move, a collaborator's changes (`ObservableRdfStore.withoutStamps`, origins).
- *File › Settings… › You*: the name and email recorded with your edits; without them, the collaboration name
  in a room, else nobody.
- The save puts every `prov:` statement, and what a PROV class types, in `{ns}graph/provenance` — a converted
  model's run, which went into the semantic graph, too; Turtle writes `{ns}provenance/` as `{p}p:` (`mp:`), and
  `la-gram-git check` counts `provenance` among the kinds.
- The property panel shows it read-only, *Last changed* (*20 Nov 2026, 16:40 · by Ada · with la-gram 0.3.0*),
  and offers no `prov:` property (`prov:wasDerivedFrom` was offered). The RDF panel's *provenance* switch
  leaves it out of the panel and its download. The diff by element — History, merge request descriptions —
  leaves the stamps and the provenance out of what changed (they had read as an activity added and every
  concept changed). A merge takes the later `prov:generatedAtTime` and `prov:endedAtTime` and the activity
  that ended later, never a conflict (`settleEditProvenance`).
- `schema:` is bound to `https://schema.org/`, the form la-gram and the converters write: a folder's name and
  entries, a picture, la-gram and a person are written `schema:name`, `schema:SoftwareApplication`. A model with
  folders saved before is written once differently (`la-gram-git fix` rewrites it); it reads the same. Decision
  confirmed on 2026-11-20.
- The web build writes this version's page, `v{version}/index.html` (`scripts/version-page.mjs`), with its
  JSON-LD; `web` checks it, and `web-deploy` keeps every earlier version's (`--filter='P /v[0-9]*/'`).
- Tests: *provenance.test* (stamps on the concept and in the provenance, a shape's change to its view, undo and
  redo, one activity a session and the unnamed removed, not an edit, a value set by hand, a deletion, opening,
  the TriG graphs, the merge), *model-diff.test*, *property-panel.test*, *rdf-panel.test*, *workbench.test*
  (*Settings › You*), *git-module.test*, *release-pipeline.test*, *workbench.spec* (a save with its
  provenance, *Last changed*, the Properties tab's *Created* and *Modified*, *You* among the tabs). Docs:
  *Properties* (*Last changed*), *Settings* (*You tab*), *The RDF panel* (*Provenance*), *Files*, *File formats
  and vocabulary*, *History*, *Hosting the web app*, *Releasing*. Verified: type checking, all 2,758 unit tests
  and all 94 browser tests pass; `npm run build` (with `v0.2.0/index.html`), `npm run docs:build`.

### 2026-11-20 — Save writes TriG; Ctrl/⌘+O and +S; the File menu in sections and submenus; a view copied to the clipboard

- *File › Save* writes **TriG**, the model in its graphs (`{ns}graph/model`, `semantic`, `views`), which Turtle
  flattens, at about the same size; Turtle is an entry of *Save as ▸* (Req 9.8; design decision 37).
- **Ctrl+O** and **Ctrl+S** (⌘O, ⌘S on a Mac) are *File › Open…* and *File › Save*, anywhere but under a dialog,
  in place of the browser's own; a field being typed in is left first, so what it holds is saved (Req 11.10).
  *Keyboard shortcuts* lists them under *Files*.
- **The File menu** is in sections, each entry with an icon drawn for la-gram (`ui/panels/menu-icons.ts`):
  opening; saving — *Save* with its keys and format, *Save as ▸* with the six formats and *Turtle without
  diagram geometry*, a module's entries in a submenu of its own; the open view, *Export view ▸*; the settings.
  Git storage's seven entries, which were split between *Open…* and the formats, are under *Git ▸*, opening
  first (`ModuleMenuItem.submenu`). A submenu opens on the pointer — replacing an open one after 250 ms, so a
  diagonal move to it does not close it — on a click, or with → / Enter at its first entry; ← / Esc closes it
  (Req 11.12; design decision 37).
- **A view to the clipboard**: *File › Export view › Copy as PNG* and *Copy as SVG*, and *Copy view as PNG* and
  *Copy view as SVG* on the empty canvas, draw the view as the export does and put it on the clipboard, to paste
  straight into a document, a slide, a chat or a drawing — a PNG as a picture, an SVG as vector where the
  browser writes it and as its markup. The clipboard item is made in the click's own handler, with the picture
  still being drawn, so the click counts as the permission (Req 14.4; design decision 38;
  `import-export/image-clipboard.ts`).
- Tests: *image-clipboard.test* (the item made before the picture, each type, the fall-backs, why it cannot);
  *workbench.test* (the menu's sections, icons and keys, each submenu by click, pointer and keyboard; Ctrl+S
  and Ctrl+O, not under a dialog; Save as TriG and opened again; the canvas menu's entries); *help.test*;
  *workbench.spec* (TriG saved; both copies read back from Chrome's clipboard, the PNG at the exported size,
  the SVG with its pictures in it); *git-merge.spec* (Pull and the check from *Git ▸*). Docs: *Files, import
  and export* (*The File menu*, *Save*, *Save as*, *Copy view to the clipboard*), *File formats and
  vocabulary*, *Keyboard and mouse* (*Files*), *Git storage*, *The canvas*, *The RDF panel*,
  *Troubleshooting*. Verified: type checking, all 2,743 unit tests and all 94 browser tests pass; `npm run
  build`, `npm run docs:build`.

### 2026-11-20 — a deleted view takes its placements' own styles with it; the converter fixture in the layout

- Deleting a view removes the placements' and lines' own styles — for every presentation context and for each
  — with the label expressions they give, and a converter's blank-node style one placement alone uses, as
  removing a placement already did (Req 10.8, `collectViewQuads`). The
  [IRI layout design](../../tasks/iri-layout/design.md#converted-styles-and-routes) records the fix for
  the previously orphaned styles.
- `src/__tests__/fixtures/converters/archimate-payment-platform.trig` is the converters' output at `1e3e315`
  (1.3.0-SNAPSHOT), in the DD-41 layout: the model `{ns}model` in the namespace it states, its former IRI an
  alias in the provenance graph, named folder entries, no blank node. It opens as before, and its IRIs are all
  in the layout `la-gram-git check` reads. `archimate-figures.trig` stays as output from before DD-41.
- Tests: *view-manager.test* (a view deleted with its placements' and line's styles, a context's, a label
  expression and a converter's blank-node style), *iri-layout.test* (a view deleted from a model saved before
  DD-41 and from a converted one), *converter-models.test* (the model IRI, the namespace, the layout report);
  the first two fail without the change. Docs: *Models and views* (*Delete a view*). Verified: type checking,
  all 2,737 unit tests and all 94 browser tests pass; `npm run build`, `npm run docs:build`.

### 2026-11-19 — after a view's `#`, names joined with `-` (DD-41)

- A node or a line is minted `{view}#node-{uuid}` or `{view}#link-{uuid}`, and its parts are joined to it
  with `-`: `{node}-style`, `{node}-style-{hash}`, `{link}-points-{i}`, `{link}-point-{i}`, `{link}-label`,
  `{node}-label-expression[-{hash}]` (Req 9.7c; design decision 33). Turtle writes a `/` in a prefixed name
  only escaped, so a saved model's shapes now read `mv3ef7da72:node-{id}-style` where they read
  `mv3ef7da72:node\/{id}\/style` (Req 5.13). A part of anything else is still joined with `/`
  (`{element}/name/{hash}`, `{element}/picture`). `partIri` joins with `-` to an owner whose IRI holds a
  `#`, so a part made for a shape minted flat in a `#` namespace is named as la-gram named one before DD-41
  (`{ns}node-{uuid}-style`).
- What a part belongs to is read from the triples, as before; the name decides nothing. A `-` lets a part
  take the name of a shape beside its owner (`{link}-point-0` of line `c1` is line `c1-point-0`'s IRI):
  la-gram's own shapes are UUIDs, and an Exchange import gives a UUID to a node or a connection whose id is
  another's of its kind in the view followed by a part's name, where the ArchiMate converter refuses the
  file. An Exchange import otherwise names shapes as the converter does, `{view}#node-{id}` and
  `{view}#link-{id}`.
- `la-gram-git check` reads a shape as in the layout when it is named `{view}#node-{id}` or
  `{view}#link-{id}`, and a part when it is joined to its owner with `-` after a `#`, `/` elsewhere; a part
  joined the other way is counted as legacy (Req 20.2; design decision 35).
- Tests whose expected names changed: *iri-layout.test*, *model-namespace.test*, *iri-conformance.test*,
  *archimate-importer.test*, *model-io.test*, *turtle-writer.test*, *view-manager.test*,
  *element-manager.test*, *model-merge.test*, *view-canvas.test*. The import's UUID for a shape whose id
  would name another's part has no test of its own. Docs: *Models and views*, *File formats*,
  *la-gram-git*; README; `docs/linked-archi-tool-spec.md`. Verified: type checking, all 2,734 unit tests
  and all 94 browser tests pass; `npm run build`, `npm run docs:build`.

### 2026-11-19 — a move made on the other side of a merge followed (DD-41)

- When the other version of a merge has the model in another namespace, *Pull from Git*, *Merge with the
  newer version* and *Update from main…* move the open model there, where they stopped before and said to
  merge from the moved branch (Req 18.28; design decision 34). The merged model replaces the open one as
  one change, and `MergeSupport.replace` has the session follow it: `ModelSession.resync({ moved: true })`
  re-points the session and its view and emits `model-loaded` with `previousModelIri`, so the Git module
  moves the binding as for a move made here. The flows re-read the model's IRI after applying —
  `mergeHere`'s `followed`, and `keptAs` for the binding, which notes the IRI the bound file still has the
  model under until a commit from here (*Update from main…* on a branch the move is not on). A message
  says so. Undo does not take the move back: the view opened under its new IRI starts a fresh history.
- *Open this version* of a commit that has the model under another IRI asks a second time, *Open and move*,
  and then moves the open model there with it, where it did not open it before.
- Automatic checks and auto-commit do not move the model: they stop at such a version and say that *Pull
  from Git* follows it. A version with another model — the same namespace, or an IRI not named
  `{namespace}model` — is not merged into the open one, and says so.
- Tests: *git-pull.test* (followed with a local change, the binding under the new IRI; an automatic pull
  refused; another model refused), *git-merge.test* (*Merge with the newer version* followed and committed;
  *Update from main…* followed and committed, and with a conflict, `movedFrom` kept; another model refused),
  *git-history.test* (*Open and move*, declined and accepted), *model-namespace.test* (`resync` with
  `moved`), *git-merge.spec* (a colleague's move pulled in the browser, the view under its new IRI, the
  change committed). Docs: *Git* (*Moving the model to another namespace*), *History*.

### 2026-11-19 — a stakeholder has a kind of its own (DD-41)

- `stakeholder` is in DD-41's kinds table: a stakeholder a source identifies by an email address, such as a
  LeanIX subscriber the converter names `{ns}stakeholder/{key}`. Like a decision, it is an `arch:Element`
  with a kind of its own, so that its id, an address, does not share `element/` with ids from another id
  space. `la-gram-git check` counts `{ns}stakeholder/…` as in the layout, where it listed it as outside it
  (Req 20.2), and la-gram writes it with the kind's prefix, `{p}s:`, where it wrote it relative to `@base`
  (Req 5.13). A stakeholder made in la-gram is still `{ns}element/{uuid}`: its id is la-gram's, not an
  address.
- Tests: *iri-conformance.test* (a stakeholder in the layout), *turtle-writer.test* (`ms:` bound and used, and
  the file read back as written). Docs: *File formats*.

### 2026-11-19 — relationships made for bare triples named in the layout (DD-41)

- The relationship la-gram makes for a link a file states only as a triple is `{ns}relationship/{digest}`:
  the first 20 hex characters of the SHA-256 of "subject predicate object", the digest DD-41 and the
  converters use, and the name meta's ArchiMate derivation rules now give the same triple (Req 4.22; design
  decision 36). Before, it was `relationship-` and the SHA-1, which `la-gram-git check` counted as legacy.
  One made before keeps its name, and opening the file again makes no second one. `keyDigest` replaces
  `sha1Hex` in `short-hash.ts`.
- `la-gram-git check` counts the derivation rules' former names as legacy too — `derivation-{sha1}`,
  `derivation-activity-{sha1}` and its `-association` — where it listed them as outside the layout (Req 20.2).
- Tests: *model-session.test* (the name, which RDF4J gives the same triple in meta's rules), *short-hash.test*
  (`keyDigest`), *iri-conformance.test* (a derivation and its parts in the layout; the rules' former names
  legacy). Verified: type checking and all 2,724 unit tests pass.
- Documentation brought up to date with the layout: *File formats* › *RDF from other tools* shows what saving
  an adopted file writes — the view and its shapes in the layout, and the link the file states as a triple a
  relationship, drawn — taken from opening and saving the example in la-gram; the tool specification's §8.1
  (`docs/linked-archi-tool-spec.md`) names what la-gram mints as DD-41 does.

### 2026-11-18 — a namespace move in Git, and the IRI layout checked (DD-41, part 4)

- A merge in which one side moved the model to another namespace moves the common version and the other
  side after it first, each IRI keeping its local part, then merges (Req 18.28; design decision 34): a
  rename made before the move lands on the moved element instead of meeting a deletion of everything. It
  is in the merge itself, so `la-gram-git merge`, *Pull from Git*, *Merge with the newer version* and
  *Update from main…* all follow a move. Moved alike on both sides: merged as one; to two namespaces: not
  merged. The merge driver says what it moved (Req 20.5).
- Model settings asks before it moves the IRIs of a model saved to Git (*Model saved to Git*, naming the
  file), and the model stays bound to its file, so *Save to Git* commits the move there instead of asking
  where and replacing the file; Pull and the checks read the file under the model's former IRI until then
  (Req 18.27). Before, a move left the model unbound. A collaborator's move carries the binding too.
- la-gram does not follow a move made on the other side: a merge whose result would rename the open model,
  and *Open this version* of a commit from before a move, stop and say what to do (Req 18.28).
- `la-gram-git check` lists, never failing, the IRIs outside the layout every Linked.Archi tool mints, and
  a namespace the model does not state or that breaks the rule; names given before the layout are counted
  as legacy (Req 20.2; design decision 35). A model la-gram makes has none.
- Model settings' *Prefix* hint names the prefixes Turtle writes now (`m:model`, `me:`, `mv:`); following a
  collaborator's move looks for the view under the same local part only, as a move keeps it.
- Tests: *model-merge.test* (a move against a rename, additions with a triple term, a deletion, a value both
  changed, a deletion after the move, moved alike, moved apart, a vocabulary term, a namespace without a
  move), *iri-conformance.test*, *cli.test* (the driver both ways and moved apart; the check's notes),
  *git-merge.test*, *git-pull.test*, *git-history.test*, *git-module.test*, *model-namespace.test*,
  *git-merge.spec* (a move asked for, then a refused save merged into the new namespace). Verified: type
  checking, all 2,723 unit tests and all 93 browser tests pass; `npm run build`, `npm run docs:build`.

### 2026-11-18 — the Linked.Archi IRI layout minted and read (DD-41, parts 2–3)

- What la-gram mints follows the layout every Linked.Archi tool shares (Req 9.7c; design decision 33):
  `{ns}element/{uuid}` and the other kinds, a node or a line in its view's IRI (`{view}#node/{uuid}`), its
  parts under it with `/` (`{node}/style`, `{link}/points/{i}`, `{link}/point/{i}`, `{link}/label`, …).
  Relationships are minted in their model's namespace. A new model's namespace, or a changed one, is an
  `https:` or `http:` IRI with no `#` or `?` (Req 9.7b).
- Nothing is renamed. A model saved before keeps its names and is edited in place, as a converted model is:
  a placement's own style written on (`{node}-style`, a converter's `{node}/style`), a moved bend only its
  point's coordinates, in the route's own names; removed and copied with the placement. A converter's style
  is no longer copied into a new one, nor left behind when its placement goes, and a converted line pasted
  keeps its bends. A moved name, a label expression, a name or a picture for a presentation context keep
  their names when they change. A namespace change keeps every local part.
- An Exchange import is named as the ArchiMate converter names it: `element/{id}`, `view/{id}`,
  `{view}#node/{id}`, `{view}#link/{id}`. In a view whose IRI already holds a `#`, a new shape is minted flat.
- Tests: *iri-layout.test* (a model saved before and a converted one, edited: look, removal, bends moved,
  added and removed, moved name, copy and paste; names and pictures kept; what is minted; the `#` view; a
  blank route), *model-namespace.test*, *archimate-importer.test*, *model-io.test*, *view-manager.test*,
  *workbench.test*, *workbench.spec* and the others whose expected names changed. Verified: type checking,
  all 2,686 unit tests and all 92 browser tests pass.

### 2026-11-18 — the Linked.Archi IRI layout written short (DD-41, part 1)

- Turtle and TriG write an IRI of the model in the layout every Linked.Archi tool shares with the first
  of: a prefix per kind (`me:{id}`, `mg:views`), a prefix per view for a shape and its parts with the
  fragment escaped (`mv3ef7da72:node\/{id}`), a reference relative to `@base <{ns}>`, the full IRI
  (Req 5.13; design decision 32). A converted model's nested names and Backstage's compound ids come out
  relative rather than in full. The copy as Turtle is written the same way.
- Through `rdf-engine/turtle-writer.ts`, N3's writer with its own `_encodeIriOrBlank`; n3 pinned to
  2.13.12 in la-gram's and la-gram-git's `package.json`, and a test fails on another version. SHA-256
  for the view prefixes, beside SHA-1 in `short-hash.ts`.
- A Turtle file of a model la-gram made is written as before. A TriG file, whose graphs are now
  `mg:model {` rather than written in full, and a converted model saved in la-gram are written
  differently: `la-gram-git check` fails them until `la-gram-git fix` rewrites them.
- Parts 2–4 — minting the layout, reading both forms, Git — are in `.agents/tasks/iri-layout/`.
- Tests: *turtle-writer.test* (the order, clashes, `@base`, escaping, round trips with N3.js and
  Oxigraph, the n3 version, the override reached for every position), *model-io.test* (a model with the
  layout saved as Turtle and TriG and read back), *short-hash.test* (SHA-256 vectors, the guide's view
  prefixes). Verified: type checking and all 2,666 unit tests pass; a 1,443-triple model written in both
  formats reads back the same with rdflib 7.6.

### 2026-11-18 — optional automatic Git commits

- Explicit per-model/destination settings offer Off, After idle and At interval. The Git tab exposes
  Pause/Resume, next attempt and last commit without taking focus (Req 18.26; design decision 31).
- Reuses the providers' immutable-text commit primitive after remote reconciliation; skips identical
  content, bounds version-conflict retries and preserves edits made during requests. Conflicts pause
  persistently and choosing values alone does not publish. Checks and writes share owner/operation
  locks, including with checks Off; internal merges do not reset the idle deadline.
- A durable fingerprint journal prevents blind retries after uncertain responses. Confirmation uses
  pinned content and bounded history; editor epochs keep late writes from rebinding reloaded models.
- Tests: *git-auto-commit.test*, *git-sync.test*, *settings-section.test*, *git-module.test*,
  *git-merge.spec*: both providers, no-ops, conflict/resume, remote races, edits during writes,
  lost acknowledgements, reloads, timers, ownership, storage/credential restrictions and browser controls.
- Verified: type checking, all 2,642 unit tests, all 92 browser tests, web/desktop/CLI build, strict docs
  build and `git diff --check` pass. The Git status screenshot was inspected. Storage-full and
  denied-storage cases pause automation without breaking manual saves; lifecycle roundtrips cannot
  revive sent writes. Shared-room Phase 4 remains pending; no real repository writes.

### 2026-11-18 — regular Git checks with optional clean-only pull

- File’s *Check for remote changes* observes without applying; the Git tab shows the destination,
  local/incoming changes, last/next check and pause/error reasons (Req 18.25; key design decision 30).
  Personal settings offer Off/1/2/5/10-minute checks and optional clean-only auto-pull, both Off by default.
- Immutable base/remote snapshots are cached separately from the incorporated binding. Local edits,
  including local-file saves and edits during reads, prevent automatic pull. The final check and apply
  are synchronous; accepted changes use the existing undo command. No commits or history polling.
- A queued owner lock elects one visible/online editor per destination; a separate operation lock lets
  other tabs act manually without overlapping work. Lifecycle/settings/environment changes invalidate
  pending reads; transient failures back off with exposed retry headers, while access/invalid-file
  failures pause for manual attention. Missing/denied lock support pauses automation, preserving manual
  actions. The Git tab never opens itself for a background update.
- Tests: *git-sync.test* (fake time, both providers, cached reads, in-flight edits, stale results,
  ownership/handover, lock fallback, pause/resume and backoff); *git-module.test* (File/status wiring);
  *settings-section.test*, *providers.test*; *git-merge.spec* (settings, keyboard Check, automatic pull,
  local-file saves and two real browser tabs).
- Verified: type checking, 2,595 unit tests, 90 browser tests, web/desktop/CLI build, strict docs build
  and `git diff --check` pass. The Git status screenshot was inspected.
- Stage 3 auto-commit and shared-room Phase 4 remain pending. No real repository writes in tests.

### 2026-11-17 — pull the bound branch without committing

- *File › Pull from Git* incorporates the bound file at a pinned branch head, preserving local edits
  through the existing three-way merge and Conflicts tab (Req 18.24; key design decision 29).
  Reconciliation is shared with Save’s merge-with-newer path; Pull never commits or creates a branch.
- The latest snapshot is captured after all reads, so in-flight edits and local-file saves cannot lose
  changes. A changed pull is undoable; a no-op adds no step, and undo leaves the incorporated Git base
  in place. Bindings remain independent in open editors. Lifecycle/binding checks discard obsolete
  replies, and a busy guard prevents overlapping manual Git menu actions.
- Tests: *git-pull.test* covers both providers, clean/dirty/no-op pulls, conflicts and a later save,
  undo semantics, pinned heads, edits in flight, invalid/missing versions and authentication;
  *git-module.test* covers the menu, rooms, concurrent actions, reload and stop;
  *git-merge.spec* covers keyboard invocation, real undo/redo, history, and pull conflicts in Chrome.
  Existing save/branch-merge coverage is retained in *git-merge.test*.
- Verified: type checking, 2,559 unit tests, 86 browser tests, web/desktop/CLI build, strict docs build
  and `git diff --check` pass. The existing review browser test waits for the first response before
  starting its next Git action.
- Limits: no new pull in shared rooms, unresolved conflicts or pending branch merges; unmatched blank
  nodes stop a pull. Periodic checks and automatic commits remain queued in git-sync Stages 2–3.


### 2026-11-17 — plan Git synchronization before implementation

- Recorded manual pull, periodic remote checks with optional clean-only pull, and opt-in idle/interval
  commits beside the existing pending Git collaboration work. The task folder has planned requirements
  GS-1–GS-24, design and a staged checklist, including preservation of edits made during requests and
  conflict pause/resume. Shared-room Phase 4 stays pending. This is a planning change; no synchronization
  behaviour is implemented. [Plan](../../tasks/git-sync/README.md).

### 2026-11-17 — inspect the direct type beside its picker

- An **IRI** button beside the direct Type reveals the current type's full IRI
  in the same disclosure as read-only types. The control works by mouse and
  keyboard without opening the type chooser or changing the element; after a
  type change it reveals the new type (Req 3.11; key design decision 28)
  — *workbench.spec*.

### 2026-11-17 — restore the connect preview over empty canvas

- The centering of new connections treated the hovered diagram root as a shape,
  replacing the pointer with an invalid centre. Only shapes with finite bounds
  now replace the gesture's hints; docking leaves an end without bounds at the
  pointer. The blue preview stays visible before and after hovering a target,
  and completed connections keep their outline docking (Req 4.1, 4.6; key design
  decision 27) — *connect-interaction.test, connection-docking.test, smoke.spec*.

### 2026-11-17 — sync published assets by default

- `npm run sync-assets` refreshes the bundled snapshot from `https://meta.linked.archi/` by default,
  including its published `catalog.ttl`. `--meta <path>` or `LINKED_ARCHI_META` selects a local
  checkout, and `--online` selects the site over the environment override. Local mode retains the
  checkout's publishing scripts and generated catalogue as inputs. Online requests are staged before
  writing; a required download failure leaves the snapshot intact and fails without local fallback.
  `--check` is read-only. Builds continue to copy the prepared snapshot explicitly. README, the
  development guide and requirements describe both source modes and the exit codes. (Req 1.9;
  key design decision 25) — *sync-assets.test*.

### 2026-11-17 — semantic snapshot audit and refresh

- Refreshed the bundled ArchiMate 4 ontology and catalogue from current meta sources. The catalogue
  is generated with meta's official full documentation pipeline in an isolated directory, preserving
  the upload output. Confirmed that LeanIX is resolved remotely and its current local resources load
  as 43 element types and 21 relationship types, with the new endpoint pairs available and deprecated
  types omitted from the palette. All 267 bundled files and all three rebuilt copies match exactly,
  with snapshot digest `ffc89179257d`. Fixed the CLI package retaining an obsolete semantic file:
  webpack now cleans its generated `dist/`, `assets/`, `ci/` and licence together, preserving package
  sources and other siblings. An isolated real webpack regression checks initial and repeat builds.
  Documented that sync checks existing bundled files, depends on a current generated
  catalogue, and is explicit before building; publishing does not refresh documents already loaded
  in an app session. The local meta checkout's old `.onto-docs/catalog.ttl` is untouched; regenerate
  it before a future default sync, which would otherwise copy the old catalogue back. (Req 1.8–1.9)
  — *bundled-assets.test, asset-sources.test, catalogue.test, cli-build-assets.test*.

### Not yet committed (2026-09-27) — graph performance, SPARQL tab, views from results

- **Vitest 4, and no known vulnerability in the dependencies** (`npm audit`: 21 → 0): `npm audit fix` updated the build tools' dependencies within their ranges and Electron to 44.11.3; Vitest went from 1.6 to 4.1.12 (with `@vitest/coverage-v8`), which carried the test runner's own advisories (tinypool, vite, esbuild). The browser config keeps its one shared process with `maxWorkers: 1` and `isolate: false`, the options Vitest 4 has for 1.6's `singleFork`. Vitest 4 holds a test to its time limit even when it blocks the event loop throughout, as two workbench tests do (7 and 12 s): they now state 60 s, as the file's other long test does. The benchmarks run after every other file, alone (a *timing* project, `sequence.groupOrder`), where *questions-bench* no longer measures the other tests' load. *platform-factory.test* took the test runner's `process` away for good, which Vitest 4's own messaging needs: it stubs it now, and puts it back. *workbench.test, platform-factory.test*
- **The decision and process links between elements, drawn** (Req 1.13, 1.14; meta's arch-decision 0.0.9, arch-processes 0.4.0, bundled): the links between two element types the two extensions declared but published no relationship type for — a decision related to, depending on, conflicting with, caused by or superseded by another; opposing, complementary and influencing forces; an issue's owner, reporter and cause; who supports a force or requested a requirement; the issues about a concept, the tactics an option applies, the requirements an element realizes; who is responsible for a process, a related process, what triggers one — could only be typed as properties. Each is now a relationship type in meta, offered in the palette and the menus, in three new decision categories and the existing ones. The symmetric ones are plain lines; `ap:producedBy` and `ap:consumedBy`, declared the inverses of *Output* and *Input*, open as those links. *bundled-assets.test, drawn-extensions.test, property-catalog.test*
- **A drawn relationship is not a property; a link's value filtered by kind** (Req 11.4, 3.6; key design decision 26): the Properties tab listed a concept's relationships' direct statements, folded under *Relationships*, beside its properties — the same relationships the Analysis tab lists. They are left out now: the Properties tab lists every other property, a link to another concept included, and the Analysis tab the relationships. The value of a link added is picked from the model's elements, relationships and views by name and, now, by kind: a switch for each — *Elements*, *Relationships*, *Views* — beside the search. *property-panel.test, named-picker.test, property-catalog.test*
- **Links stated as triples open as relationships; processes bundled; links in the property picker** (Req 4.22, 1.14, 3.6; Linked.Archi meta's Architecture Processes and Architecture Decisions work): a file that states its links only as triples — `decisions-example.ttl`'s `ad:hasSelectedOption`, the processes example's `ap:hasTask`, an ArchiMate file of bare `am4:serves` — opened with no relationship for any of them: nothing under Relationships, no line between elements placed together. Opening it now makes each one a relationship resource, named as meta's rules name it (`relationship-` + SHA-1 of the triple, so a second window or a collaboration room makes no second one), and a triple stated the undrawn way round — `ap:taskOfActivity`, the declared inverse of `ap:hasTask` — is read as its drawn direction. The Architecture Processes extension is bundled beside Architecture Decisions, so it works offline, and LeanIX and EA on a Page load its vocabulary from the bundle. The property picker offers a type's links (`rdfs:domain`, `arch:domainIncludes`) — `ad:hasDecisionGoal` for a decision — and none a relationship class draws. A drawn governance process and a drawn decision link pass the shapes; with no notation of their own, both extensions draw as the default figure, their links with an arrowhead. *model-session.test, short-hash.test, property-catalog.test, bundled-assets.test, drawn-extensions.test*
- **Element icons drawn where none loads** (Req 2.26): with LeanIX loaded, almost no element type had an icon in the palette, though each was drawn on the canvas: its notation names a badge glyph for each type under `meta.linked.archi/leanix/icons/glyphs/`, and none is published (404) — nor BPMN's, BPMN Lite's, UML's or Backstage's. The palette showed a broken or empty image for each, and a type with no notation a colour swatch at best. An element type with no icon, or one that does not load, is now shown with its figure as the canvas draws it — shape, inner lines, fill and line colour (`elementIconDataUri`, `withElementIcons`) — in the palette and the append, nest and change-type menus. *notation-shapes.test, palette-panel.test, mount-ui.test*
- **Each metamodel's relationship types in their own categories** (Req 2.22, 2.24): after meta deployed, LeanIX v4 said "16 of its 16 relationship types are in no category". la-gram took the relationship categories from one dimension only — the one listing the most types — so with the processes extension's relationship types loaded beside LeanIX's, LeanIX's lost theirs; and LeanIX lists its types by a concept each (`rdfs:seeAlso`), which was not read. Now every dimension that lists relationship types gives its own their categories, by class or by the concept that stands for one, the dimension that lists the most first, and the notice counts a type as categorised by the category it was given. With meta's relationship groups added the same day (ML-Enabled Systems, UAF, BPMN's six), no catalogue metamodel, alone or beside ArchiMate 4.0, has a relationship type in no category. *palette-generator.test, metamodel-completeness.test, bundled-assets.test*
- **Elements of different metamodels can be connected; unstyled relationships have a direction** (Req 4.21, 2.25; meta's DD-40, core 0.6.0 bundled): between an ArchiMate application component and an ATAM risk — or two ATAM elements — nothing was offered: a language's relationship tables admit its own elements, and the core had no relationship types. The core now has three (Association over a new symmetric `arch:associatedWith`, Has Part over `arch:hasPart`, Refines over `arch:refines`), and la-gram offers them where the loaded metamodels permit nothing between the two, Association first, and not where one does; they are not listed in the palette (`RelationshipTypeInfo.core`). And the links of the extensions with no notation — decisions, processes, ATAM, whose relationship types meta added the same day — were plain lines: a relationship type no notation describes is now drawn with an open arrowhead at its target, one whose predicate is symmetric plain. *relationship-ranking.test, palette-generator.test, palette-panel.test, basic-metamodel.test*
- **A class named like a relationship is an element type where its superclasses say so** (Req 2.5): EA on a Page's *Realization* — a phase of a process — was left out of the palette: a class with a well-known relationship name (Realization, Serving, Flow…) was taken for a relationship type whatever its superclasses. The name now decides only where the superclasses do not: a subclass of `arch:Element` is an element type. Found when the Architecture Processes extension made process classes element types. *taxonomy.test*
- **The notice about an incomplete metamodel closes** (Req 2.24): it stayed at the top of the palette for as long as the metamodel was loaded. **✕** now closes it; it stays closed in this browser while it would say the same, and comes back when what the metamodel leaves out changes. *Show loaded assets…* still says it. *palette-panel.test*
- **Architecture Decisions in the Metamodels menu, bundled; a second metamodel keeps its own groups** (Req 1.13, 2.11; [Architecture Decisions notes](../../tasks/decision-modelling-layer/README.md)): the decision extension had no manifest, so the menu did not offer it and its links could not be drawn. Meta now has its manifest, a taxonomy and a relationship type for each drawable link, each naming the existing `ad:` predicate as its unqualified form; la-gram bundles them (`assets/arch-decision/`, the catalogue regenerated from a scratch copy of meta) so it loads offline and before meta deploys. Two things in la-gram with it: a kind of relationship with no qualified property of its own (Supporting Influence) uses its nearest superclass's, where it fell back to `arch:hasQualifiedRelationship`; and the types of a metamodel loaded beside another keep their own classification's groups, as sections after the first one's — they were all under *Other*, Basic's too. Not done of that task: relationship resources for the bare `ad:` triples a file already has (L1), object properties suggested in the properties panel (L2), incoming links (L3). *bundled-assets.test, basic-metamodel.test*
- **Taxonomies read as they are written, and types from a metamodel's own concepts** (Req 2.5, 2.24; with Linked.Archi meta's taxonomy updates): loaded alone, DoDAF offered 7 of its 25 element types in a group, UAF 10 of 60, the ML extension 4 of 10, and TOGAF 10 and each LeanIX version offered the other version's types as their own. Three causes in la-gram. (1) A taxonomy may name a group's classes with `rdfs:seeAlso` on the group — "Capability Viewpoint" names Capability, Capability Increment and Desired Effect — and la-gram took the first for the class the concept stands for: several classes named so are now the concept's members, and each sibling written so is a group too. (2) Every class in the store was offered, so an ontology loaded only because a shapes document imports it gave its types: now a metamodel's types are those of the documents its manifest names as its concepts and of what they import. (3) Relationship categories came from the first dimension naming any relationship type — UML's state machine diagram, which lists Transition: now from the one naming the most. And a kind of view (BPMN's diagram) is no element type. With meta's abstract classes marked, palette groupings named (BPMN, BPMN Lite, UML) and taxonomies completed, and taxonomies added for ATAM and LeanIX v3, the 26 catalogue metamodels load with every type in a named group but LeanIX v4's Process Role (the processes extension's), and the four that define nothing to draw. *taxonomy.test, metamodel-completeness.test, palette-generator.test*
- **Every element type offered, and an incomplete metamodel said** (Req 2.24, Req 1.2): with ArchiMate loaded, a metamodel added beside it that names no classification (ATAM, LeanIX v3) added nothing to the palette, and the types a metamodel's own classification leaves out (17 of BPMN's 53, 68 of UML's 96) were never offered: only what a taxonomy names was listed. Now every non-abstract element class of a loaded ontology is listed, those no classification names in a section *Other*; and the palette says of each loaded metamodel what it leaves out — that it defines nothing to draw (concepts and no classes, or classes that are no element types), names no classification, classifies so many of its element types, or leaves so many relationship types in no category — with *Details…* opening *Show loaded assets…*, which lists the types (`metamodel-completeness.ts`). And unloading a metamodel left behind the documents its ontology imports: LeanIX v3 unloaded, v4's 22 element types and 16 relationship types stayed on the palette — the unload dropped the graphs the manifest names by role only. It now drops every document the metamodel loaded, but the core's and what another loaded metamodel uses. *metamodel-completeness.test, taxonomy.test, asset-sources.test, palette-panel.test, mount-ui.test, notation-fallback-integration.test*
- **A metamodel with no classification of its own shows its element types** (Req 2.5): ATAM and LeanIX v3 loaded with an empty palette. Neither names a classification, so la-gram took every concept scheme in the store for one — and the only one was core's question stages, which classify no class: the palette waited for a taxonomy that named nothing. Schemes that classify no class are now no taxonomy, and the palette lists the ontology's element classes grouped by name, saying so, as with no scheme at all (ATAM: 8 types). *taxonomy.test*
- **What the "+" menu offers first** (Req 4.4): after a process the menu led with the Technology Domain — an artifact first: its types were ordered by whether a metamodel figure draws a relationship to them, and the twelve a 4.0 process has tied, broken by name. Now: the source's own type, then the rest of its palette section, then the other sections in the palette's order; within a section the types most like the source — the most superclasses in common — first. After a 4.0 process: process, function, service, event, the rest of the Common Domain, then the Business, Application and Technology Domains; after a 3.2 business process: business process, function, interaction, event, service, then the business actor. *relationship-ranking.test*
- **Tidying a diagram without laying it out again** (Req 22; key design decision 23; `.agents/tasks/arrange-options/`): *Arrange view* lays a whole diagram out afresh; a diagram arranged by hand had no way to be tidied short of that. Now four more, each on the selection — or the whole view where that makes sense — and each one step to undo: ***Arrange relationships*** routes the lines again at right angles around the elements in their way, the elements staying — as few bends as the elements allow, ends at the middle of a side or, between elements facing each other, straight, bends clear of the elements in the middle of their gap, fewer crossings — lines leaving one side spread along it and lines sharing a gap side by side (la-gram's own router: ELK cannot route without placing); ***align*** left, centre, right, top, middle, bottom and ***distribute*** horizontally or vertically; ***Align to grid*** — 10, 20 or 40 px, across, down or both; ***Sizes*** — match width, height or both to the largest, the smallest or the median, or each to its default size, keeping centres, a container never smaller than what it holds. The dialogs open from a menu beside *Arrange view* and from the empty canvas's right-click menu; the toolbar's quick actions act at once with the dialogs' last choices, disabled until enough is selected. All run as one diagram-js command of moves, resizes and routes, so they are written to the view and undone as a drag is. Measured: 200 lines among 100 elements routed in 40 ms, 1 000 among 500 in up to 1.8 s, 4 000 among 2 000 in 4.4 s, none through an element; against routing with no thought of the others, 21% fewer crossings for 5–15% more bends — some of them two clear bends in place of one cramped against an element; a small element beside a large one keeps its line at its middle; a line never loops out and back where it could run on — a U only comes nearer its ends, and one returning to its level is flattened; the lines on one side of an element dock so that none crosses another as it leaves — one that turns where its turn crosses no straight line running further, beside one that ends sooner, the one turning soonest outermost — before as near the middle as that allows, and none on top of another: over 150 random diagrams 3% fewer crossings and none docked on one point (38 before), on lines from one tall element to four others 1 case in 242 with a crossing (15 before), no more bends. *Arrange view* — and a model opened with no geometry, and *Render as new view* — routes its lines the same way up to 500 elements (ELK's routes, which dock at corners and bend against the elements, above): arranging 500 elements takes 3.1 s, 2 000 7.1 s (`layout/reroute.ts`; *reroute.test*). *arrange-geometry.test, orthogonal-router.test, canvas-arrange.test, canvas-toolbar.test, workbench.test*
- **What is proposed first: the metamodel's order, by the kinds of the two elements** (Req 4.2; key design decision 22; meta's DD-38): between two processes the connect drew an Aggregation in 4.0 and a Composition in 3.2 — one order for every pair, strongest first, with eight exceptions for concrete pairs (seven in 3.2), split by what the metamodel figures draw: a relationship they do not draw fell below every one they do, so in 4.0 composition came after flow, and expanded from abstract types they put assignment first between two roles. Meta's ArchiMate taxonomies now give orders for kinds of element — between behaviour elements Triggering and Flow first, then Composition and Aggregation; from a process to a service Realization; between strategy behaviour Realization, then Serving; between motivation elements Realization, then Influence; to a Meaning or a Value Association; from a grouping, location, product or plateau Aggregation; and between capabilities Composition, from a collaboration Aggregation — each kept only where taking it out changes a pair, and the manifest names them (`arch:relationshipProposalOrder`) in place of the class la-gram searched every graph for, so a model file cannot change them. la-gram ranks in three groups — what may be drawn directly, what only a derivation gives, Association — and within each by the most specific order that lists a relationship (`proposal-order.ts`: the ends it names, then how specific its classes are). The figures are said ("drawn in the metamodel"), not ranked by; the "proposed first" note is gone, as every type is in the order now. Over the 5 364 pairs of 4.0 and 3.2 the set offered is the same and 291 first proposals change; letting a derived relationship keep its order's place was tried and dropped — 42 pairs worse for 4 better. *relationship-ranking.test, rdf-replace-menu.test, connect-interaction.test*
- **ArchiMate 3.2: devices, system software, equipment and facilities are no nodes** (Req 4.2, Req 2.23; meta): the bundled 3.2 ontology made the four kinds of node, which 3.2 undid (Appendix E.3: "device, system software, facility, and equipment no longer subtypes of node but of technology internal active structure element") — their own change notes said so. Through the wrong superclass a device was offered what the tables permit a node (composition of a node), the Technology and Technology Usage viewpoints took in equipment and facilities, which Appendix C leaves out, and the Physical viewpoint system software; the layer questions counted equipment and facilities in two layers. Meta's 3.2 ontology now makes the four technology internal active structure elements, and the physical elements a kind of technology layer element, part of the Technology Layer; its taxonomy lists equipment and facilities under *Internal Active Structure*, where they were under no aspect; the two proposal orders that named a node — composition first from a facility, assignment first to an artifact — name all five, so what is proposed first is as it was; the layer questions count the physical elements in Technology; two principles about IT technology keep them out, as before. Bundled 3.2 ontology, taxonomy, element shapes, principle shapes and questions refreshed. *relationship-ranking.test*

- **Automatic layout with ELK** (Req 21; key design decision 21; `.agents/tasks/elk-auto-layout/`): la-gram placed elements three ways, none of them a layout of the diagram — a model with no geometry in a grid of six columns, *Render as new view* as the Graph tab's tree, spread out, with straight lines, and a drawn diagram only by hand. Now one layout does all three: ELK's layered layout (`elkjs` 0.12.1, pinned exactly, EPL-2.0, in the licences file), in a worker, so the app responds while it runs. Elements go in rows the way their relationships lead — **Down**, Right, Up or Left — at their own sizes, nested ones inside their parents, routes at right angles; with *Group by band*, in the bands the manifest lists (`arch:diagramGroupOrder`: ArchiMate 4.0's Motivation, Strategy, Business, Application, Technology, Implementation and Migration), an element of no band — a Common Domain element, a grouping — in the band of what it holds or is related to; an Association does not decide which end comes first. The same diagram arranged twice is placed the same. *Arrange view…*, an icon on the canvas toolbar and an entry of the empty canvas's right-click menu, arranges the open diagram, or what is selected with what is nested in it, kept at its top-left, as one step to undo and one change for collaborators, and says what it did (*Arranged 8 elements and 8 relationships.*); *Direction*, *Spacing* (Compact, **Normal**, Roomy) and *Group by band* are remembered (`la-gram:arrange-view`). A model opened with no geometry is laid out so on its first diagram, as part of opening it; *Render as new view* with its routes. Above 2 000 elements, on failure, or after 10 s, the grid, and the message says why. The benchmark (`npm run bench -- --layout`) arranges diagrams of 100, 500 and 2 000 elements, each with twice as many relationships; its first run showed 500 elements hitting the 10 s limit — keeping the given order inside each layer cost 14.5 s of ELK's time with bands — so ELK's effort now follows the diagram's size: that order kept up to 150 elements, banded layers by longest path above, less crossing effort above 500. Arranged in the app at CPU rate 1: 100 elements in 0.43 s, 500 in 1.9 s, 2 000 in 6.6 s, nothing over anything; the run fails when one is not laid out by ELK. Writing the result and redrawing still pause the canvas (known limitation 12). Docs: *Drawing on the canvas › Arrange view*, and *Files*, *SPARQL*, *Stored data* and *Not yet in la-gram* as it works now. *layout.test, bands.test, canvas-toolbar.test, connection-docking.test, workbench.test, workbench.spec*
- **A line and the type picked for it, one undo step** (Req 4.2): a line drawn with no type chosen opens the relationship-type menu on it, and a type picked there was a step of its own, so undoing the line took two undos — the first put back the type la-gram had drawn. The type picked from that menu now joins the drawing's step: one undo takes the line away, one redo draws it with the type picked. diagram-js groups its undo stack's actions by an id and has no public way to join two executions, so `undo-steps.ts` gives the retype's actions the drawing's id when the drawing is the step right before it, and changes nothing otherwise. A type changed once the menu is closed — Escape, a click elsewhere, the pad later — is still a step of its own. *connect-interaction.test*
- **The Graph tab's camera, in the keyboard reference** (Req 17.11): *Keyboard and mouse › Graph tab* said the view stays where it was put until another element, depth, filter or layout, or *Fit*; a change of the *Forces* frames the graph at rest too, and the sentence says so now.

- **The Common Domain in its own order** (Req 2.23): ArchiMate 4.0's Common Domain section ran by aspect and name — Collaboration, Path, Role, then Event, Function, Process, Service — while the domain exists for its behaviour. Meta's 4.0 taxonomy now gives the domain an order of its own, `:CommonDomainOrder`, a thesaurus array under it: Process, Function, Service, Event, Role, Collaboration, Path, Grouping, Location. la-gram orders a section first by the array under its group, where there is one (the axis's `memberRanks`, now kept per class as `memberRanksByAxis`), then by aspect and name as before; the other domains are unchanged. *palette-generator.test*
- **Lines keep their right angles when elements move** (Req 4.6): after *Arrange view*, moving an element kept every bend where it was and moved only the end, so the segment into the moved element ran askew. The layouter now keeps a right-angled route right-angled (`squared` in `connection-docking.ts`): the bend next to the moved end follows it along the axis their segment ran on, the bends beyond stay — and so does where the route leaves the other element; where that would put a bend inside an element, or fold two points into one, the line is routed again at right angles between the centres (diagram-js's Manhattan `connectRectangles`, as bpmn-js repairs its lines), leaving the way the old one left the source. A resize and a reattach repair it the same way. An arranged straight line — along an axis, its ends on the outlines, not aimed at the centres as a drawn one's are — stays straight while its elements stay in line and turns right-angled when one leaves the axis, out of and into them where it was (`squaredStraight`). Drawn straight lines are as they were: aimed at the centres. *connection-docking.test*
- **The palette's Relationships folded at first** (Req 2.22): the section opened with the palette, fifteen types and their four categories above the element types. It is folded now, its count beside its header; a click opens it, and a search opens it as before. The element groups open as they did. *palette-panel.test*
- **A new line runs centre to centre; Arrange view is an icon** (Req 4.6): a line drawn with Connect ran from where the gesture pressed to where it let go, cropped at the outlines, so its angle was wherever the pointer happened to be — a first line looked unlike an arranged one. The cropping layouter now aims a new line between two elements at their centres, the hints aside (`CroppingLayouter`), and docking crops it as before; an end on a relationship keeps its point, where on the line it was dropped being the choice, and so does a line from an element to itself. On the toolbar, *Arrange view…* was a word in a button the width of an icon, running over the format painter; it is an icon now — three boxes in two layers joined by right-angled lines — with its name in the tooltip. *connection-docking.test, canvas-toolbar.test*
- **Connecting: every permitted type, strongest first** (Req 4.2): between two application components the connect drew an Aggregation — the figures draw nothing between them, so all three structural types were "direct" and ranked by name, the general proposal order applying only to what the figures draw. The general order (ArchiMate's strongest first, Association last) now ranks every group after the hints: Composition, Aggregation, Specialization there; Triggering before Flow among the derived. And a line drawn with no type chosen — the connect tool, the pad's *Connect* — opens *Change relationship type* on itself when the pair permits more than one specific type: every permitted type, best first, as when changing it later; a pick retypes it (its own undo step), Escape keeps the best-ranked; a type picked in the palette opens no menu, and nor does a pair with one specific type and Association. *connect-interaction.test, relationship-ranking.test, connect-integration.test, relationship-table.test, workbench.spec*
- **Relationships by category** (Req 2.22; meta's DD-36): the palette's Relationships section was one list by name. Meta's ArchiMate 4.0 and 3.2 taxonomies now give the order of their relationship categories, `:RelationshipOrder` under `:Relationship` (the specification's: structural, dependency, dynamic, other), and the section holds a group per category in that order — **Structural Relationship**, **Dependency Relationship**, **Dynamic Relationship**, **Other Relationship** — each folding by its header with its count, opened by a search. Within a category the types come strongest first, as the specification lists them — meta's `:StructuralRelationshipOrder`, `:DependencyRelationshipOrder` and `:DynamicRelationshipOrder`, thesaurus arrays under their categories, read like any other (the axis's `memberRanks`) — and a kind of relationship the taxonomy does not list (Read Access, Directed Association) comes just after the relationship it is a kind of. **Proposals strongest first too**: meta's general proposal order is now composition, aggregation, assignment, realization, serving, access, influence, triggering, flow, specialization, association, so connecting two elements proposes the strongest relationship the figures draw first — two processes aggregation before triggering (4.0), composition first (3.2); the scoped exceptions are unchanged. A metamodel whose taxonomy classifies no relationship type keeps one list. *palette-generator.test, palette-panel.test, taxonomy.test, relationship-ranking.test*
- **The palette's axes named as what they classify by** (Req 2.5, Req 3 — *About ‹type›*; meta's DD-37): meta's ArchiMate 4.0 and 3.2 taxonomies name their classification dimensions as the concepts they are — Domain (Layer in 3.2) and Aspect, with "Element by Domain" and the like as alternative labels; 4.0's relationship categories are under Relationship, 3.2's under ArchiMate Relationship — and write each hierarchical link's ISO 25964 type (kind-of, part-of) next to the SKOS one. la-gram reads the SKOS links, so its code is unchanged: *Group by* offers **Domain** and **Aspect** (4.0), **Layer** and **Aspect** (3.2), and *About ‹type›* shows the path as "Domain › Business Domain". The bundled taxonomies and core are refreshed from meta. **Fixed** with it: a SKOS concept with nothing under it was taken for an element type — ArchiMate 3.2's ArchiMate Element, once Layer and Aspect stood on their own, made ArchiMate Concept a group rather than an axis, and the junctions under ArchiMate Connector left the palette. An element type is now an ontology class, listed itself or by a concept that stands for it (`rdfs:seeAlso`, or the same local name); an empty concept is neither one nor a reason its parent is no axis (meta also removed the empty concept). Meta's 3.2 taxonomy now follows the specification, so the 3.2 palette does too: the physical elements are in the **Technology Layer** section — no Physical Layer — and in its band; Strategy is a layer only, so *Group by* **Aspect** has no Strategy section; and a Structure aspect holds active and passive structure, with the resource under it, so within a layer the types run structure (active and passive), behaviour, composite, as in a 4.0 domain. ArchiMate 4.0's palette starts with the **Common Domain**, and **the junctions are in it at last**: the 4.0 taxonomy had not classified them, and the 3.2 one did only under ArchiMate Concept, now gone (both versions' top concepts are Domain or Layer, Aspect, Relationship and Junction). A group under no axis and no other group — Junction — now classifies its members on its own: they are palette types, in a **Junction** section after the others whatever *Group by* says, and it is no *Group by* choice. *notation-integration.test, taxonomy.test, palette-generator.test, type-guide.test, basic-metamodel.test, palette-panel.test, type-guide-panel.test, bands.test*
- **The palette's order and a diagram's bands from the metamodel** (Req 2.5, 2.6, 2.23; key design decision 20; the ELK task; meta's DD-36): the palette's sections came in alphabetical order — Application Domain before Business Domain — its default axis was chosen by "aspect" in an axis's label, and the bands of *Arrange view* needed an order no metamodel published. Meta's ArchiMate taxonomies keep each axis a concept and now give the order of its groups in an ISO 25964 thesaurus array under it (`:DomainOrder` or `:LayerOrder`, `:AspectOrder`, each naming its axis with `iso-thes:superOrdinate`), and the manifests point to the palette's axes (`arch:paletteGrouping`) and the groups a diagram keeps in bands (`arch:diagramGroupOrder`). The palette orders each axis's groups by its array and groups by the palette grouping's first axis: ArchiMate 4.0's sections are Business, Application, Technology, Common, Strategy, Motivation, and Implementation and Migration, each in the order of the aspects; 3.2's are its layers, then Motivation and Composite for the elements of no layer. An axis the palette grouping names is taken as one whatever its shape. *Arrange view* bands follow the diagram's order — motivation and strategy on top, 4.0's Common Domain by its neighbours. Bundled core and ArchiMate 3.2 and 4.0 manifests and taxonomies refreshed — *taxonomy.test, palette-generator.test, bands.test*
- **Copy and paste** (Req 3.22, 10.17; key design decision 19; the copy-paste task): a diagram's selection could not be copied — only an IRI or the RDF panel's text. Ctrl/⌘+C, X and V copy, cut and paste what is selected — with what is nested in it and the lines between its elements — as RDF on the clipboard (la-gram's type and Turtle text, through the browser's copy and paste events, so another la-gram window pastes it); into another view of the same model it places the same concepts again, into the same view or another model it makes copies with their names and definitions only, in the original's folder. *Paste as copies* (Ctrl/⌘+Shift+V), *Paste as references* (Ctrl/⌘+Alt+V) and *Duplicate* (Ctrl/⌘+D), in the right-click menu too; across models, unknown types are asked about and relationships not permitted left out; at the pointer, selected, said, one undoable step. *Copy* in the model tree, and Ctrl/⌘+C there, copies concepts to place in a diagram. *Duplicate view* now places a view's nodes and links with the same code (`placement-copy.ts`), and the view manager writes a connector's text (`setConnectorText`) — *clipboard.test, canvas-clipboard.test, view-manager.test, model-explorer.test, workbench.test, help.test, workbench.spec*
- **Every bundled package's licence, shipped with the app** (Req 15.5, 15.9; key design decision 18): minification keeps only the comments marked `/*!` or `@license`, and many packages mark none — Cytoscape.js, diagram-js and D3 among them — so their notices were not shipped. A build plugin of la-gram's own (`scripts/third-party-licences.mjs`) now writes `third-party-licences.txt` beside the web app's and the desktop renderer's `index.html`: each of the 66 npm packages the bundle's emitted modules come from, with its version, its declared licence and the text of each licence and notice file it ships (a package shipping none with its author and source). *About la-gram* links to it as *Third-party licences*: beside the web app it runs from; from the desktop app, the published web app's. The desktop app's main and preload bundles emit no npm code, and la-gram-git keeps its packages as imports, so neither carries the file — *third-party-licences.test, help.test*
- **Fixed: a model written with its prefixes in another order on another machine** (Req 9.12): the metamodels' prefixes were written in the order the store returned their `vann:` declarations — the order the metamodels were loaded in, which is the order their files happened to arrive in. The same model was written `am4vp:`, `am4:`, `am4mm:` on one machine and otherwise on GitLab's runner, where `la-gram-git check docs-site/examples` (the `package` job) failed the example written here; the web app could reorder a model's prefixes between two saves with no change. They are now written in order of their names (`am4:`, `am4mm:`, `am4vp:`) after the standard ones; a model saved before is rewritten once (`la-gram-git fix` does it), and the documentation's example has been. *model-io.test*
- **The Graph tab's forces** (Req 17.13, 17.11; key design decision 17): the live Force layout's link distance, charge and collision radius were fixed, so a graph too tight to read, or too loose to see whole, could only be dragged apart by hand. With Force, *Forces* under *Layout* (folded, so the column stays short in a short panel) has three native sliders, each labelled and showing its value with its unit: *Link distance* 40–400 px (**180 px**), *Charge strength* 0–1 500 (**350**: the push, shown positive so that further right is stronger; d3 and storage keep −350) and *Collision radius* 0.5×–2× (**1.0×**: a factor on the radius from the box's size, so it means the same for any box); and *Reset*. Up to 100 elements without reduced motion the graph follows a slider as it moves, reheated to at least 0.3 and updated at most once a frame (`LiveForce.setParams`, applied at the next frame); otherwise it is laid out again when the slider is let go or a key moves it. A change of forces is one asked for: the graph is framed at rest. The middle element stays pinned; drags, clicks and double-clicks are untouched. Remembered as `la-gram:graph-forces` (one JSON object, brought into range on read, removed by *Reset*); disabled where Force draws rings. The keys are the native slider's, with `aria-valuetext` (*390 pixels*, *repulsion 350*, *1.0 times*) and a focus ring. At the defaults every value d3 gets is the one it got, so the layout, its tests, the limits and the bench rules are unchanged. Also: key design decision 17 says the remembered layout is not migrated; code comments cite key design decision 17, not the git-ignored task folder; the README's benchmark section has the Graph tab sweep and `npm run bench -- --graph`. *graph-force.test, graph-force.property.test, graph-panel.test, workbench.test, workbench.spec*
- **The Graph tab, live** (Req 17.2, 17.7–17.12; key design decision 17): the graph was laid out once and stood still — Rings by default, Force a `cose` layout that ended — and every refresh, 300 ms after any model change, laid it out again and re-fitted it. Force is now the default and live: d3-force's simulation, stepped by la-gram's own frame loop (`graph-force.ts`), drawn by Cytoscape.js. The graph moves into place and comes to rest: animated up to 100 elements; up to 800 laid out without movement (before the first paint, or a slice a frame, within 1.5 s of computing) and shown at rest; above 800 drawn in rings, the stats line saying *drawn in rings: Force lays out up to 800 elements*. Drawn elements start where they are, new ones beside the element they were reached from, turned clear of what is drawn; the element in the middle is pinned; a dragged element pulls those linked to it and is released on drop. The camera moves by itself only at rest, and not once the user has pressed, scrolled or pinched until they ask for another graph or *Fit*; a refresh that changes nothing drawn moves nothing; hiding the tab pauses the layout; under reduced motion it is shown at rest; *＋ New view* takes the positions on screen. A remembered layout keeps its meaning; only the default changed. Tuned so a relationship's type name reads on its line (link distance 180). New dependency, pinned exactly: `d3-force` 3.0.1 (ISC) and `@types/d3-force` 3.0.10; the web bundle +29 KB (+1.3 %), +10 KB gzipped (d3-force and its dependencies about 14 KB of it). The limits measured with `npm run bench -- --graph` under 4× CPU throttling (Apple M4 Pro, Chrome) on a graph model of trees up to 3 000 elements, and checked by every run; `npm run bench` also measures the Graph tab at depths 1–5 on every model. *graph-force.test, graph-force.property.test, graph-layout.test, graph-panel.test, workbench.test, workbench.spec, electron.spec*
- **The desktop apps on app.linked.archi, and linked from la-gram** (Req 15.5, 15.8): a release put the desktop apps in the package registry and on the Releases page only, and la-gram's *Download the desktop app* opened that page, a list of every version's files. A release (not a pre-release) now also puts them beside the web app, in `downloads/` — fetched by `web-deploy` from the registry, each named without its version (`la-gram-darwin-arm64.zip`…), with `SHA256SUMS.txt` — copied with the app and its documentation in one `rsync`, so the three are of one version; `web-deploy` now waits for the desktop jobs. The names stay from release to release, so the links do: *Download the desktop app…* in la-gram's menu opens a dialog linking each platform's app (this computer's first, by its user agent), how to open an unsigned app, the checksums and every release; the README and the documentation's *Desktop app* page link them too. No change to the server's site: `/la-gram/` serves the files as they are. *help.test, workbench.test, release-pipeline.test, workbench.spec*
- **la-gram's documentation in its menu** (Req 15.5): the menu linked to Linked.Archi's guides, the README, the source and the tracker, but not to la-gram's own documentation, published with the web app since the docs site was added. *la-gram documentation* is now the first of the guides, in la-gram's menu, About and the desktop app's Help; the shortcuts dialog ends with a link to *Keyboard and mouse*. From the web app they open the copy served beside it (`docs/`) — the same version, wherever it is deployed; from the desktop app, which has no site, https://app.linked.archi/la-gram/docs/. *help.test, workbench.test, workbench.spec*
- **Views and elements made in the tree, in a folder** (Req 10.16): a view could be made only from the toolbar or the model's row, and an element only by dropping it on a diagram — then filed by hand. The tree's right-click menu now makes them where they go: on the Views group or a folder of views, *New diagram view*, *New catalog view* and *New matrix view* — named, a viewpoint chosen, filed in the folder (from the group, in none) and opened; on the Elements group or a folder of elements, *New element…* — a type chosen from the palette's element types, grouped as the palette groups them and filtered by what is typed, then a name, the type's offered — made in the model and filed there in one undoable step, in no view, the tree revealing and selecting it to be dragged onto a diagram. An element type's row offers *New ‹type›…*, which asks no type. The Relationships group makes nothing new: a relationship needs its two ends. `ModelSession.createView` takes the folder, written with the view. *model-explorer.test, workbench.test, workbench.spec*
- **An element's picture shown in a box; a picture in the badge** (Req 3.17, 3.20; core-vis 0.8, core-vis shapes 0.4.0): an element's own picture for a presentation (*Pictures by presentation*) was drawn only where the element is drawn as its icon, so on an ArchiMate box — box with badge, the default — choosing the presentation showed nothing, while its name for that presentation showed. It is now drawn inside the box too, at the placement's image position (the top left by default), unless the placement has a picture of its own inside or as its badge; the badge stays the type's glyph. The Image tab's *Draw it* has a third choice, *in the badge, in place of its type's glyph* — for the placement's own picture, its `arch-vis:iconSymbol` drawn `ShapeWithBadge`, as core-vis already said; and, with no picture of its own, *Draw it* is about the element's own picture: inside, as the figure, or in the badge, which core-vis 0.8's new `arch-vis:useElementPicture` says — the badge following the element's picture as it changes, where a copy in `iconSymbol` would not. *Use its element's own picture* gives up a picture of the placement's own for it (where *Draw it as its own picture* drew it as the figure only). The tab tells the badge from the figure by the mode drawn in, not by `iconSymbol` alone. And a change made in one scope keeps the tabs in it: a change emptying the presentation's own look had switched them to every presentation. The Figure tab treats the element's picture in the badge as it does a picture of the placement's own: no figure marked, and a figure picked puts the type's glyph back. The documentation site describes it (*Appearance › An element's own picture*, the Image and Figure tabs, *Properties*, the vocabulary in *File formats*), with the namespace move's triple terms, the relationships kept in step on opening, and the History tab's scrolling. In meta: core-vis 0.8 (the term, the rule, the notes on `iconSymbol`, `image`, `IconCentric`), core-vis shapes 0.4.0, the example, DD-35, the guide page, the visual notation guide. *appearance.test, appearance-render.test, workbench.test, workbench.spec*
- **Fixed: a long history could not be scrolled**: the History tab's checkpoints and Git commits ran past the bottom panel and were cut off — the page gives the other tabs' panels `overflow: auto`, not the History panel. It now fills its tab as a column: the message field, the status and the Git status stay at the top, and the list and the one selected each scroll on their own in what is left. *workbench.spec*
- **Fixed: a namespace change left the reified triples behind** (Req 7b): moving a model into another namespace rewrote every IRI of a statement's subject, predicate and object, but not the IRIs inside an RDF 1.2 triple term — the `<<( source predicate target )>>` a relationship `rdf:reifies` — so each relationship went on reifying a triple of its ends' old IRIs, which the model no longer has. `planNamespaceChange` now finds and rewrites IRIs inside triple terms too. A model moved before the fix is repaired when it is opened (`ensureReifies`): a relationship whose triple term names other ends than its `arch:source` and `arch:target` reifies its own again, the predicate kept. The test that the move leaves no old IRI behind looked at statements' values only, which a triple term has none of: it now looks inside them. *model-namespace.test, model-session.test*
- **Named "Semantic Modeller for Enterprise and IT Architecture"**: "Semantic Architecture Modeller" read as a modeller of *semantic architecture*, when what is semantic is the modelling. The tagline is now "Semantic Modeller for Enterprise and IT Architecture" — the page's title before a model is open, About, the desktop app's About panel and Windows file description, `package.json`, the README's first line and the Releases page.
- **About and the README: any metamodel, not only meta.linked.archi's**: About said la-gram models "the languages Linked.Archi publishes", and the README listed only the bundled metamodels and meta.linked.archi's catalogue, as if those were all it took. They are reference metamodels: la-gram works with any metamodel that follows the Linked.Archi principles — one's own too, loaded by its address or from a file (*Metamodels › Load by IRI…*, *Upload metamodel or asset file…*) — and both now say so.
- **Help under the name** (Req 15.5): the toolbar had a *Help* menu of its own, one too many on a narrow window. It is gone: the icon and name at the top left open la-gram's menu — *About la-gram* first, the keyboard shortcuts, the guides, la-gram's downloads, README, source and tracker — where a click on them opened About alone. The desktop app's own menu bar keeps its Help, as its platform has it. *workbench.test, workbench.spec*
- **Releases: the desktop apps and the web app from the pipeline** (Req 15.8): the desktop app could only be packaged on one's own machine, and the web app was published nowhere. A tag `la-gram-v<version>` now has the pipeline (after the tests) package the desktop apps on GitLab's Linux runners — macOS for Apple silicon and Intel, Windows x64, Linux x64 and arm64; unsigned; @electron/packager builds each with its target's Electron, keeping the macOS app's ad-hoc signature — upload them to the project's package registry and list them on a Release, and copy the web build over SSH to the server of app.linked.archi, as meta.linked.archi's deploy does; nginx serves it under `/la-gram/` (the host's site for app.linked.archi, kept with the host's configuration — its exact name taking the host over from the `*.linked.archi` catch-all, the wildcard certificate, `/` sent to `/la-gram/` until the platform comes, caching, compression, the WebAssembly and Turtle types, the desktop app's Content-Security-Policy with https and wss connections; the README says what la-gram needs of it). A pre-release tag (`-rc.1`) gets its desktop apps and its Release, and leaves the web app as it is. The `web` job builds the web app on every merge request too; the desktop jobs are manual there. The deploy variables are protected and scoped to the environment `production`, the SSH key a *File* variable left *Visible* (GitLab masks no value of several lines; as a file it is never printed). The README walks through a release command by command, and what to do when a job fails. Packaged off macOS, the macOS app's bundle has no valid seal — as when packaged on a Mac without signing — which macOS reports for a downloaded copy as "damaged", with no way to open it; the job signs it ad hoc with rcodesign 0.29.0 (pinned, its checksum checked) so that Privacy & Security's *Open Anyway* opens it. Windows needs a publisher: `win32metadata` in `scripts/package-electron.mjs` (*Linked.Archi*). Tried: the packaging commands in `node:22` (amd64) for macOS arm64, Windows x64 and Linux arm64 (Electron fetched from a mirror, GitHub's downloads failing at the time), the apps checked on a Mac (the macOS binary runs on Apple silicon, its symbolic links and icon kept; the Linux binary's mode kept); a full ad-hoc signature made with `codesign` turns Gatekeeper's verdict from an invalid signature to an unidentified developer; and the nginx configuration in nginx 1.24 with the app run through it — loading, About, SVG and PNG export — under the policy. Not tried: rcodesign itself (not run here), and a pipeline on GitLab. Help has *Download the desktop app* (the Releases page; not in the desktop app's own menu). The README says how to release, and what to set up once.
- **Help, About, and the icon by the name** (Req 15.5–15.7): there was no help and no About, the name at the top left was plain text, and the desktop app's Help menu linked to Electron's site. The toolbar now starts with the icon and the name — a button opening About — and has a *Help* menu: the keyboard shortcuts (a dialog, Ctrl or ⌘ as the platform has them, each checked against the code that binds it), the Linked.Archi guides, la-gram's README, source and issue tracker (*Report a problem or an idea*), *About la-gram*. About shows the version, where it runs, the metamodels loaded and the bundled snapshot, the licence and the main open-source components with their versions and licences (read from their packages at build time, `__LA_GRAM_BUILD__`), and copies that as a line for a report. The dialogs have a new, optional `details` (a header, headings, text, links, two columns; `info` shows the same as text where a `Dialogs` offers none). The desktop app's menu bar keeps the usual menus with la-gram's Help, and its About panel has the version, the tagline and the licence. The links are in one place (`src/help-links.ts`), for both. The README says what to install (Node 22 or later; Chrome only for the browser tests and the icons) and has a section of its own for the desktop app — running it from a checkout, packaging it, opening the unsigned app. Also: the toolbar wrapped and squeezed the model's name to a letter below about 1600 px; it now holds everything from 1100 px, its selectors narrowing and then dropping their names, the panel toggles their words. *help.test, dialogs.test, workbench.test, workbench.spec*
- **A favicon, an app icon, and the model's name in the title** (Req 15.4): the tab showed the browser's default icon and the desktop app Electron's; the title said "RDF Architecture Modeller", whatever was open. The favicon is now the Linked.Archi mark — the "A" drawn as a graph, in its teal, red and yellow — simplified for 16 px (bolder lines, the filled nodes only): `src/icons/favicon.svg`, with `favicon.ico` for browsers that take no SVG favicon. The desktop app's icon is the same mark on a tile (`app-icon.svg`; the bare mark at 32 px and less): `app-icon.icns` and `.ico` for the packaged apps, `app-icon.png` for the window and, unpackaged on macOS, the Dock. `npm run icons` renders them all. The title is the open model's — "• Payments platform — la-gram" while it has unsaved changes — in the tab and the desktop window; before one is open, "la-gram — Semantic Architecture Modeller", which `package.json` and the README's first line now say too. *mount-ui.test, workbench.test*
- **Fixed: glyphs broken in an exported PNG; export from the right-click menu** (Req 14.1–14.3): the exported SVG linked to its pictures — the glyphs at the app's own addresses — and a PNG, drawn from that SVG as an image, which loads nothing from outside itself, showed every glyph as a broken image; an SVG file opened away from the app lost them too. The export now puts each picture into the file as a `data:` URI (read once, however often it is drawn); one that cannot be read — a site that gives no CORS permission — stays linked in an SVG, is left out of a PNG, and is named in a message. The SVG is written as XML (a non-breaking space in a name had made it unreadable as XML) with every `<defs>` of the canvas, not only the first, and the PNG at twice the drawn size. *Export view as SVG* and *Export view as PNG* are on the empty canvas's right-click menu, as in the File menu. *svg-png-exporter.test, view-canvas.test, workbench.test, workbench.spec*
- **Every look per presentation** (Req 3.21): only the Image tab worked per presentation. Now the Appearance, Figure and Image tabs share a scope bar — the look for the presentation chosen, or *The same in every presentation* — for an element's placement, a group, a note, a shape and a line: colours, fonts, line style, figure and picture can each be set for one audience, shown with what is drawn otherwise as the defaults; the Figure tab says the notation's figure out for one presentation when the look for every one says another. Groups, notes, shapes and lines are drawn per presentation; the format painter copies and gives the look for the presentation chosen; the model tree shows an element's own picture as its icon. *view-manager.test, workbench.test, workbench.spec*
- **Pictures and looks per presentation** (Req 3.17, 3.20; core 0.5.0, core-vis 0.7 — meta's DD-35): the Image tab set one picture for a placement, whatever the audience. With a presentation chosen, it now sets the picture for that presentation alone — a picture inside the box for developers, the picture as the figure for executives — or *the same in every presentation*: a placement may have a style for every presentation and one for each (`arch-vis:style` is no longer single-valued; the one for the presentation chosen is drawn over the other). And an element has *Pictures by presentation*: its own picture for every presentation and one for each (`arch:prefVisNotation`, `arch:altVisNotation` → a `schema:ImageObject` with its address and context), drawn where a placement of it is drawn as its icon — *Draw it as its own picture* in the Image tab — while box-with-badge keeps the type's glyph. The Label and Image tabs' *The same in every presentation* goes back to its default when the presentation is switched. Core's and core-vis's shapes check pictures and styles per context. The task, requirements and design are in `.agents/tasks/pictures-per-presentation/`. *element-pictures.test, view-manager.test, element-manager.test, appearance-render.test, workbench.test, workbench.spec*
- **Fixed: a name for a presentation sometimes not drawn** (Req 3.19): two causes. ArchiMate 3.2 and 4.0 name their presentation contexts alike, so with both loaded the toolbar and *Names by presentation* listed each name twice: a name typed against 3.2's *Developer / Engineering* while 4.0's was chosen was in the model, and never drawn. Two contexts that share a name are now each followed by their scheme's (`contextChoices`). And the labels were redrawn by looking each shape's placement up by its node: a shape drawn before its placement was in the store knows only its element until the next sync, and a name typed in the panel — followed by no sync — was not drawn on it; such a shape is now found by its element's first placement. *presentation-contexts.test, workbench.test*
- **Fixed: what a deleted element or relationship leaves behind**: deleting an element or a relationship from the model took its placements and lines but left their own styles — the Appearance tab's look, the Label tab's expressions — and, now, would have left its names for each audience: triples about nothing in the model, written into the saved file. The cascade (`collectElementQuads`, `collectRelationshipQuads`, a line's quads) now takes a node's or a link's own style with its label expressions, and a concept's SKOS-XL names, each when nothing else points at it. *element-manager.test, workbench.test*
- **Names and labels per presentation context** (Req 3.18–3.19; core 0.5.0's `arch:inPresentationContext`, SKOS-XL): choosing another presentation in the toolbar changed nothing for ArchiMate — every one of its contexts uses the standard notation set — and the Label tab's expressions were scoped to a notation set, so they could not differ between audiences either. They are now scoped to the presentation context itself: the Label tab says what a label says for the presentation chosen ("for Developer / Engineering"), or for every presentation (with none chosen, that is all it edits); a notation's expressions may each be for one context, and a context may say one for everything shown in it. And an element or a relationship has *Names by presentation*: a name for each audience (a SKOS-XL `skosxl:altLabel`, its text also a `skos:altLabel`), drawn in place of its own name — on its label and on a relationship's line — and shown by `{name}`, while that presentation is chosen; `{skos:prefLabel}` shows its own name. Core's shapes check the names (one literal form, one context, one name per context and language, its plain form). *context-names.test, label-expression.test, view-manager.test, notation.test, palette-generator.test, property-panel.test, workbench.test, workbench.spec*
- **What a label says, per presentation** (Req 3.18; core-vis 0.7's `arch-vis:labelExpression`, `LabelExpression`, `expression`): an element's label was its name, whatever the audience. The Label tab now says what it says as an expression — its name, its type, a property's values, a path, each line a line of the label, a line with nothing to show left out — for the presentation selected now (its notation set) or the same in every presentation. A notation may say it for a type, or for everything a set draws, so a presentation that picks another set picks its labels too. *label-expression.test, view-manager.test, notation.test, notation-shapes.test, workbench.test, workbench.spec*
- **A picture as the figure** (Req 3.17): a picture could only be drawn inside an element's figure, its outline and name around it. The Image tab's *Draw it* now also puts it *as the figure, its name under it*: the placement's own `arch-vis:iconSymbol`, drawn `IconCentric` as a vendor notation's icon is — core-vis's own terms, nothing new — not recoloured by the icon colour; *inside the figure* moves it back. The Figure tab marks none of its figures while it is so, and a figure picked there puts the notation's glyph back. *appearance.test, view-manager.test, appearance-render.test, workbench.test*
- **Glyphs and pictures after a sync; a picture file kept in the model** (Req 3.17): the static servers send no cache headers, so after the assets were synced again a browser could draw a glyph or a picture from its copy of the old file (a data object's cylinder glyph, long replaced). A build now puts a digest of its assets on each asset's address (`assetUrl`, `?v=…`, `__LA_GRAM_ASSETS_VERSION__` in `webpack.config.js`): other assets, other addresses; the servers read the path alone. The Image tab gains *Choose file…* — a picture file of up to 200 KB kept in the model as a `data:` URI; a larger one, or a file that is not a picture, refused with the reason — and, with no picture in the model yet, says where they will be listed. *workbench.test, workbench.spec, smoke.spec*
- **Where a line's text sits** (Req 3.15, 4.18; core-vis 0.7's `arch-vis:labelAnchor`): a relationship's name and a line from a note's text were always at the middle of the line unless dragged. The Appearance tab of a line now puts it near its source, at its middle or near its target — on the line's own style, or for a whole relationship type on its notation — clear of the end by as much as the text reaches along the line. A name moved by hand stays where it was put until another place is chosen; *Move name back to the middle* is now *Move name back to its place*. *appearance.test, view-manager.test, notation.test, appearance-render.test, workbench.test, workbench.spec*
- **The Image tab** (Req 3.17; core-vis 0.7's `arch-vis:image`, `imagePosition`): a picture could not be drawn in an element or a figure. The Image tab now gives the selected one — an element's placement, a group, a note, a shape — a picture: an https address or a `data:image/…` URI typed (anything else is refused where it is typed), or one the model already uses picked; placed in a corner, at a side, in the centre — at its own size, made smaller to fit — or filling it, over the fill and under the text and glyph. Linked, not copied; drawn once it has loaded. *appearance.test, view-manager.test, appearance-render.test, workbench.test, workbench.spec*
- **Text on a line from a note** (Req 3.13, 3.15): a line from a note could say nothing. Its text is now the link's `skos:prefLabel`: typed on the line (double-click, or F2), or as its *Text* in the panel's information tab; drawn at its middle in its own font and colour, whatever the *Relationship names* switch says, dragged elsewhere as a relationship's name is (the view's `arch-vis:LabelNode`); emptied, it is gone; copied with its view. Its Appearance tab adds the font and font colour. *view-manager.test, appearance-render.test, rdf-label-editing.test, workbench.spec*
- **Format painter** (Req 3.15): a look could be given to several things only by selecting them together. The canvas toolbar's 🖌 now copies one: the first click picks what to copy from, each click after gives its own look to what is clicked — what that kind of thing has of it, a value the look leaves unset taken back to the default, the figure left as it is — each one undoable step; Esc, the button again or another view puts it down. *workbench.test*
- **A merge keeps both placements** (Req 18.19): both sides placing the same element on a diagram kept only the placement whose IRI sorted first — from before an element could be placed twice. Both are kept now, each with what its side drew at it, and the Conflicts tab offers *Keep only mine* or *Keep only theirs*. *model-merge.test*
- **Appearance: wrapping, bottom text, several selected; the benchmark** (Req 3.15): a placement in a font of its own was wrapped by la-gram's 0.55em estimate, too late for a wide or bold font and too early for a narrow one — measured in its font now, in a browser (`wrapLabel`'s `font`). Renaming text set at the bottom of a shape, the box grew downwards as lines were typed; its top padding now follows what is typed, the last line kept at the bottom. With several selected, the tab showed the first one's values as if all's: a field where they differ now says *mixed* (`AppearanceSelection.mixed`). The model-questions benchmark failed under the full suite's load, its files running side by side: a question over its limit is timed again, up to three runs, the fastest kept — a question that grows with the square of the model is slow every time. *workbench.test, workbench.spec, questions-bench.test*
- **The other figures in the Figure tab** (Req 3.16): with every ArchiMate element drawn as a box with its glyph, the shapes they were drawn as before — banded, tabbed, wavy and 3D boxes, the cloud, the ellipse, the folder — were out of reach. Meta's notations now declare them as each type's `arch-vis:alternativeStyle` (core-vis 0.7), and the Figure tab offers them beside the notation's own figure, the icon and the shape alone, each with its preview; picked, the placement's own style takes its `shapeType` and `renderingMode`, drawn and docked as that shape. *notation.test, workbench.test*
- **A relationship's typical ends in the guide, from its predicate** (Req 3.10): the type guide's *Typically from* and *Typically to* read `arch:domainIncludes` / `arch:rangeIncludes` off the relationship type only, so ArchiMate 4.0's relationships — whose hints are on their predicate (`am4:serves`) — showed none. They go on properties only (meta's rule; meta's other languages now follow it), so the guide reads them through the type's unqualified form as well. The palette and the relationship proposals already read both. *type-guide.test*
- **A line from a note: its style and its ends** (Req 3.13, 3.15): a line drawn from a note, a group or a shape was always dashed with no ends. Its Appearance tab now sets its line style (solid, dashed, dotted) and an arrowhead, a diamond or a dot at either end, on its own style as core-vis's `arch-vis:lineStyle`, `sourceDecor` and `targetDecor` — the terms a relationship's notation uses — drawn with the markers a relationship's ends are. *appearance.test, appearance-render.test, workbench.spec*
- **ArchiMate elements drawn as a box with their glyph** (bundled ArchiMate 4.0 and 3.2 notation): a business object, a data object, a product and (3.2) a contract were drawn as banded or tabbed boxes with no badge, a work package as a rounded box with none, and a device, equipment, facility and plateau as 3D boxes — and the glyphs never drawn were wrong or rough: a business object's a dog-eared page (an artifact's), a data object's a database cylinder, a product's, a contract's and a work package's placeholders. In meta's notation now — and so in la-gram's bundled copy — each is a box (a work package's rounded) with its glyph as a badge: an object's a small box with a band across its top, a product's with a tab, a contract's with two bands, a work package's a loop with an arrow. A deliverable, and in 3.2 a representation, is a box too — a deliverable's glyph a page with a wavy bottom, a representation's with a band as well — and a meaning and a value, a cloud and an ellipse before, a motivation element's cut-corner box with a cloud or an ellipse as its glyph; a value stream's glyph is a chevron. Every element now has a badge but the junctions. A grouping, a dashed folder with its name in the tab, is a dashed white box (4.0's was beige) with a folder glyph, its name at its top left — said by the notation with core-vis 0.7's `textAlignment` and `textPosition`; a name aligned left or right now starts at the shape's edge, kept clear of the badge only on the badge's side. Their published pictures show the same. The banded, tabbed and 3D boxes and the folder stay declared, as the other figure each may be drawn as. *notation.test, archimate-pictures.test, custom-shapes.test, notation-integration.test, workbench.spec*
- **A notation's look, renaming in place, and a Figure tab** (Req 3.15–3.16): a notation could set an element's colours and outline only — la-gram read nothing of a font, a line width or where its text sits — and renaming in place always typed in la-gram's font, centred over the whole shape, wherever the name was drawn. Now a notation's style may set core-vis 0.7's font, line width, text placement, gradient and icon colour, drawn beneath a placement's own and shown as the Appearance tab's defaults; the in-place box takes the name's font, size, style, colour and place as drawn — in a group's tab, from a note's top left, under an element drawn as its icon. A *Figure* tab draws an element as its shape with its icon, as its icon with its name under it, or as its shape alone (`arch-vis:renderingMode` on its own style). The bundled core-vis is 0.7, its shapes 0.3.0, and the catalogue regenerated (`npm run sync-assets` from a scratch copy of meta's generated site). *notation.test, appearance-render.test, rdf-label-editing.test, view-manager.test, workbench.test, workbench.spec*
- **Appearance tab** (Req 3.15, Req 13.6): how a placement, a relationship's line, a figure or a line from a note looks could not be set — a figure's three colours were all there was, and a converted model's own colours were read for figures only, an element drawn in its notation's whatever the file said. Now, selected on the canvas, the property panel has an *Appearance* tab laid out in rows of two: fill colour and gradient, fill opacity, line colour, width, opacity and style, icon colour, text alignment and position, font (name, size, bold, italic, underline) and font colour — the fields every one selected has — each with a reset, and *Reset all*; with *Notation only* on, the tab says the look set there is not drawn, and a button turns it off; a change applies to every one selected as one undoable step. The look is the placement's or the line's own core-vis style (`setAppearance`; a converter's blank-node or a shared style copied first), copied with its view, drawn over the notation's; the toolbar's *Notation only* switch leaves it out. Gradient, icon colour, alignment, position, line width and font style are core-vis 0.7's new terms (`arch-vis:gradient`, `iconColor`, `textAlignment`, `textPosition`, `lineWidth`, `fontStyle`); a gradient is a `linearGradient`, an icon colour an SVG filter over the glyph, each in the shape's own `<defs>`. A colour's alpha is read as meant — CSS's 0–1, or the exchange format's percentage as converters write it — and written `#rrggbbaa`. The Exchange import reads each node's and connection's `<style>`. The figures' colour pickers moved to the tab. *appearance.test, view-manager.test, appearance-render.test, archimate-importer.test, workbench.test, workbench.spec*
- **Groups and notes from the ArchiMate converter** (Req 3.13): `archimate2linkedarchi` wrote an exchange file's groups and notes as plain `arch-vis:Node`s without their text, which la-gram does not draw — nor the lines from them. It now writes them as core-vis documents (a `ContainerNode`, a free `LabelNode`, their text `skos:prefLabel`), and la-gram opens them as figures, the lines from notes as lines only. A converted figure's style is a blank node in the Exchange file's `rgba()` colours: recoloured, the figure gets a style of its own, the converter's copied into it (`ownFigureStyle`), so a colour never changes a style shapes share; a blank-node style goes with the node or line it styles; and the colour pickers show `rgba()` as `#rrggbb` (`hexColour`). *converter-models.test (the ArchiMate converter's groups, notes and the lines from them; a colour, as a colour picker shows it)*
- **Lines from notes** (Req 3.13, Req 13.4): a note could not point at what it is about — a connect from or to a figure was refused. Now Connect from a note, a group or a shape (or onto one) draws a line standing for no relationship: thin, dashed, grey, nothing in the model; stored as a core-vis `arch-vis:Link` with no `arch-vis:archRelationship`, its link its own key, so it is routed, re-pointed, deleted, removed with an end, copied with its view and undone as a relationship's line is. Selected, the panel says *Line* and what it joins. An Exchange file's lines between nodes (a `connection` with no `relationshipRef`) import as these. *view-manager.test (a line from a note), view-canvas.test (lines from a note), archimate-importer.test, workbench.spec (figures from the toolbar)*
- **Fixed: deleting an element after one of its lines was removed by the store** (a collaborator's change, an undone store edit) threw: the removed line was still listed on its ends, and diagram-js deleted it again, parentless. A line removed by the store is now taken off its ends. *view-canvas.test (lines from a note: a line taken off by the store)*
- **Figures: colours, and their own panel** (Req 3.13): selected, a group, note or shape showed the element panel — a *Name* and a *Definition* it has no use for. Now the panel shows its *Text* and colour pickers for its fill, line and text, each with a reset to its kind's colour; the colours are written on the figure's own core-vis style (`arch-vis:fillColor`, `lineColor`, `fontColor`), drawn wherever the view is open and undone as a canvas step. *view-manager.test (figure colours), view-canvas.test (figures), workbench.spec (figures from the toolbar)*
- **A relationship drawn more than once in a view** (Req 3.14, Req 4.20, Req 13.4): with an element placed twice, drawing the relationship the model has from its other placement made a new relationship — a relationship could be drawn once per view, so the reuse question was not asked. Now each line is a link of its own (routed, its name moved and deleted on its own; the relationship leaves the view with its last; renamed or retyped on one line, every line shows it), the question is asked unless it is drawn between those two placements already, and *Use the existing* draws it again there. Exchange files drawing a relationship twice import so. On the way: a diagram-js listener of la-gram's returned a value (`Set.delete`), which stops the event — every later listener of a removed connection missed it. *view-manager.test, view-canvas.test (a relationship drawn more than once), archimate-importer.test*
- **An element placed more than once in a view** (Req 3.14, Req 13.4): dragged from the tree onto a view that shows it, an element is placed again; each placement a node of its own — moved, resized, nested, deleted on its own, the element leaving the view with its last — its name and type on every placement, renamed or retyped on one. A line joins the placements it was drawn between; a further placement gets no lines of its own. Selecting the element selects every placement. The first placement keeps the element's IRI as its canvas id, so a view placing each element once is drawn as before; the view manager keys a node by its IRI wherever it keys an element's. Exchange files' second placements import (they were skipped), each connection between the placements it joins. *view-manager.test, view-canvas.test (an element placed more than once), archimate-importer.test, workbench.spec*
- **Figures: groups, notes and shapes** (Req 3.13, Req 13.4): drawing with no model element — a group with its name in a tab, a sticky note, the core-vis shapes — from the canvas toolbar's *Shapes* row (collapsible, remembered), dragged on or clicked and placed. Stored as core-vis nodes (`ContainerNode`, its style's `shapeType`; a free `LabelNode` for a note), their text `skos:prefLabel`; a figure's node is its key wherever an element's IRI keys a node, so moving, resizing, nesting elements in a group, renaming, deleting, copying the view and undo go the ways an element's go. No relationship ends on a figure; a note holds nothing; selected, the panels say *Group*, *Note* or *Shape*. An Exchange file's `Container` and `Label` import as a group and a note (they were skipped), with their text and what was inside them. *view-manager.test (figures), view-canvas.test (figures), archimate-importer.test, workbench.spec (figures from the toolbar)*
- **A relationship's name fits its box** (Req 4.17): the box was sized from a per-character estimate, a little wide or narrow; the browser's text metrics measure it now (`textWidth`; jsdom keeps the estimate). *workbench.spec*
- **A model opened nested: what the nesting stood for, drawn when taken out** (Req 3.12): an element nested as a converted model was opened recorded no relationship of the view's, so moving it out drew nothing; the relationships the nesting stood for (a type nesting may draw, in its direction) are drawn now, others still not. *view-canvas.test (what a nesting shows)*
- **What a nesting shows, drawn when it is taken out** (Req 3.12): the relationship picked when nesting was created and never drawn, and moving the element out of its container left it undrawn. Now what a nesting stands for is the view's (`arch:inView`, no line): the relationship picked, and any the model has between the two that nesting may draw. Every line between a nested element and its container, of any type and either way — a serving from the element to its container too — goes on nesting and stays the view's, so lines do not cross into the container. Taken out, those are drawn as lines — only the view's, never the model's others between the two. One undoable step with the move; done at its end, as a move of several lays out its lines after the shapes. *view-canvas.test (what a nesting shows)*
- **Drawing a relationship the model already has** (Req 4.20): a line drawn between two elements of a type the model already relates them by, in that direction, not drawn in this view, made a second relationship silently. Now it asks: *Use the existing ‹type›* (drawn here too) or *New ‹type›*; Esc draws nothing (`reuse-relationship.ts`, `RdfModeling.connect`). *view-canvas.test (drawing a relationship the model already has)*
- **A container's name, never covered** (Req 3.12): a container's name went to the top of it on a nesting, but opening the view again drew it in the middle, under what was inside, until something was moved — containers are drawn before what is inside them, so each was drawn empty and never redrawn. The view's drawing now redraws each container once what is inside is drawn, and one a collaborator empties (`redrawContainers`). And what is dropped or moved into the name's band makes the container grow above it: the band is two lines with their padding (34 px), the trigger was 30 px, so the second line could go under (`containerNameBand`, `RdfAutoResize`). *view-canvas.test (a container's name)*
- **Lines above shapes** (Req 4.19): a relationship's line, and the name on it, went under an element moved over it, a container moved after the line was drawn across it, an element created after it or added by a collaborator, an element nested or taken out — and a line drawn from a nested element was put inside that element's container, under the container's later children. diagram-js puts a created or moved shape last among its parent's children. Now every line is the root's and drawn after the shapes (`canvas/rdf-ordering.ts`: diagram-js's `OrderingProvider`, and the same place for the store-led drawing's added and re-parented shapes). On the way: the faster re-stacking of a view (Task 22) placed what changed in the order the changes came, and a line laid out again after its container moved below it went to the front; it places them in their parent's order now. *view-canvas.test (what is drawn above what)*
- **Converter relationships grouped as "ModelConcept"**: in the tree by type every relationship of a converter's model sat in one group, *Model Concept*: a converter types a relationship `arch:QualifiedRelationship` and `arch:ModelConcept` besides its class, and the tree took the first type that was not `arch:QualifiedRelationship`. The same choice decided a relationship's class where la-gram compares relationships of one class (deleting, retyping, derivations); and, for a model whose metamodel is not loaded, the type the canvas drew and the properties panel named. One rule now (`relationshipClassAmong`, `vocabulary.ts`): never a generic core type, and with the class hierarchy the most specific of the rest. *converter-models.test*

- **la-gram-git's release, and its docs** (Req 20.5, 20.9, 20.10; Git collaboration plan, Phase 3, part 2): `.gitlab-ci.yml` releases la-gram-git on a tag `la-gram-git-v<version>` and runs on nothing else — la-gram's tests (benchmarks left out), the package built, packed, installed and run on a smoke model, then from that packed file the npm package (trusted publishing with provenance; `NPM_TOKEN` for the first publish only) and the image `$CI_REGISTRY_IMAGE/la-gram-git` (`packages/la-gram-git/Dockerfile`: Node 22 slim, Git, the packed package), for `linux/amd64` and `linux/arm64` — each built and tried natively, the Arm64 one on gitlab.com's free Arm64 runner, then combined under each tag. The same pipeline runs la-gram's tests and the package job for merge requests and the default branch, publishing nothing. Not run yet: the jobs were run by hand in `node:22` and the image built locally; nothing was published. Docs: the package's README (every command, exit codes, environment, the image), `ci/README.md` (the templates: the token, pinning, own shapes, the image in a job), `packages/la-gram-git/docs/gitaly.md` (the driver on a self-managed GitLab's Gitaly), README's *Releasing la-gram-git*. Fixed on the way: the merge driver failed every file that is not a model — `.gitattributes` routes ontologies and shapes to it by extension — leaving it as ours, in conflict; such a file is merged as Git merges text now. The package's `LICENSE` was a folder (`LICENSE/LICENSE`). `--shapes` had no test, and a shapes file naming no graph (no `owl:Ontology`) made every model fail "could not be opened", naming no file: such a file is refused by name now, before any check (exit 2). The image's use documented in the package's README (tags, digest, `linux/amd64`, a mounted repository, `--shapes` from outside it, the variables for `docker run` in CI, one's own registry) and in `ci/README.md` (GitHub Actions' `container:`); tried with an image built locally: `fix` as the host's user, `--shapes` from a second mount. *cli.test, package.test*
- **Findings told once, and only the model's** (Req 6.4): with both ArchiMate languages loaded, Archisurance's findings came twice where a rule of each language judged the same thing. Meta's `OrphanedElementShape` now targets its own language's elements and junctions, not `arch:Element` (both languages; copied into `assets/`): Archisurance's orphans are reported once — 38, where 45 were reported twice each: seven of its elements are typed with ArchiMate 2's `am:InfrastructureService` and `am:Junction`, which 3.2's ontology does not have, so no 3.2 rule judges them. And the validation engine leaves out what a shape finds of a resource the model only refers to (`ValidationEngine.outsideOnly`): only its types are validated, so the catalogue's viewpoints Archisurance's views name were each found to declare no concept, frame no concern and allow no view type — 27 findings per language, untrue; a resource the model says something of is still validated. And the viewpoint conformance rules (a view without a viewpoint, the conformance of its type, elements and relationships, a viewpoint's completeness) are meta's core's now, stated once: each ArchiMate version's viewpoint shapes had a copy, for any viewpoint, and now import `core-shapes` and add none (`core-shapes.ttl` and both viewpoint shapes copied into `assets/`). Core's shapes are loaded for every model, so a view of any notation without a viewpoint is a Warning. Archisurance: 7 views without a viewpoint, 4 elements and 8 relationship ends outside their view's viewpoint — each once; no finding comes from two shapes. *validation-engine.test, sparql-constraints.test (71 bundled rules)*
- **Meta's ArchiMate rules corrected, and fast** (Req 6.4; assets from linked-archi-meta, changed there 2026-11-06 and not yet committed there): meta's element shapes restated which element types a relationship may connect — flow and triggering only between behaviour elements, assignment only to behaviour, access only from it, specialization only within a type, and in 3.2 a dozen rules more — and rejected relationships its own relationship tables permit: a flow between two application components (with a message about motivation elements), Plateau triggering Plateau, a component assigned to a data object. Meta took them out of both languages (11 shapes in 4.0, 24 in 3.2), keeping what the tables cannot say — names, self-loops and cycles, one whole, junctions, attributes, and 3.2's warnings — and rewrote `OrphanedElementShape` and the viewpoint conformance rules with `MINUS` (the same results; 1.8 s → 17 ms on 25 000 triples, 1–2.5 s → 12 ms on Archisurance). The six files are copied into `assets/` (`catalog.ttl` not: meta's generated one is older than la-gram's). Archisurance: 13 violations, none from the rules (about 65 before); validated in 1.7 s, from 9.4 s. *sparql-constraints.test (74 bundled rules), validation-panel.test*
- **A finding links to its shape** (Req 6.5, Req 20.2): the Validation tab named a finding's source shape by its local name, and not at all when the shape was written inline — most of a metamodel's rules, a property shape inside a node shape. Now the shape is a link to its IRI, which on meta.linked.archi opens the shape's documentation (the IRI on hover); a shape written inline is named by the named shape it is written in (`ValidationResult.withinShape`, found by the validator up through `sh:property`, `sh:node`, `sh:not`, `sh:qualifiedValueShape` and `sh:or`/`sh:and`/`sh:xone` lists, carried through the worker); a model check links to its question. `la-gram-git check` writes the shape's IRI after each finding, and compares findings with the base version by it. `rdf-engine/finding-shape.ts` (`shapeIriOf`, `isIri`, `isLink`); `enclosingShape` (`shacl-validator.ts`). *shacl-validator.test, validation-engine.test, validation-panel.test, cli.test*
- **la-gram-git; the shapes' SPARQL-based rules and missing references in validation** (Req 6.4, 6.12, Req 20; Git collaboration plan, Phase 3, part 1): validation runs the shapes' `sh:sparql` constraints — 47 in ArchiMate 4.0 with core, which ran nowhere — with Oxigraph, in the validation worker on a copy of its data (`rdf-engine/sparql-constraints.ts`; about 0.7 KB a triple), and reports references to what the model does not have (`model-manager/missing-references.ts`), in the Validation tab and in CI alike; a rule's `{$this}` takes the node's name. New findings follow on existing models: Archisurance (both ArchiMate languages loaded) gets about 180 — 52 violations of meta's relationship rules, which its relationship tables permit, and many Info. `la-gram-git` (`src/cli/`, built into `packages/la-gram-git/`, npm `@linked-archi/la-gram-git`): `check` (parses, is as la-gram writes it, refers to nothing missing, breaks no shape — with `--base`, no violation the change adds; the rules advisory; `--shapes`), `fix`, `diff` (by element, `--comment` on the pull or merge request), `merge` (Git's merge driver: no conflict markers), `init` (the CI templates in `ci/`, the merge driver). Also: opening a model that declares a metamodel not loaded yet wrote "the model before it conforms to …" among its triples, saved with it (`ModelSession.setMetamodels` now writes only for a model that is there); `fieldName` moved to `model-manager/field-names.ts` and `formatOfPath` to `model-io.ts`, for the tool; Apache-2.0 `LICENSE`. *sparql-constraints.test, missing-references.test, validation-engine.test, cli.test, create-app.test, workbench.test, bench-model.test; workbench.spec, electron.spec (the rules in the desktop's worker)*
- **Review: the diff by element, Git history in the History tab, Open merge request…** (Req 9.14, 18.4, 18.22–18.23, Task 21; Git collaboration plan, Phase 2): `model-manager/model-diff.ts` compares two versions by element — each concept added, removed or changed, a single value (the merge's rules) as old → new, other values added and removed, a relationship's triple and `rdf:reifies` under it, a view's shapes placed, removed, moved, resized, rerouted, reconnected — and `model-diff-text.ts` words it, in the tab (`<model-diff-view>`) and as Markdown; 200 ms on 350 000 triples. The History tab shows a checkpoint's changes that way, or as triples; for a bound model it lists the file's Git commits beside the checkpoints (`MountedUi.setGitHistory`, `git/git-history.ts`), read when the tab opens and on *Read again*, a token asked only then; a commit's changes against the one before it or the model now; *Open this version*, undoable, the binding kept; and, on another branch than the default, the branch against it first. *Open merge request…* (File menu, bound models; `git/git-review.ts`) proposes the bound branch for the default one — a pull request on GitHub, a merge request on GitLab — titled by its last commit, described by its changes by element, editable; an open one is named instead; offered after a save that made a new branch. Providers gain `fileCommits`, `findMergeRequest`, `openMergeRequest`; GitHub's token needs *Pull requests: read and write* for it (the token dialog says so). A form gains a `textarea` field. Also: the workbench's Questions-menu count is 38 (ArchiMate 4.0's question set grew on 2026-11-03/04). *model-diff.test (`src/__tests__/fixtures/diff/`), model-merge.property.test, model-merge-bench.test, providers.test, git-review.test, git-history.test, history-panel.test, git-module.test, workbench.test; git-merge.spec (Chrome: a save to a new branch, its pull request, the History tab's branch entry)*
- **Merge with the newer version, the Conflicts tab, Update from main…** (Req 18.7, 18.18–18.21; Git collaboration plan, Phase 1, second part): a save refused because the file moved on offers first — for the file the model is bound to — *Merge with the newer version*: the model, the file it was opened at and the branch's head merged three-way; committed to the same branch, merged again when the branch moves on meanwhile; with changes made on both sides to the same thing, nothing is committed and a **Conflicts** tab lists them — *Keep mine* / *Take theirs*, *Keep it* / *Delete it* for a deletion, each choice one undoable step that can be changed — and the next save commits on top of the head. *Update from main…* (File menu, bound models) merges another branch, the default first, into the model — its own branch first when it moved on — and commits it so the host counts it as merged: a merge commit on GitHub (Git database API: both heads as parents, the branch moved without force), a new branch started from main on GitLab, whose REST API cannot make one; with conflicts, the next save records it (`GitBinding.update`). A save asks first when conflicts are not chosen, and, once a session, when the model has blank nodes. Providers gain `mergeBase` (both hosts) and `commitMerge` (GitHub); a module can add a bottom tab (`MountedUi.addBottomTab`) and name concepts and properties as the panels do (`describeConcept`, `propertyName`); the Validation tab's badge no longer clears another tab's. Also: the model's `dcterms:modified` stamped on both sides keeps the later one, in the room and the merge (no conflict); two placements drop the `arch:inView` written with the dropped side's links. `git-merge.ts`, `merge-support.ts`, `conflicts-panel.ts`. *git-merge.test, providers.test, conflicts-panel.test, git-module.test, model-merge.test, single-valued.test, rdf-yjs-binding.test; git-merge.spec (two clients in Chrome against a fake GitHub)*
- **Merging two versions of a model** (Git collaboration plan, Phase 1, first part — no UI yet; design, *Merging versions*): `model-manager/model-merge.ts` merges two versions made from a common one over canonical N-Triples, and returns the conflicts as data: a single value set differently (per language for names), a concept deleted on one side and changed or referred to on the other (a new relationship, node or folder entry pointing at it included), bounds and routes changed on both sides — each merged as a whole, as are a relationship's connection and a concept's types — the same element placed in a view by both, and count limits the combination breaks (by the in-app SHACL validator). While a conflict is open the merged model holds base's version, or keeps a deleted concept; each conflict lists, per side, the lines that resolve it, and for a deletion they take with it what the other side hung on the concept. A TriG file's graphs are read into one model and the save partitions it again. 350 000 triples merge in about 0.5 s (reading one version from Turtle: 0.5–0.6 s). Departures from the spec's reference merge: base's value is held rather than neither (which would leave a retargeted relationship without its end), and the connection, types and two placements are units the reference does not have. *model-merge.test (a fixture per kind, `src/__tests__/fixtures/merge/`), model-merge.property.test (fast-check: either side as ours, a version with itself, disjoint edits), model-merge-bench.test*
- **Single values defined once, with the metamodels'** (Req 17.8): the room kept one value only of a fixed list of properties. Which properties take one value — or one per language — is now defined in `rdf-engine/single-valued.ts`, for the room and the merge alike: the built-in list, and the loaded metamodels' `owl:FunctionalProperty` (every subject), `sh:maxCount 1` and `sh:uniqueLang` (the classes a shape targets and their subclasses; a shape nested in `sh:or`, `sh:xone` and the like, and `sh:maxCount 0`, are not read; `sh:targetSubjectsOf` the property itself counts for every subject, as core's `arch:inModel` shape). A room now also settles styling (`arch-vis:fillColor` …), `arch:inModel` and the metamodels' own capped properties. `SingleValued`, `App.singleValued()`, `RdfYjsBindingOptions.singleValued`. *single-valued.test (the bundled ArchiMate 4.0 and core files too), rdf-yjs-binding.test, create-app.test*
- **Moving a relationship's name** (Req 4.18; key decision 16): a name shown on its line is dragged off the middle — a press on the name drags the name, even over the segment handle diagram-js draws on the line's middle; elsewhere on the line the line's handles work as before; Esc drops it. The view keeps where it was put: an `arch-vis:LabelNode` (`{link}-label`), hung on the relationship's `arch-vis:Link` with `arch-vis:label`, in the view, with its bounds, as core-vis and its shapes have it — no change to meta. The name keeps its offset from the middle of the line as the line is re-routed or its ends move, its bounds written with the route in the same undoable step; it is read back when the view opens, follows a collaborator's move, goes and comes back with its link (removed from the view, from the model, its view deleted) and is copied with its view; a label node another tool wrote as a blank node is read. Right-click › *Move name back to the middle* drops it. `rdf.link.label.move`, `RdfLinkLabelMove`, `MoveLinkLabelHandler` (`rdf-link-label.ts`); `labelOffsetOf`, `RdfBusinessObject.labelOffset` (`rdf-renderer.ts`); `ViewManager.setLinkLabel`, `LinkInfo.label`; the cascade's link quads. *view-manager.test, rdf-renderer.test, view-canvas.test, workbench.spec*
- **Relationship names on the canvas** (Req 4.17, 11.2, 11.9; key decision 15): a relationship's name was drawn nowhere on the canvas and could be edited only in the model tree's dialog. The canvas toolbar now has a *Relationship names* switch, off by default and remembered in this browser; on, each relationship with a name of its own shows it at the middle of its line — wrapped at an element's width to three lines, on a white box the line stops at, under the badge on a derived line — and one without shows nothing (not its type). A relationship is named on its line as an element is in its box: double-click the line or the name, or select it and press F2 (the right-click menu's *Rename*, which opened the dialog), shown or not; emptied, the name is removed; one undoable step (`rdf.element.relabel`). Not on a derivation the model does not state, as in the tree. The line follows a rename made elsewhere (`syncFromStore`), reading the name from the model alone (`modelNameOf`, `ConceptDescription.modelName`) so drawing a view keeps clear of the every-graph read Task 22 took out; the export's crop takes the names in. Nothing is written to the view. `connectionLabelLayout`, `drawnConnectionLabel`, `RenderOptions` (`rdf-renderer.ts`); `isRenamable` (`rdf-label-editing.ts`); `isRelationshipKey` (`relationship-resolution.ts`); `DiagramCanvas.setRelationshipNamesShown`; `relationship-names.ts`. *rdf-renderer.test, rdf-label-editing.test, view-canvas.test, canvas-toolbar.test, workbench.spec*
- **Folders by kind; filing made easier** (Req 10.10, 10.13–10.15; key decision 14): the folders were one tree beside *Not in a folder*, every kind mixed in it, and moving a concept meant finding its folder in an unsorted list of them all. Now Views, Elements and Relationships are always the groups, and each holds its own folders, as the converters write them: its folders first, then what none of them holds, by type; *Not in a folder* is gone. A top folder named *Elements*, *Relationships* or *Views* is that group; any other is under the groups of what it holds, at any depth, and an empty one under its parent's, or under Elements — no tool's folder names are known, so an Archi model's layer folders fall under Elements because they hold elements. *New folder…* moved from the model's menu to a group's (and is still in a folder): la-gram puts it in the group's folder, made with it the first time (*Elements* at the top of the model, as the converters write one), so an empty folder keeps its group. To file: *Move to folder…* offers the group's folders only, each with its path ("in Business ▸ Actors"), filtered by every word typed in the name or the path, the five last moved into first under *Recent*, the current one picked; dragging rows in the tree onto a folder of their group files them, onto the group takes them out, the folder under the pointer marked and a folded one unfolding after a moment; several at once — Ctrl/Cmd-click and Shift-click in the tree, or a selection on the canvas, whose right-click menu on one of them is then *Move N elements to folder…* — from the menu or by one drop, one undoable step. `folderLayout`, `groupFolder`, `combine` (`folders.ts`); `explorer-move`, the selection and the drag (`model-explorer.ts`); the canvas's `canMoveToFolder` and `move-to-folder`; `Dialogs.choose`'s filter by words. *model-explorer.test, converter-models.test, workbench.test, dialogs.test*
- **Folders made in la-gram** (Req 10.13–10.15; key decision 13): folders could be shown but not made — not even in a new model. The tree's right-click menu now has *New folder…* on the model, and on a folder of the model *New folder…* (inside it), *Rename…*, *Move to folder…* and *Delete folder (keeps its contents)*; once the model has folders, a view, an element or a relationship has *Move to folder…*. Moving picks from the model's folders, each with the folders it is in, or *No folder* (*At the top* for a folder); it takes the concept out of every folder it was in, a converter's list entry included, and keeps a folder out of itself. Deleting moves what the folder held to the folder around it, or to the top and into no folder. Each is one step on the open view's undo stack, revealed in the tree — which switches to the folders for a new one — and saved with the model: `arch:Folder`, `schema:name`@en, `dcterms:isPartOf`, as the converters write it, the membership from the member's end only. `model-manager/folders.ts` (`newFolder`, `renameFolder`, `moveToFolder`, `deleteFolder`, each a `FolderChange`), the actions in `model-explorer.ts` and `mount-ui.ts`. Two fixes on the way: the tree left out *any* single top folder holding only folders as a converter's folder for the model — a user's *Business* holding *Actors* would have vanished — and now does so only for one named as the model is (`modelFolderOf`); and `Dialogs.choose` puts a filter over a list of more than ten, as the folders of a model from Archi can number thousands. *folders.test, model-explorer.test, workbench.test, dialogs.test*
- **The model tree in the model's own folders** (Req 10.10–10.12; key decision 13): a model from the converters with a folder structure — an Archi model's folders, brought over as `arch:Folder`s, each holding its concepts by `dcterms:isPartOf` and by `schema:itemListElement` — opened with its folders ignored: the tree grouped everything by type. The tree now shows the folders, nested, each folded, holding its subfolders then its concepts by name, with how many concepts are under it; what no folder holds is under *Not in a folder*, by type; derived relationships last. The converters' one folder for the model itself, around Elements, Relationships and Views, is left out. A **Folders | Types** switch in the tree's header picks the grouping, remembered per browser; on a model without folders *Folders* is greyed out ("This model has no folders") — at first the switch appeared only with folders, and a model without any gave no hint it existed. Filtering searches inside folded folders, and revealing a concept unfolds the folders around it. `readFolders` and the folders in `ModelContentsIndex` (`model-queries.ts`), read again only after a change that touches a folder; `buildModelTree`'s `grouping` (`model-explorer.ts`). Checked end to end with a public Archi model (ArchiSurance_Practice): exported with `--xmlexchange.exportFolders`, converted, it opens in 62 folders; exported without it, in none. **An Archi model exported without that option has no folders**: Archi writes the folders (`<organizations>`) into an Exchange file only with `--xmlexchange.exportFolders` (Archi 5.7; off by default), so there is nothing for the converter to bring over — a CI export that should keep them needs the option. *model-explorer.test, converter-models.test, model-contents-index.test*
- **The palette lists relationships first, and folds them** (Req 2.22): the relationship types sat at the bottom of the palette, under every element group — fifteen for ArchiMate 4.0 below its 42 element types. They now come first, under the search box and "Group by", in a section that folds by its header as a group does, its count beside it; a search opens it. *palette-panel.test*
- **Relationships in a view with an ArchiMate 4.0 viewpoint** (Req 2.8): the palette showed none. The 4.0 viewpoints name their element types with `arch:includesConcept` and no relationship type — a relationship the metamodel permits between those elements is in the viewpoint — while la-gram took relationship types only from the older `arch:permitsRelationship`, and filtered by the empty list. A viewpoint naming element types and no relationship type now keeps every relationship type (connect still offers only what a pair permits); a relationship class named with `arch:includesConcept` counts as a relationship type, not an element type; a viewpoint naming nothing still offers nothing. *viewpoint-manager.test, palette-panel.test*
- **A relationship ending on a relationship, in the view** (Req 4.16; core-vis 0.6 in linked-archi-meta): the core lets a relationship's source or target be a relationship, and la-gram drew one, but core-vis gave `arch-vis:source` / `arch-vis:target` the range `arch-vis:Node` (Node, Link and Point disjoint), so its link could not be stored and the line was gone when the view was reopened. core-vis 0.6 widens the range to `arch-vis:DiagElement`, core-vis-shapes 0.2.0 accepts a Node or a Link (`sh:or`), and la-gram's assets carry both. The view store ends such a link on the other relationship's link, lists links after those they end on, draws relationships in passes (copying a view, drawing what placed elements have, a diagram from results) and removes a link with the link it ends on; deleting a relationship from the model deletes those ending on it. The canvas draws a stored route ending on a line, and placing an element draws the relationships ending on those it brings in. The exchange import draws a connection ending on a connection, which it dropped — as does the ArchiMate converter, which wrote such an end as a node that did not exist. *view-manager.test, view-canvas.test, archimate-importer.test; ArchiMateConnectionOnConnectionTest in the converters*
- **Routes kept, ends docked** (Req 4.6, 4.10, 4.16): three ways a relationship came off its elements. (1) Moving, resizing or reattaching an element dropped the route's bends: `CroppingLayouter` extended diagram-js's `BaseLayouter`, which returns two points, while diagram-js's move, resize and reconnect handlers expect the route kept. It now keeps the bends and moves only the ends; a bend an element is resized over goes. (2) An end could be left off its element: diagram-js hit-tests a shape on its bounding box plus a 15 px stroke, so a reattach dropped beside an element, or in a diamond's empty corner, gave cropping a reference outside the outline, which cropping kept as the end — the docking service now moves such a reference just inside first. And a reattach let go on empty canvas attached the end to the diagram's root, hanging where it was dropped while the model kept it on its element: the reconnect rule answered `undefined` for an untyped end, which diagram-js reads as allowed, and now refuses it. (3) A relationship ending on another was left where the other used to be, and cropped against a default box at the diagram's origin, a connection having no bounds: its end now goes on the nearest point of the line, and `AttachedConnectionBehavior` keeps it at the same place along the line whenever the line is re-routed. *connection-docking.test*

- **ArchiMate 3.2's questions** (la-queries spec, phase 8): its question set is bundled (`questions`, `archimate3`) and loaded through its manifest, so a 3.2 model — as the converters and the Exchange import write — is offered 19 ArchiMate questions beside the core's, and 14 model checks. Both ArchiMate sets now count a model's specialisations, and the language's subtypes, where the type asked about does. `bench-model.mjs --language 3.2` generates the benchmark model in 3.2. *questions.test, questions-bench.test, bundled-assets.test, workbench.test*
- **Model questions in the workbench** (la-queries spec, phase 4; Req 6.11, 11.9, 16.4): only the questions of the open model's languages are offered — those of the metamodels it declares, every loaded one's when it declares none (ArchiMate 4.0's answered nothing on an ArchiMate 3.2 model). A Questions menu beside *Run* in the SPARQL tab — by stage, fitting the open view first, a concern filter, what is bound by name, a question that needs a selection disabled saying what to select; picking one runs its bound query, headed by what a row means and what it does not prove. "Ask about this element…" in an element's right-click menu opens it on the questions taking the element. *Model checks* in the Validation tab ask the finding questions on request and list their rows as findings beside the SHACL results — scope, badge and markers alike — saying how many ran, which stopped at their limit, which could not run, and when the model has changed since. A new view from a question's result is named after it and follows its viewpoint. `runModelChecks`, `whatToSelect`, `viewpointOfAnswer`; `createViewWith` takes a viewpoint. *questions.test, sparql-editor.test, validation-panel.test, workbench.test, workbench.spec*
- **Model questions loaded** (la-queries spec, phase 3): the core question set is bundled and loaded with the core files (`coreQuestions`); a metamodel's set through its manifest's `arch:hasQuestionSet` (`questions`, bundled for ArchiMate 4.0, fetched for others). `model-manager/questions.ts` lists the questions (`arch:ModelQuestion`), offers those whose ontologies are loaded — fitting the open view first — says which required parameters are unbound, and builds the runnable query (prefixes, `VALUES` pre-binding, limit). Assets synced from meta (core ontology and shapes, the ArchiMate 4.0 manifest). *questions.test (36 questions on meta's example model: findings, near misses, the same answers with inferable types added; loaded at startup), questions-bench.test (350 000 triples, every question within its limit), bundled-assets.test*
- **The Graph tab draws converted models by their types** (Req 17.4): a converted model types each concept `a arch:Element, arch:ModelConcept` (relationships `arch:QualifiedRelationship, arch:ModelConcept`) beside its language's type; the tab drew each by its first type, so nodes lost their glyphs and colours and lines read "Model Concept". It now takes the most specific type, as the tree does (`mostSpecificType`, else `notCoreType`). *relationship-graph.test*
- **Which type a palette entry is** (Req 2.21, 3.10): the About box under the tree gives the type's prefixed name (`am4:Serving`), the whole IRI on a click with Copy; the palette entry under the pointer is shown there after a pause (not while sweeping across), what was there coming back after. Entries' tooltips give the prefixed IRI; a name loaded languages share carries its prefix (`am4`, `am`, `basic`); the search matches prefixed names (`basic:`). *palette-panel.test, type-guide-panel.test, workbench.test*
- **Relationship icons** (Req 2.20): ArchiMate's relationship types had no icon — in the palette, the append and nest menus — because neither ArchiMate 4.0 nor 3.2 publishes one (only line styles and end decorations); loading another language changed nothing (Basic's three have theirs). A type without one is now shown with one drawn from its notation: its line, colour and ends, as on the canvas (`relationshipIconDataUri`, `withRelationshipIcons`). The change-type and connect-two menus show relationship icons too. With ArchiMate 3.2 loaded, its relationships showed broken images: its ontology links each class to an image under `meta.linked.archi/archimate/v3/img/` that was never published (404). An icon that does not load is now replaced by the drawn one, and the menus take the palette's icon before the class's. *notation-shapes.test, rdf-replace-menu.test, mount-ui.test, workbench.spec*
- **Nothing selected: the view** (Req 11.4): with nothing selected on the canvas — a click on the empty canvas, a selection cleared, the selected concept deleted, another view or model opened — the Properties tab shows the open view, as a click on it in the tree does, rather than "No element selected"; the tree marks it without unfolding to it, and a palette pick keeps the type guide. A click on the empty canvas with nothing selected there (what was shown picked in the tree) changes no diagram-js selection, so the canvas says so itself (`element.click` on the root). The right-click menu now closes when an entry runs: diagram-js closed it only when the model or the zoom changed, so *Select all*, *Properties*, *Show in model tree*, *Copy IRI* left it open over the canvas. *workbench.test, rdf-element-retype.test, workbench.spec*
- **Findings set apart** (Req 6.5): each finding of the Validation tab is a row of its own — a bar in its severity's colour, a line under it, highlighted under the pointer, reached by Tab and shown by Enter; its concept named as the model tree names it ("Clerk", "Portal → Clerk", *Unnamed* for an element without a name) with its type beside it, its property as the Properties tab names it ("Property: Name"), and its message reflowed. A shape written inline (a blank node, handed on as its id) is not shown. Folding a severity now hides its findings — it only turned the arrow. `ModelContentsIndex.concept`, `fieldName` exported. *validation-panel.test, model-contents-index.test*
- **Validation scoped to the open view** (Req 6.10): the Validation tab offers *View* (the default) and *Model*, remembered. *View* lists the findings on the open view, the concepts it presents and its diagram — "✓ View conforms" when there are none — with how many more the model has, as a link to *Model*; with no view open, the model. The tab's badge counts the scope shown; the canvas still marks every violation drawn. Opening another model now empties the tab — "Validating…" — until its findings come: it showed the last model's meanwhile, seconds on a large model, as though they were the new one's. *mount-ui.test* `viewMembers` in `model-manager/rdf-scope.ts` (with `viewSubjects`, now shared with the RDF panel's view scope). *validation-panel.test, rdf-scope.test, workbench.test*
- **Settings in tabs** (Req 19.5): a tab per part down the side — Metamodels, Git storage, Modules — one at a time, Apply and Cancel for all; a part's problem opens its tab, marked; *Choose which to show…* opens the Metamodels tab. A group's switches in two columns, with *All* and *None*. The form dialog gains `tabs`, `openSection` and problems that name a field or section (`FormProblem`). *dialogs.test, workbench.spec*
- **Which metamodels the menu offers** (Req 19.5): *File › Settings…* gains la-gram's own section, Metamodels — a switch per catalogue entry, grouped as the menu groups them — and the Metamodels menu offers only those left on (a loaded one is listed anyway), ending with *Choose which to show…* (how many are hidden), which opens Settings at that section. Kept as the entries hidden, so new catalogue entries are offered. Forms gain a `group` field (a heading within a section). *workbench.test, git-module.test, workbench.spec*
- **Relationships folded in the Properties tab** (Req 11.4): a concept's relationships' direct statements (a relationship type's `arch:unqualifiedForm`, e.g. "Serves: Clerk") are folded under "Relationships" with their count — opened on a click, remembered — so its own properties stand out; the tab counts those. The way in to a relationship is now left out by what it links (a relationship whose `arch:source` the concept is) as well as by name: a model converted with other names for it (`am:qualifiedAggregates`) showed every one — 32 of an element's 35 rows. *property-panel.test*
- **Back and forward between views** (Req 11.11): ← and → in the toolbar, and Alt+← / Alt+→, go back and forth along the views opened — from the toolbar, the tree, *Appears in views*, a revealed concept — each restored as it was left (zoom, scroll, selection). `ui/view-history.ts`; `DiagramCanvas.viewport`, `restoreViewport`, `selectedIris`, `selectIris`. *view-history.test, workbench.test, workbench.spec*
- **The RDF panel's selection is the whole selection** (Req 5.7): with several elements selected on the canvas, the selection scope showed only the first — the canvas reported them all, the host passed one on. It now shows every selected concept and its drawing in the open view ("3 selected"), and highlights each one's statements in any scope; the other panels still follow the first. *rdf-panel.test, rdf-scope.test, workbench.test*
- **The RDF panel maximizes** (Req 11.6): ⤢ in its header lays it over the whole workspace, as the bottom panel's does — Esc, ⤡ or hiding it restores it; one panel is maximized at a time. `AppShell.setRdfMaximized`, `rdf-maximize-toggle`, `rdf-panel-changed`. *app-shell.test, rdf-panel.test, workbench.spec*
- **The RDF panel by scope** (Req 5.7): what it shows is chosen — the open **view** (the default), the **selection**, or the whole **model** — and remembered. On a large model the whole model was tens of MB, past the highlighting limit, re-serialized on every change; a view or a concept is small on any model and always highlighted (431 000 triples: the whole model 33.8 MB, the largest view 0.35 MB, 0.72 MB with geometry, serialized in ~5 ms). A whole model too large to show gives its size, with Copy and Download, and is not serialized again on every change. `rdf-scope.ts` (`viewStatements`, `conceptStatements`), `SerializeOptions.quads`, `HIGHLIGHT_LIMIT`. *rdf-panel.test, rdf-scope.test, workbench.test, workbench.spec*
- **The right-click menu on relationships and the canvas** (Req 11.9): a right-click on a line opened nothing — over a line diagram-js draws its segment and bendpoint handles on top of it, belonging to no element, so the click reached the root; the handles' group names the line, and the menu opens for it. A relationship's menu gains Rename… (the tree's dialog), Show source and Show target. The empty canvas has the open view's menu — Rename view…, Set viewpoint…, Duplicate view, Select all, Zoom to fit, View properties, Show in model tree, Copy IRI, Delete view… — the model tree's actions for a view, and the canvas's. *workbench.test, workbench.spec*
- **IRIs in the "Change type…" menu** (Req 3.11): the right-click menu's element types show their IRIs on the second line where they share a name (ArchiMate 3's and 4's Business Actor), and every one with the header's "Show IRIs" — the property panel's switch, one setting (`show-iris.ts`); an IRI shown is searched too. The type in force is marked as in the relationship menu (bold, ✓). *rdf-element-retype.test*
- **The way in to a relationship** (DD-10): la-gram now writes the qualified predicate from a relationship's source to it — the type's own (`am4:qualifiedRealization`), which the metamodel declares with the class as its `rdfs:range`, else core's `arch:hasQualifiedRelationship` — on create, swaps it on retype, moves it on reconnect, removes it on delete (it was left pointing at nothing when a converted relationship was deleted), and gives it on load to a relationship without one. The Properties tab leaves it out, as it does `rdf:reifies`. The ArchiMate converter wrote the fallback for every relationship; it now writes the published one (fixed there). `qualifiedFormOf`, `isQualifiedPredicate`, `qualifiedPointerQuads` (`cascade.ts`); `ModelSession.ensureQualifiedPointers`. Meta now names every qualified predicate after its class, as PROV-O does — ArchiMate 3.2's and 4's alike (`qualifiedServing`, not `qualifiedServes`); the bundled ontologies are synced. *model-session.test, property-panel.test*
- **The property panel without IRIs** (Req 3.4): the information and Properties tabs name fields in words — Type, Model, Name, Definition, Other name for the ones every concept has; the rest by their shape's or vocabulary's name when it is more than the local name again, else the local name in words — show a link by the name of what it links to and the ID by the concept's short identifier; clicking a field's name or a link shows the IRIs behind the row, to select and copy. `sentenceCase` moves to `vocabulary.ts`. A value's language is named when it is not English ("German"). The type field and a link's value are picked by name in a search field (`named-picker.ts`, which the property picker now builds on): IRIs behind a remembered "Show IRIs" switch, shown anyway for entries that share a name (ArchiMate 3's and 4's Business Actor); a link's value is one of the model's concepts, or an address or text typed (`PropertyCatalog.takesLinks`, `ShaclPropertyShape.links`, `PropertyPanel.concepts`). *property-panel.test, named-picker.test, property-picker.test, property-catalog.test, workbench.test, workbench.spec*
- **Routes stored as bends** (`arch-vis:points`): a route's first and last points are drawn as its ends only when they lie on their shapes' outlines; otherwise they are bends and the line is docked to the shapes from them, and one point is one bend — what the ArchiMate converter writes (Archi's bend points) was drawn from bend to bend, detached from the boxes until one moved. core-vis now says so (`arch-vis:points`). Nesting from an ArchiMate exchange file comes with the converter, which wrote no `arch-vis:inNode` (fixed there). *connection-docking.test*
- **The first move, and opening, again** (Task 22, part 9): the first move on a large model froze the UI for 8.4 s — the context pad's relationship lookups each enumerated the named graphs by a SPARQL scan; now the store keeps the list (`ObservableRdfStore.namedGraphs`) and `graphScope` uses it, the relationship manager keeps what a task reads of the metamodels, and the relationship tables are read when idle after loading. `ViewManager.placedIn`; the canvas re-stacks only what changed; numbers rewritten in JavaScript as Oxigraph keeps them (`canonicalNumber`); the opening checks look up by index. The first move 8.4 s → 0.11 s; opening the 529 000-triple model 4.9 → 3.4 s. Opening a model over one open clears the old one from Oxigraph in one go (6.1 → 1.8 s at 347 000 triples); the benchmark measures it. *relationship-lookup-memo.test, rdf-store.test, view-manager.test, connection-docking.test, workbench.spec*
- **The model given to Oxigraph in the background** (Task 22, part 8): `ObservableRdfStore` gives a large model addition to the inner store in slices between frames, after checking its terms (`RdfStore.check`, `OxigraphRdfStore.check`); reads of every graph meanwhile combine the copy and the named graphs; `query`, `update`, `load` and `size` wait for it (`giveAll`, `behind`); `queryMetamodels`, which `graphScope` uses, does not. The palette reads the model through its copy (`modelGraph`, `namedGraphQuads`). Opening a 529 000-triple model 12.2 s → 4.9 s. *rdf-store.test, palette-snapshot.test*
- **The model tree updated by what changed** (Task 22, part 7): `ModelContentsIndex` (`model-queries.ts`) keeps the model's contents for the tree, the RDF panel and the Graph tab, reading again only the concepts a change touched (and relationships labelled with their ends' names); `readModelContents` and the index share how a concept is summarised. A rename on the 529 000-triple model no longer blocks the UI (was 260 ms). *model-contents-index.test*
- **Large diagrams** (Task 22, part 6): a view of 2 941 shapes opens in 0.56 s (was 4.2 s), one of 10 000 in 2.2 s (was 3.7 s); a model whose view is that large opens in 3.3 s (was 10.4 s); a rename in it blocks the UI 0–264 ms (was 305–563 ms). The canvas indexes its connections once a sync (`findConnection` looked through `otherwiseNamed` only), draws a view once a task (`showView`), docks straight links by computation (`FastCroppingConnectionDocking`, `straight-docking.ts`), keeps each shape's outline (`RdfRenderer.getShapePath`; `NotationStyleRegistry.version`), redraws a renamed shape alone; the view manager keeps each view's nodes and links until a write touches them (`ObservableRdfStore.onEveryWrite`); `describe` names a concept only when asked. *straight-docking.test, connection-docking.test, view-manager.test*
- **A benchmark** (Task 22, part 5): `npm run bench` opens models in the built web app in Chrome — generated ones of 10 000 to 500 000 triples, the same each time, with faults planted (`npm run bench:model` makes one to open by hand), or files named — and measures opening, the findings, the largest view, a rename and the heap; the numbers are in Task 22. `App.validationPending()`; `ValidationService.busy`. *bench-model.test, validation-engine.test*
- **The model graph in JavaScript** (Task 22, part 4): `ObservableRdfStore` keeps a copy of the default graph in an n3 store, in the form Oxigraph holds it, and answers reads of the model — and of everything, with Oxigraph's named graphs one by one (`RdfStore.namedGraphs`) — from it; Oxigraph keeps everything for SPARQL and the metamodels. `RdfStore.canonical` also lower-cases language tags, as Oxigraph does. The view manager reads views, nodes, links and routes from the default graph; `labelOf` and `hasLabel` look in the model first; `statementsOf`. The model tree reads the model once after the events of one task, in one pass for types, names and ends, and re-marks itself without reading for another view. The App no longer generates a palette on `metamodel-loaded` and drops it (the UI's is the one shown). Opening the 347 000-triple model 47 s → 11 s; a rename blocks the UI 0.13 s. *rdf-store.test, model-explorer.test, app.test, mount-ui.test*
- **Validation incremental** (Task 22, part 3b): after an edit, the worker validates again only the nodes whose findings it can change — the changed subjects and objects, and the nodes up to the shapes' reach before them (`rdf-engine/shape-reach.ts`) — and keeps the rest of the last findings; the whole model on loading, when the metamodels or the class hierarchy change, when the shapes reach without bound, and after 100 edits. `RdfShaclValidator.validateNodes` validates chosen focus nodes against the shapes that target them. The same findings as the whole model's, replayed over random edits; the findings follow a rename after 0.45 s and 1.8 s (34 000 and 347 000 triples; were 1.0 s and 8.6 s). *shape-reach.test, validation-engine.test*
- **Validation off the main thread** (Task 22, part 3a): validation runs in a Web Worker in the browser and the desktop app (inline in Node and the tests), on the engine's own copy of the model — given whole once, then the store's changes — in one store with the class hierarchy and the referenced outside types, read as it is by SHACL (`RdfShaclValidator.validateStore`) and the tables; a request made while one runs runs once more when it ends, only the last published. rdf-validate-shacl's per-run state is dropped after each run (250 MB on the 347 000-triple model). The store's change feed reports typed literals as Oxigraph holds them (`RdfStore.canonical`: `"010"^^xsd:int` is kept as `"10"^^xsd:integer`), which undo and collaboration read too. The Validation panel is no longer given a copy of every graph. In Chrome, the same findings: a rename blocks the UI 1 069 → 131 ms and 12.5 → 1.4 s on the 34 000- and 347 000-triple models, the findings 1.0 s and 8.6 s later. *validation-engine.test, rdf-store.test, electron.spec*
- **Large models: measured; a route fix; relationships checked against the tables** (Task 22, parts 1–2): measured in Chrome on three models (34 000, 65 000 and 347 000 triples) — the causes and numbers are in Task 22. A route whose `rdf:List` cells are blank nodes — as the converters write them — is now read (the view manager reads routes and link ends as terms; such a model stopped opening half-way in the browser). Validation no longer runs the relationship shapes generated from the matrix: the shapes the relationship tables cover are taken out by form, and relationships are checked by lookup in the tables, reported under the replaced shape's IRI and message — the same findings, validation 14.9 s → 1.25 s on the 34 000-triple model and 78 s → 14 s on the 347 000. `TablePermissions` gains `covers`, `mentions` and `readPermittedPermissions`. *view-manager.test, relationship-validity.test*
- **Checkpoints, not commits** (Req 9.10, 9.14, 18.12): the History tab's local snapshots are called *checkpoints* — *Save checkpoint* (its tooltip: kept on this machine, not a Git commit), *Restore this checkpoint*, "Checkpoint saved", the statuses — so that "commit" means a Git commit, which *Save to Git* makes. Only the words people see change: the stored snapshots, the code's names and the `la-gram-history` store are as they were, so checkpoints kept before are all there. Task 21 recorded: the bound file's Git history in the same tab. *workbench.test*
- **Settings** (Req 19.5–19.7, Req 18.15–18.16; Task 20 part 3): *File › Settings…* replaces *File › Modules…* — one form, a headed section per part, kept on this machine and applied at once (`src/settings.ts`, `MountedUi.addSettingsSection`). The Modules section switches modules; Git's sets the defaults of a new save — repository, branch, folder (`.` the top), the commit message template, the new-branch prefix — whether *Remember* starts ticked, and lists the tokens kept and the host kinds learned, to forget (*Forget a Git token…* leaves the File menu). The user's defaults win over the deployment's, never over its policies: its hosts list and `never` show as fixed fields, "Set by the deployment". A kind chosen for a self-hosted host is learned for that host. A link's own branch and file now win over the defaults a dialog filled in. The form gains section headings and fixed fields. *settings-section.test, settings.test, dialogs.test, git-save.test, git-module.test, workbench.spec*
- **The deployment's configuration** (Req 19, Req 18.13–18.14, 18.17; Task 20 part 2): an optional `la-gram.config.json` beside `index.html` — dropped in, or built in with `LA_GRAM_CONFIG=<file>` (web, desktop renderer, package) — read once at startup from the app's own origin. `modules.<id>`: `on`, `off` (until switched on) or `unavailable`. `git.hosts`: the only hosts allowed — an address on another is refused before any token is asked or request made, a listed host's kind and API address are the list's, a model bound to a host no longer listed is refused before its save asks anything. `git.rememberTokens: never`: tokens for the session only, on the web and the desktop. `git.defaults`: repository, branch, folder, message template (`{action}`, `{model}`, `{path}`, `{branch}`), new-branch prefix. A file that fails the check — not JSON, a wrong value, anything that looks like a token or a password — is reported, and Git storage stays off (fails closed); unknown keys are reported and ignored; no file, or a server's fallback page in its place, is no configuration. *config.test, modules.test, git-config.test, workbench.spec*
- **Open from Git** (Req 18, Task 19 part 3): *File › Open from Git…* — or `?git=<link>` at startup — opens a model from a GitHub or GitLab repository: a link to a model file opens it; a link to a repository, branch or folder lists its model files by folder, with *Another branch…*. The file is read at the branch's head commit, and only then is the user asked before the model is replaced; it opens as File › Open does and binds the model at the file's version and that commit, so Save to Git commits there. A public repository opens without a token; a refused read asks for one, naming read access. A save's conflict now offers *Open the newer version* too. `MountedUi` gains `confirmReplace` and `openModelText` (File › Open's opening, shared). *providers.test, git-open.test, git-module.test, workbench.spec*
- **Save to Git, and switchable modules** (Req 18, Task 19 part 2): *File › Save to Git…* commits the model as one file to a GitHub or GitLab repository through the host's REST API — github.com, gitlab.com, GitHub Enterprise, self-managed GitLab — given the repository's address and an access token; to a branch or a new one, at a path whose extension picks the format; the model is bound to the file (`localStorage`), so the next save asks only for the message and names the version it replaces — a moved-on file is refused, and the user chooses a new branch from where the model was, or to overwrite. Tokens per host, sent to it only, in the header: the desktop keeps them encrypted with the system keychain (`safeStorage` in the main process, through new bridge calls; `src/platform/secret-file.ts`), the browser for the session or, if asked, in `localStorage`. The module is la-gram's first switchable one (`src/modules.ts`): `LA_GRAM_GIT=off` leaves its chunk out of the build, `?git=off` and *File › Modules…* switch it off. `MountedUi` gains `dialogs`, `report`, `addFileMenu` and `setModuleSwitches`; the form dialog gains password and select fields, and a checkbox's long label wraps beside it. *link.test, providers.test, credentials.test, secret-file.test, git-save.test, git-module.test, modules.test, module-boundary.test, workbench.spec, electron.spec* (the bridge's calls)
- **ArchiMate 3.2 proposes as 4.0 does** (Req 4.2): the 3.2 relationship tables now give what 22 of the specification's metamodel figures draw (`amrt:draws…`, 1,652 relationships), and the 3.2 taxonomy the same order of proposal and exceptions as 4.0 (from a work package, to an implementation event) — read by the code that reads 4.0's, unchanged. New exceptions: triggering between events (4.0, whose single event type has no layers; 3.2 needs none — in a layer the figures draw triggering, across layers realization upwards), composition from a facility to a device (4.0; in 3.2 a device is a node, which the facility-to-node exception already covers) and from a device to system software (3.2; 4.0's tables do not permit it). In both versions an edge between abstract types draws only the pairs the tables permit directly, so 3.2's generic figures hold within a layer (a business process accessing a data object stays derived) and 4.0 no longer draws an event triggering an event (Table B.5 gives it only as derived) — the exception between events proposes it first. The first proposal changes for 325 of 3.2's 3,600 element pairs — a business process triggers another before it flows to it, a node is assigned to an artifact, an element realizes a requirement before it influences it; an application component still accesses a data object, as 3.2 modellers are used to — and for 2 of 4.0's (Node → Artifact; Facility → Device, now composition). Bundle refreshed (the 3.2 ontology, taxonomy and relationship tables; the 4.0 relationship tables). *relationship-ranking.test*
- **What is proposed first when two elements are connected** (Req 4.2): the ranking had five-way ties settled alphabetically — 719 of ArchiMate 4.0's 1,764 element pairs. Now candidates come in five groups (`RelationshipPreference`): a relationship a scoped proposal order names for the elements (`first`); what the specification's metamodel figures draw for the pair (`drawn`), in the language's general order of proposal; then direct, only by derivation, and the fallbacks as before, with a relationship whose hints describe the pair first within each. In linked-archi-meta: the 4.0 relationship tables give what 15 metamodel figures draw (`am4rt:draws…`, 757 relationships, each reifier citing its figures), core gains `arch:RelationshipProposalOrder`, and the 4.0 taxonomy gives the order — realization, serving, access, influence, triggering, flow, aggregation, composition, assignment, specialization, association — with six exceptions (aggregation from a grouping or a plateau; composition between capabilities and from a facility to a node; assignment from a node to an artifact, the artifact deployed on it — both derived, Access was proposed first; triggering from a work package to an event). `model-manager/proposal-order.ts` reads the orders; `direct-permissions.ts` reads `drawnBy` beside `permittedDirectlyBy` (`TablePermissions`). The change-type and "Connect these two…" menus say why in words instead of "rank 10". The first proposal changes for 409 pairs: an application component is assigned to a data object (system of record, 4.0's Application Structure metamodel), access second; processes trigger before they flow; a process realizes a service. Bundle refreshed (core, the 4.0 taxonomy and relationship tables). *relationship-ranking.test, direct-permissions.test, relationship-table.test, connect-integration.test, rdf-replace-menu.test, workbench.spec* (append: Serving, Flow, Triggering for an actor to a component)
- **Relationship categories are not a palette axis** (Req 2.5): the ArchiMate 4.0 taxonomy now classifies its relationship types by category, with the order of strength the derivation rules apply (linked-archi-meta: the categories under `:Relationship`, `:StructuralStrength`, `:DependencyStrength`; the 3.2 taxonomy, which had the categories, gains the order, and Association moves to the dependency relationships, as the specification has it). A third top concept became a third "Group by" axis that groups no element type. The palette offers only an axis under which some element type has a group. Bundle refreshed (`archimate4-tax.ttl`, `archimate3.2-tax.ttl`; `archimate4-onto.ttl`, which gains the abstract `StrategyBehaviorElement` over Capability, Value Stream and Course of Action; and `catalog.ttl`). *palette-generator.test, taxonomy.test*
- **Models from the Linked.Archi converters open as models** (checked 2026-10-18 against all six converters' test inputs — ArchiMate, BPMN, PlantUML/UML, Structurizr/C4, LeanIX, Backstage — 24 outputs): every one opens, its declared metamodels load, its views come through. One fix: the conversion's provenance (PROV-O and schema.org: the run, agent, source file and named graphs) became model members on adoption and filled the tree's "Unclassified"; those vocabularies are now non-model, like geometry. What still shows as unclassified is what meta declares but does not make a model concept: BPMN's `Definitions` and extension elements, LeanIX lifecycle phases. *converter-models.test* (the ArchiMate converter's payment-platform output as fixture)
- **Basic replaces la-gram's own core metamodel** (Req 1.12): la-gram offers only meta.linked.archi's metamodels. Its own core manifest and taxonomy (`core-metamodel.ttl`, `core-tax.ttl`), which offered `arch:Element` and `arch:QualifiedRelationship` as "Element" and "Relationship", are gone; Basic, meta's generic language, is bundled in their place (six documents and its two notations' icons). meta gave Basic a **Connection**, whose domain and range are `arch:Element`, so it relates any two elements across languages — Association and Aggregation keep Basic's restrictions. A relationship is generic (`RelationshipTypeInfo.generic`) when its domain and range name only core classes and no relationship table governs it — ArchiMate names `arch:Element` on Specialization and Composition but restricts them in its tables — rather than by being `arch:QualifiedRelationship`; it ranks with the fallbacks and never makes an append ask. The palette's axes now follow the loaded metamodels' order (`PaletteOptions.metamodelIris`), so the first language's grouping stays the default when another is added; the special cases that kept the core's "Generic" group are gone, and another language's types are in "Other" under the first's axis. A core class is never a palette type. The Metamodels menu hides a section with nothing to offer (Core, now). *basic-metamodel.test, bundled-assets.test, catalogue.test, mount-ui.test, workbench.spec*
- **The Metamodels menu reads meta.linked.archi's catalogue** (Req 1.2): the built-in list kept by hand is gone. meta.linked.archi publishes a DCAT catalogue (`https://meta.linked.archi/catalog`) in which a metamodel manifest's dataset names its `arch:Metamodel` with its label (`foaf:primaryTopic`) and its section of the site's index (`dcat:theme`); the menu lists the `languages`, `frameworks`, `extensions` and `core` sections, by label ("ArchiMate 4.0 Metamodel" → "ArchiMate 4.0"), with la-gram's own core metamodel first. A copy ships in `assets/catalog.ttl` (`npm run sync-assets` takes it from the meta checkout's last generated site), read through the bundled source by the catalogue IRI, so the list is complete offline; unless offline, `App.loadCatalogue` then reads the published one — whatever the asset mode, since `bundled-first` would always answer from the bundle — and it replaces the bundled list, so a newly published metamodel is offered without a new la-gram. A published catalogue that is missing (until meta's nginx negotiates `/catalog`) or unreadable leaves the bundled list. The menu offers what the built-in list did, from the catalogue; four extensions and the 4+1 framework, which meta had not registered in its index, were registered so the catalogue gives their sections. *catalogue.test, core-metamodel.test, workbench.spec*
- **Catalog and matrix views show their members** (Req 12.4–12.5): a catalog lists, and a matrix indexes, the elements the view presents — its `arch:inView` members, as the core defines them. Before, neither view was given anything to show (the catalog's type filter and the matrix's row and column types were never set), so both opened empty. Now: an "Add" picker adds the model's elements of a type (`ViewManager.addMember`, `arch:inView` alone — no geometry); the catalog groups its members by type, one table each, columns from their properties with the structural links left out, and a row's ✕ removes the membership (not the element); its inline edit writes a language-tagged name or definition — it wrote a literal with no datatype, which the store could not convert. The matrix's rows and columns are its members of a chosen row and column type (default the two most common; "All elements"), each cell the relationship between them; the choice is kept per view in the browser. Keeping it in the model would need vocabulary the core does not have (a view's settings): a possible improvement, see the queue. *view-membership.test, workbench.spec*
- **Two selected elements: "Connect these two…"** (Req 4.15): a selection of exactly two elements gets one pad entry, opening a menu of the relationships they may have in both directions — a group per direction, each ranked as connect ranks a pair (direct, then derived-only, marked, then the fallbacks); the pick creates the relationship through the same `modeling.connect` a connect drag ends in, one undo step. Offered on the pad rather than popped up on every two-element selection. *connect-integration.test, workbench.spec*
- **The palette says when it is grouped by guess** (Req 2.5): with no classification loaded (`arch:conceptClassification`), the palette lists every element class of the ontology grouped by a heuristic on its name; it now says so — "No classification loaded — types grouped by name" — and the palette definition carries `grouping: 'taxonomy' | 'owl'`. *palette-generator.test, palette-panel.test*
- **RDF 1.2: relationships reify their triple** (Req 4.7, 5.5): n3 1.26 → 2.13 and Oxigraph 0.4 → 0.5, both RDF 1.2. A qualified relationship now `rdf:reifies` its unqualified triple (`<<( s p o )>>`, the core's pattern): written on create, moved by retype and reconnect, removed with the relationship, and added on load to a relationship that has none (an older model, another tool's). The store converts triple terms both ways; the collaboration keys write them as N-Triples 1.2 (`<<( … )>>`, nested too) and the server reads them; Turtle, TriG, N-Triples, N-Quads and RDF/XML carry them, JSON-LD (which has no triple terms) leaves `rdf:reifies` out and loading puts it back; SPARQL matches them; validation runs over them; the properties panel does not offer `rdf:reifies` for editing (it would have shown an empty, editable field), the history panel and the SPARQL results write a triple term as `<<( s p o )>>`. RDF 1.2 Turtle now imports: meta's 4.0 derivation example with its derivations (`rdf:reifies` on each, certainty, provenance) loads and draws — 86 elements, 97 relationships, 37 of them derived. *model-session.test, connect-integration.test, model-io.test, rdf-yjs-binding.test, property-panel.test, sparql-editor.test*
- **Desktop: Electron 44, the renderer without Node** (Req 15.2–15.3): Electron 28 (past end of life) → 44. The window is sandboxed, with context isolation and without Node integration; the renderer is the web build (webpack target `web`), served from `app://la-gram/` — a standard, secure scheme the main process answers from the build's `renderer/` directory, the bundled assets included (also from inside the packaged app's asar) — with a Content-Security-Policy on every response: script only from the app and WebAssembly, styles inline too, data from `https:`, `ws:`/`wss:` and localhost. Files go through a preload bridge, `window.laGramDesktop` (`electron-preload.ts`, `platform/desktop-bridge.ts`): the native open and save dialogs, and reading or writing a file — only one chosen in a dialog this session. This also fixes Open and Save on the desktop: the renderer asked Electron for `dialog`, which only the main process has, and got `undefined`. The desktop is recognised by its bridge (the renderer has no `process` to look at). `tsconfig` `lib` is ES2022, which the code already needed (`Array.prototype.at`; Electron 28's Node typings had declared it). A second desktop test: no `require` or `process` in the renderer, the policy on the page and no violation of it, a save and an open through the bridge round-trip a file, and a file not chosen in a dialog is refused; the packaged app starts and loads ArchiMate 4.0 from `app://`. *electron.spec (2), electron-platform-service.test, platform-factory.test*
- **Relationships a modeller may draw, first** (Req 4.2): connect, append and "change type" list the relationships the language's relationship tables print as direct before those permitted only as the conclusion of a derivation (the tables' lower case: in ArchiMate 4.0 an artifact may realize a business object, a node serve a process, only by derivation), and both before the fallbacks — Association and the core's generic relationship. Three tiers, by score within each; Specialization is nudged down as Composition and Aggregation are. So a derived-only relationship is offered but is the default only where nothing except a fallback is direct: between two business actors (4.0) the default is Aggregation, not Flow; between a node and a process it is Assignment (derived), not Association. A derived-only candidate says "only by derivation" in the change-type menu and in its reason. `model-manager/direct-permissions.ts` reads the tables (`… permittedDirectlyBy …`, found by its declaration and name, in any namespace); the candidate type gains `direct?: boolean` — unset where the tables do not say, e.g. a junction. The relationship tables are bundled for both ArchiMate versions with a role of their own, `relationshipTables`, kept out of the shapes graph; they were "unavailable" on every load before. A bundled ontology is also found by its `owl:versionIRI` — the tables import `…/archimate4/onto/4.0#` — which had shown as unavailable too. *direct-permissions.test, bundled-assets.test, connect-integration.test*
- **Nesting** (Req 3.12, 13.4): an element dropped or moved onto another is drawn inside it — stored as `arch-vis:inNode`, new in core-vis 0.5 — moves with it, and makes it grow to fit (diagram-js `AutoResize`, in the same undo step); the container's name moves to its top. The drop then asks which relationship the nesting stands for, from what the notation says nesting may draw (`arch-vis:nestedEnd`, also new: on ArchiMate's composition, aggregation, assignment, access, realization and specialization notations, and C4's containment and deployment) and the metamodel permits between the two, or None; the one picked is created, not drawn. Junctions hold nothing; a container removed from the view leaves what it held drawn; duplicated views keep their nesting; nested Exchange nodes import nested. In linked-archi-meta: core-vis 0.5 (`inNode`, `nestedEnd`, `RelationshipEnd`), a shape for nesting (one container, on the same view, no cycles), the diagram example nested, and the notations marked.
- **Desktop app** (Phase 5): `npm run package` builds it (`@electron/packager`; only `dist/electron` and `package.json`, in an asar — 8 MB besides the Electron runtime), and `tests/browser/electron.spec.ts` starts the desktop build and checks it loads ArchiMate 4.0 offline. The desktop build had never started: the main bundle is CommonJS but was written as `main.js` in a `"type": "module"` package (now `main.cjs`, the package's `main`); the main build's clean could empty the renderer it shares a directory with; the Electron binary had not been downloaded; and once it ran, the window would not close with unsaved changes — Electron cancels a close the renderer's `beforeunload` objects to without asking, so the main process now asks (Close without saving / Cancel). A new model also counted as unsaved from the start: clearing the canvas's undo history when a view opens was reported as a model change. `electron` moved to the dev dependencies.
- **Version history** (Req 9.10, 9.14; Task 15): a **History** tab under the canvas commits the model with a message — and its author, the collaboration name in a room — and lists the commits, newest first, each with the triples it added and removed; a commit shows those triples with prefixed names, or how the model differs from it now, and **Restore this version** makes it the model as one undoable step (the canvas follows). A commit is a canonical N-Triples snapshot of the default graph (model and geometry), kept per model in IndexedDB — browser and Electron alike — and in memory where there is none. Commits stay on the machine that made them.
- **Property edits undoable** (Req 3.6): an edit, addition or removal in the property panel — and a rename from the model tree — is one step on the open view's undo stack (`DiagramCanvas.recordChange`, a recorded `rdf.store.edit` command); undo and redo redraw the canvas from the store, so a name edited in the panel comes back on the shape. Two faults fixed on the way: in the app the edit went through the App's `property-edited` handler, which wrote every value as plain text — a value chosen from an `sh:in` list (an IRI) or a ticked boolean became a string — and removed every value of the property, so editing the English name dropped the German one. The edit now replaces only the value edited, as the term it is.
- **Choices labelled from reference data** (Req 1.19, 3.6): a metamodel's reference data (`arch:referenceData`) is loaded rather than skipped — bundled for both ArchiMate versions, fetched for the others — and an `sh:in` choice in the property panel shows its name there (`skos:prefLabel`: "Serverless Function"), else its local name in words as before ("Serverless Func"). The palette is unaffected: classification axes come only from the schemes the manifest names for classification.
- **Junctions** (Req 2.18): a shape too small to hold one line of its label — a junction — draws no badge and puts its name under it, as wide as an element; an unnamed one draws none, rather than its type or its IRI in words under every dot (the canvas now knows whether a label is the element's own name: `hasLabel`, `ConceptDescription.named`). Renaming one types under it. In linked-archi-meta, the ArchiMate 4.0 notation had no descriptor for `am4:AndJunction` and `am4:OrJunction` (drawn as plain boxes) and now has both — a filled and a hollow 15 px circle, with pictures — and the 3.2 junctions are 15 px too (were 120 × 55), without a badge.
- **Viewpoints include subclasses** (Req 2.8): a viewpoint naming a class offers its subclasses in the palette and keeps them un-greyed on the canvas (`ViewpointManager.getPermittedTypes`, and `filterByViewpoint` alike), as the published viewpoint conformance shapes already read it (`rdf:type/rdfs:subClassOf*`). The ArchiMate 4.0, C4 and EDGY catalogues gain nothing — 4.0 has no subclasses under the classes its viewpoints name, and the C4 viewpoints list each subclass; in ArchiMate 3.2, 12 viewpoints do (a viewpoint naming Node offers Device, System Software, Equipment and Facility, which the 3.2 ontology makes its subclasses; Business Object brings Contract, Requirement brings Constraint). A class an extension adds under an element appears wherever that element does.
- **ArchiMate 4.0 principles in CI** (linked-archi-meta): a new `archimate4-principles` preset runs the 22 principle shapes over `examples/archimate4-principles-example.ttl`, a model that breaks each principle once, with near misses that must not be reported. The principles only warn or inform, and RDF4J fails on any result, so `ShaclValidator` takes `--expect=<file>` and passes when the results are exactly those listed (`archimate4-principles-example.expected.tsv`); a principle that stops firing, or fires on something new, turns CI red. pyshacl agrees with RDF4J on the example. Two principles fixed along the way: *Application Component Ownership* looked for a role assigned to the component, which the 4.0 tables do not permit, and now reads an association between a business actor or role and the component as ownership; *Single Authoritative Data Writer* counted readers, and now leaves out access stated to be a read. The `archimate4` preset also validates the new example, and both 4.0 presets load `core-shapes.ttl`. The validation guide lists the 4.0 presets.
- **ArchiMate 3.2 derivation rules, generated** (linked-archi-meta): the 3.2 rules were in the old style — DR2 split by result, the strength table in the rules file where no rule could see it (so as published they derived nothing), no B.4, potential relationships as premises, RDF-star annotations, and CI never ran them (`archimate-derived` handed the file to `ShaclValidator`, which validates only). Now they come from the same generator as 4.0's — renamed `generate-archimate-derivation-rules.py`, `--spec 4.0|3.2`: the rules are written once, in 4.0's vocabulary, and 3.2's are the same rules in its names (`am:`, `StrategyLayerElement`, `ImplementationAndMigrationLayerElement`, `Junction_And`/`Junction_Or`, its namespaces and files), with the two places 3.2's Appendix B differs: PDR12 also takes a grouping's composition, and a grouping, location or plateau may have a derived composition to a relationship. Everything 4.0's have: qualified derivations with certainty and provenance, premises as resources, the qualification step, the table check (a new `archimate3.2-relationship-tables.ttl`, `amrt:`, from the 3.2 shapes generator — `permits…` only, as Archi's matrix keeps no case — registered and in the 3.2 manifest's formal rules), B.4 with the two readings, and the validation shape. The 4.0 output is unchanged but for the generator's name in its header comment. New `archimate3.2-derivation-example.ttl`: the 4.0 example's cases in 3.2's types (valid against the 3.2 relationship shapes), plus a grouping composed of a component (3.2's PDR12); the 4.0 PDR1 case is not there — in 3.2 no specialization leads PDR1 outside the tables. It derives the 4.0 example's 37 and that one; preset `archimate-derivation` (replacing `archimate-derived`) checks them and validates what they derive with the shape and the relationship shapes. The 3.2 relationship shapes for direct triples refused a junction target too (as 4.0's did); fixed. Docs: the 3.2 guide's Part 4 quoted a rule that does not exist (`am:DR-AssignRealize`, with `am:derivationCertainty`); it now quotes the published DR2 and its output; the ontology reference, the ArchiMate README, the validation guide, the steering file and two agent skills follow.
- **The derivation rules against the specification's tables** (linked-archi-meta): with the tables' case known, the rules are run over a model of one element of each type with every relationship the tables print as direct (all but Grouping and Location: run with them too, the comparison lists 330 more differences, nearly all to or from a grouping — relationships Appendix B.6 allows by definition, "a grouping element may be the source of any relationship" / "the target of any relationship", added to the tables in lower case — not derivations; and that run takes over an hour; the derivation example covers them), and what they derive compared with what the tables print as derived, between different types. Nothing derived is outside the tables; of the 1,888 relationships the tables print as derived, the rules derive 1,850 — 1,457 as valid, 393 as potential (so the tables count potential derivations as derived). The other 38: 37 the tables reach only through a potential relationship (PDR11 proposes a process may trigger an application interface; DR7 with the interface's realization of a path gives the process triggering the path) — the tables chain over potential relationships, the rules do not take one as a premise (option (a), kept: a potential relationship is for the modeller to confirm) — and one needs two nodes, which the model cannot have. Documented in the 4.0 guide (*Valid and Potential*), the generator, `:Potential`'s scope note and the validation guide; `.scripts/check-archimate4-derivation-tables.sh` runs the comparison on demand, against `examples/archimate4-derivation-tables.differences.tsv`.
- **ArchiMate 3.2 viewpoints as Appendix C defines them** (linked-archi-meta): as 4.0's were — all 25 example viewpoints (were 23: Application Structure and Value Stream were missing), each with the elements, stakeholders, concerns and purposes of its table, read from the text of the 3.2 PDF and verified against it (most element lists differed: Layered had nine elements, not every core element; Strategy had Goal, Principle and Requirement; Migration work packages, not plateaus and gaps …). Grouped as the specification groups them, and by the scope its tables state (layers, as 3.2 says); Grouping and the two junctions in every viewpoint (C.1: "the grouping element, junction, and or junction can be used in every viewpoint"); "core element" expanded to the elements of the Business, Application, Technology and Physical layers; `skos:notation` gives the section (C.1.1 …). IRIs follow 4.0's convention, `amvp:<Name>Viewpoint` (were `:Organization`, `:TechnologyVP`, …), and the references in the 3.2 deliverable templates, the core ontology's example and the guides follow; two guide examples cited concerns that never existed. Stakeholders and concerns are the 4.0 catalogue's words for the same table entries (the old ones were not the specification's); aspects and perspectives, which Appendix C does not give, are gone; the 3.2 manifest lists the new stakeholders and concerns. La-gram bundles the 3.2 viewpoints and metamodel (`assets/archimate3/`): refresh the bundle.
- **ArchiMate 3.2 principles, tested** (linked-archi-meta): the `archimate-principles` preset validated the 3.2 ontology, a vocabulary, so no principle ever fired. Now, as `archimate4-principles`, it runs over `examples/archimate3.2-principles-example.ttl` — the 4.0 example's cases in 3.2's types, breaking each principle once, with near misses — and passes on exactly `archimate3.2-principles-example.expected.tsv` (24 results); the relationship shapes are loaded too, so a relationship the 3.2 tables forbid in the example is an unexpected result. Four 3.2 principles fixed: *Application Component Ownership* looked for an assignment the tables do not permit (now an association with a business actor or role, as 4.0); *Excessive Technology Diversity* and *Single Deployment Node* looked for a node assigned to a component, which the tables do not permit either (now a node realizing the component, or assigned to an artifact or system software that does, as 4.0); *Single Authoritative Data Writer* counted readers (now a read is not a write, as 4.0). The composition warning, in both versions, targeted the composites instead of the parts and had its severity inside the SPARQL constraint, where SHACL ignores it; fixed, and both examples now have a part with two parents.
- **OMG sources cited, not their `.reference` copies** (linked-archi-meta): the UML ontology's literals (59 `Source:` notes and 4 see-alsos), five BPMN ontologies, the UML README and three guides cited `.reference/omg/…`; they now give the OMG document (UML 2.5.1 formal/17-12-05, `UML.xmi` ptc/18-01-01 — byte-identical to OMG's, so the cited lines hold —, ODM 1.1 formal/14-09-02, BPMN 2.0.2 formal/13-12-09 and its machine-readable files, the BPMN examples dtc/10-06-03) with its omg.org URL; the ODM comparison points to UML-DD-1.
- **EDGY artwork credited** (linked-archi-meta): 18 of the element pictures and 19 of the glyphs are the EDGY 23 SVG shapes by Intersection Group, unchanged. The stencil's download page (behind an e-mail form) states no terms of its own; the EDGY site's content is CC BY-SA 4.0 "unless otherwise noted", and nothing is noted for the shapes. The notation asset is CC BY-SA 4.0 already; it now credits Intersection Group and names the 37 files (`dcterms:rights`, and the EDGY tools page as a source), and the internal README no longer says they were newly drawn. Redrawing them remains an option if EDGY's assets should ever be CC BY.
- **`.reference/` is internal** (linked-archi-meta): the steering and the sensitive-data rules said every tracked file is published, `.reference/` included, and forbade third-party documents there. The repository is internal, and `.reference/` is for internal use: it may hold copies of specifications for reference, which nothing generated or published reads or cites; should the repository ever be opened, it goes first.
- **Where meta keeps what; the table check by hand, with a hook** (linked-archi-meta): the semantic asset directories hold what is published, `.scripts/` what the pipelines and generators need (their input data included), `.reference/` reference material for internal use, which nothing generated or published reads or cites (`STEERING.md`, Repository Layout). So the three ArchiMate relationship matrices moved to `.scripts/archimate/`, next to the generators: `relationships-3.2-archi.xml` (Archi's, was `modelingLanguages/archimate/archimate-relationships-matrix.xml` — not shared now), `relationships-3.2.xml` and `relationships-4.0.xml` (the specifications' case, were in `.reference/`); the generated shapes and tables are unchanged. The 3.2 generator now checks the two 3.2 matrices have the same letters both ways. Published files no longer cite `.reference/` paths (the generated 3.2 tables' comment, the 3.2-vs-4.0 guide; the UML and BPMN assets' `.reference/omg/…` citations remain). The table check stays out of CI (slow, rarely needed): `.scripts/derivation-tables-due.sh` says when it is due — an input changed since it last passed, which the check records locally — and `.githooks/pre-commit` stops a commit that stages an input before it has (`git config core.hooksPath .githooks` once per clone; `--no-verify` to commit anyway). Developer notes in `.scripts/README.md`, *ArchiMate Relationship Matrices and the Derivation Table Check*; the steering's validation rules point there.
- **ArchiMate 3.2 derivation: the check against the tables** (linked-archi-meta): the table check now takes either version — `.scripts/check-archimate-derivation-tables.sh [4.0|3.2]` (was `check-archimate4-derivation-tables.sh`); 4.0 still passes with its 38 differences. For 3.2 the case comes from a new matrix (now `.scripts/archimate/relationships-3.2.xml`), read from the text of the 3.2 specification's PDF (in `.reference/`): every one of the 60 × 60 cells between elements, each with exactly the letters of Archi's matrix. The plan was Mendoza's transcription, fetched at a pinned commit; its letters are right, but its case differs from the specification's in 918 letters (184 between element types other than Grouping and Location — an artifact realizes a data object, a capability or value stream a course of action, a business actor is composed of a business interface: direct in the specification, derived in the transcription; six checked by eye on the page images). With it, nine direct relationships were missing from the model, and 221 relationships the rules derive from them showed as not derived. With the specification's case: nothing derived is outside the tables; of the 4,279 relationships the tables print as derived between different types, the rules derive 4,254 (3,192 valid, 1,062 potential); the other 25, as for 4.0, are 24 reached only through a potential relationship (an event serving an event, interface or service: PDR6 or PDR7 over a potential serving) and `Node assignedTo Facility`, which needs two nodes — listed in `examples/archimate3.2-derivation-tables.differences.tsv`, and the check passes. The rules and shapes are unchanged: the 3.2 shapes come from Archi's matrix (identical to Archi's current `relationships.xml`, and right about what is permitted — the same letters as the specification in every cell — but without case). The case differences are kept for information in `.reference/archimate3/mendoza-3.2-case-differences.tsv` (not reported upstream).
- **Direct and derived in the 3.2 relationship tables** (linked-archi-meta): as for 4.0, `archimate3.2-relationship-tables.ttl` now says whether a permission is direct — `amrt:permitsDirect…` (a subproperty of `amrt:permits…`; `am:realizes amrt:permittedDirectlyBy amrt:permitsDirectRealization`) lists what the specification prints in upper case, a relationship a modeller may draw (an artifact may realize a data object directly; a node a business process only by derivation). `generate-archimate-shapes.py` reads the case from the specification's 3.2 matrix, checking each letter against Archi's matrix; the relationships to and from relationships (Table 21, printed without case) are direct, as association is in the tables, and a grouping's, location's or plateau's aggregation and composition. 1,327 direct permissions; the 6,652 `permits…` triples and the shapes are unchanged, so is what the rules derive. The 3.2 guide (file table, and the tables beside the relationship shapes), the ontology reference and the ArchiMate README say so.
- **No `.scripts/` paths in the published docs** (linked-archi-meta): the site's pages and the published assets' descriptions no longer give a script's path. The modelling and practice guides said to run `.scripts/validate.sh --shacl <preset>` — often a preset that does not exist (`eaonapage`, `zachman`, `time-framework`, `ai-governance`, `ml-systems`, `financial-architecture`, `ea-service`, `acme-corp`); they now name the data and the shapes to validate it with (a `data:` / `shapes:` block, or the shapes file), and link to the validation guide's profiles where the repository runs them. The validation guide documents the pipeline, so it still names `validate.sh` and `DeriveRules`, without paths; the image build commands are left to the scripts README, which had them already, and its profile table gains `arch-processes` and `leanix` (run, but not listed). "Generated automatically from the relationship matrix" stays; the generator's path does not. The two viewpoint-shapes descriptions lose their `Usage: .scripts/validate.sh …` line.
- **Direct and derived in the relationship tables** (linked-archi-meta): with the matrix keeping the tables' case, `archimate4-relationship-tables.ttl` says whether a permission is direct: `am4rt:permitsDirect…` (a subproperty of `am4rt:permits…`; `am4:realizes am4rt:permittedDirectlyBy am4rt:permitsDirectRealization`) lists what the tables print in upper case — a relationship a modeller may draw; a type permitted but not directly is one the specification sanctions only as the conclusion of a derivation (an artifact may realize a business object only by derivation). As Mendoza's `permitsDirect<Relation>`. The relationships between relationships of Table B-1 are direct. 741 direct permissions; the `permits…` triples are unchanged, and so is what the rules derive.
- **Checking derivations; two readings of B.4; the tables' case** (linked-archi-meta): (1) the rules file carries a validation shape, `am4deriv:DerivationRestrictions`, for a derivation whatever made it — a qualified relationship with a `:derivationCertainty` and its premises — that reports one a restriction of Appendix B.4 rules out, and which (as `sh:value`): the restrictions are written once in the generator, as the cases they rule out, and both the rules (leaving such a derivation out) and the shape (reporting it) are generated from them; the element a derivation's premises join at is the one two premises share. A derived relationship is a qualified relationship, so the relationship shapes check it against the tables as they check an asserted one. New preset `archimate4-derivation-check`: what the rules derive from the derivation example passes the shape and the relationship shapes, and `examples/archimate4-derivation-check-example.ttl` (three derivations B.4 rules out, three it allows) gives exactly its expected results. (2) Two readings of B.4, in the rules and the shape alike: a junction is in no domain (it was Core, so a chain through a junction between two Motivation elements was refused by the restriction on the element a chain passes through), and B.4 is not applied to specialization (read literally, its rule between passive structure elements stopped DR1 — invoice specializes bill specializes document derived nothing — though the tables permit it); the derivation example gains a case of each. (3) The relationship shapes refused a direct triple to a junction (`:privacy am4:realizes :both` — "permitted targets: Goal, Grouping, Outcome, Principle"): the qualified shapes allowed a junction at either end, the shapes for direct triples did not; now they do, for every relationship the source may have. (4) The 4.0 matrix keeps the tables' case — upper case a direct relationship, lower case a derived one — read from the six table images by text recognition and by each letter's height, checked against the matrix's letters and the tables' order (upper case first, each part sorted), and by eye where the two readings disagreed (92 cells); a random 48 of the rest checked by eye, all right. The relationship shapes and tables are unchanged by it.
- **Potential derivations within the relationship tables** (linked-archi-meta): B.4 restricts derivations by domain and passive structure, coarser than the relationship tables of Appendix B.5, which say per pair of element types what is permitted; and PDR12 asks for the tables in so many words ("only if the metamodel allows"). Checked on a model with every relationship the 4.0 tables permit, the valid rules stayed within them, but PDR1–PDR4 proposed 61 relationships the tables forbid (through specializations between passive structure types, which 4.0 permits directly) and PDR12 606 of 1,214. Now every potential rule requires the tables to permit the relationship from the one element type to the other: 0 and 0, and PDR12 keeps the other 608. The tables are a generated file of their own, `archimate4-relationship-tables.ttl` (`am4rt:`, a new registered asset): annotations on each element type (`am4:Artifact am4rt:permitsRealization am4:BusinessObject , …`, with `am4:realizes am4rt:permittedBy am4rt:permitsRealization`; all element types as `arch:Element`, with relationships `arch:ModelConcept` — association, permitted between any two), written by `generate-archimate4-shapes.py` from the same matrix as the relationship shapes, which are unchanged. Two forms of one table for two uses, documented as such: the shapes validate (SHACL Core, any engine), the tables answer a lookup with one triple pattern — a tool may use either; the derivation rules use the tables because a rule queries the data graph, where the shapes are not, and reading the shapes' `sh:or` lists in SPARQL is slow. They are loaded with the model to run the rules: the rules file declares it (`dcterms:requires`), the preset loads them, the 4.0 manifest lists them with the relationship shapes under `arch:formalRules` — the same rules in another form; a tool that loads formal rules as a shapes graph finds no shapes in them, so nothing changes for validation, and `DeriveRules` warns about a required file the data does not hold — without it the potential rules derive nothing. (Briefly they were a generated section of the 4.0 ontology instead, which spared the extra file but doubled a hand-written ontology for a table only the rules read.) The annotation properties have `rdfs:domain owl:Class` (`permittedBy`: `owl:ObjectProperty`): they describe types, not elements, and a tool that offers domainless annotation properties on every element should not offer these. No change on NordFreight, ACME or the principles example; the CI example gains two cases the tables stop, which the rules before the change derive.
- **Each derivation rule a resource of its own** (linked-archi-meta): a rule was a blank node inside its shape, and the `:DR2 a prov:Activity` a derivation's `prov:wasGeneratedBy` names had a label and nothing else — the definition and the specification link were on the shape, which nothing linked to `:DR2`. Now the shape says where the rule applies (`sh:targetClass`, `sh:rule :DR2`) and `:DR2` is the rule — `a sh:SPARQLRule , prov:Activity`, with its label, definition, source and query — so a derivation leads to all of it; the qualification step's rule is `:Qualification`. The shapes stay: they are what makes the file run on any SHACL-AF engine (Mendoza's rules are attached to none, by design, and run only as plain SPARQL), their targets limit where a rule runs, and `sh:order` across shapes runs the qualification first. Not done: moving rule metadata to a second graph so that RDF4J's ShaclSail, which hides what is loaded as shapes, can query it — nothing loads derivation rules into a ShaclSail, which cannot run them. Same derivations on every example, in both styles; the documentation generator renders the rules.
- **Derivation 30× faster** (linked-archi-meta): `DeriveRules` bound `$this` by joining each rule to a subquery of its shape's targets, and RDF4J evaluated that subquery again for every candidate — on `sh:targetClass arch:ModelConcept`, every instance of every subclass. It now finds the focus nodes before each run of a rule and gives them as a `VALUES` list (a blank node, which a list cannot hold, keeps the subquery). The principles example takes 1 s (was 33 s), DR2 on a model of every relationship the 4.0 tables permit 3 s (was 753 s); the same derivations on every example, in both styles. The rules are unchanged: an engine that runs SHACL rules binds `$this` itself.
- **Every derivation rule in CI, each derivation checked** (linked-archi-meta): the derivation example has a case of each of the twenty rules (DR6–DR8, PDR2–PDR5 and PDR8–PDR11 added, all relationships the 4.0 tables permit), and its expected list has a line per derivation — rule, certainty, relationship and premises (`DR2 Valid portal realizes shipTracking <- portal assignedTo track ; track realizes shipTracking`) — written from the rules by hand, not from the output: 35 derivations of 31 relationships, all as derived. `DeriveRules` checks each derivation is one — its source, target and class those of the triple it reifies, two premises that are relationships in the model, neither potential — and fails on one that is not. It also runs SHACL-AF functions (`sh:SPARQLFunction`, as RDF4J custom functions evaluating the function's query), so `--style functions` has an engine: it derives the same as the inline style on every example, as fast. RDF4J 6.1's SHACL engine supports SHACL Core, SPARQL-based constraints and SPARQL targets, none of SHACL-AF's rules or functions. Neither style runs on pyshacl — rdflib 7.6 parses neither SPARQL 1.2 nor Turtle 1.2 triple terms — and the generator no longer says otherwise.
- **Premises as resources** (linked-archi-meta): a derivation's `prov:wasDerivedFrom` named its premises as triple terms; RDF 1.2 expects further statements to be made about reifiers rather than triple terms, and PROV derives from entities. The rules now match their premises as qualified relationships — `?_premise1 arch:source $this ; arch:target ?b ; rdf:type/arch:unqualifiedForm ?s`, the modeller's or derived — so the certainty checks are one line each (not a `:Potential` derivation) and no rule has a triple term in its WHERE; `prov:wasDerivedFrom` names the premises matched. A shape that runs before the rules (`:QualifyRelationships`, `sh:order -1`) gives each relationship the model states only as a triple a qualified relationship of its class that reifies it (`relationship-` and the SHA-1 of the triple, in the model's namespace; 35 in NordFreight), and `DeriveRules` runs rules in SHACL-AF's order (the shape's `sh:order`, then the rule's). The class is matched as the premise's own, not through `rdfs:subClassOf*`: `am4:Composition` is a subclass of `am4:Aggregation`, and reading a composition as an aggregation premise derived the same chain twice. A derivation's IRI is from its rule and premises, not its rule and result: one rule deriving a relationship along two chains in one go had merged their premises into one resource (32 of NordFreight's, e.g. DR6's `TMS flowsTo AzureCloud`, four premises from two chains), and now each chain has its own; a premise derived in more than one way links each of its derivations. Same derivations on every example, same speed; the rules file is 1,544 lines (was 1,473 with triple-term premises).
- **Derivations as qualified relationships, on RDF4J 6.1** (linked-archi-meta): a derivation gives what an asserted relationship has — the triple, and a qualified relationship of the relationship's class (`arch:unqualifiedForm`, the most general) with `arch:source`, `arch:target` and RDF 1.2's `rdf:reifies` — and that resource carries the certainty and provenance (`prov:wasGeneratedBy`, `prov:wasDerivedFrom` the premises as triple terms), where the triple used to be annotated with RDF-star. Its IRI is in the model's namespace (`vann:preferredNamespaceUri` of its `arch:Model`, else `urn:linked-archi:`), `derivation-` and the SHA-1 of the rule and the triple, so deriving again gives the same resources; a relationship two rules derive has one from each (the example's upgraded relationship has a potential and a valid one). The rules are SPARQL 1.2 (triple terms), which RDF4J runs from 6.0, so the validation and query tools move to RDF4J 6.1.0 and Java 25: the version is set once (`.scripts/rdf4j-env.sh`, shared by `validate.sh` and `sparql-query.sh`, which finds a Java 25+ through `JAVA_HOME` or macOS's `java_home` and stops otherwise), the SDK and compiled tools are kept per version, RDF4J 6 logs warnings only (`logback.xml`), and the CI image is Java 25 with the 6.1.0 SDK (docgen and WIDOCO run on Java 25). `DeriveRules` reads certainty from the reifiers, and `--output=<file>` writes what it derived as Turtle with the rules' and data's prefixes. Same derivations as before on every example; full CI passes locally. Documented in the 4.0 guide (DR2, *Valid and Potential* with the review query, *Before and After*), the validation guide (which also described the image's pre-compiled tools, gone since the tools are compiled from the checkout), the scripts README, README and quick start.
- **Valid derivations rest on certain premises** (linked-archi-meta): every rule took a derived `:Potential` relationship as a premise, so a valid rule applied to one called its result `:Valid`, and potential relationships piled up on each other. Now a rule derives only from relationships that are asserted or derived as `:Valid` — a potential one is for the modeller to confirm (Appendix B.3) — which gives the closure of valid derivations and one layer of potential ones; a valid rule that derives a relationship that so far is only potential makes it valid. The certainty is read from the provenance annotation each derived triple already carries. Derived relationships: principles example 763 → 312, NordFreight 120 → 100, ACME 10 → 8, all of them among those derived before. `DeriveRules` prints each relationship's certainty, and the CI example checks it, with a case for each of the two new checks (each turns the preset red when removed). Documented in the 4.0 guide (*Valid and Potential*, with the query listing what is left to decide), on `:derivationCertainty`, `:Valid` and `:Potential`, and in the generator.
- **ArchiMate 4.0 derivation rules as Appendix B defines them** (linked-archi-meta): `archimate4-derivation-rules.ttl` is generated (`.scripts/generate-archimate4-derivation-rules.py`) and has all twenty rules — DR1–DR8, valid (specialization; two structural relationships give the weaker; structural with dependency, dynamic, flow; triggering), and PDR1–PDR12, potential, each derived triple annotated with `am4deriv:derivationCertainty`, `prov:wasGeneratedBy` and `prov:wasDerivedFrom` — with the restrictions of Appendix B.4 (domains, passive structure, the element the chain passes through) — written once in the generator, which writes them into each rule (default) or, with `--style functions`, as SHACL-AF SPARQL functions every rule calls (shorter, but for engines that implement them). A rule is plain SPARQL over `$this`, so `.scripts/DeriveRules.java` runs the rules with RDF4J, whose SHACL engine does not run rules, and a new `archimate4-derivation` preset checks what they derive on `examples/archimate4-derivation-example.ttl` against an expected list. `validate.sh` now compiles its Java tools from the checkout on every run, so CI runs the code in the commit rather than the classes the CI image was built with. The file used to chain one kind of relationship at a time, so an application assigned to a function that realizes a capability gave nothing. Tested with pyshacl on a fixture; the 4.0 guide quotes the published DR2. la-gram does not load derivation rules.
- **ArchiMate 4.0 viewpoints as Appendix C defines them** (linked-archi-meta): all 25 example viewpoints (were 18), each with the elements, stakeholders, concerns, purposes and scope of its table, verified against the tables; grouped as the specification groups them (basic — Composition, Support, Cooperation, Realization — then Motivation, Strategy, Implementation and Migration); Grouping and the two junctions admitted in every viewpoint, as the specification allows; "core element" expanded to the elements of the Common, Business, Application and Technology domains. IRIs follow one convention, `am4vp:<Name>Viewpoint`; scope is a second SKOS grouping of the catalogue (by category and by scope, as the taxonomy groups elements by domain and by aspect) — no new property, as Zachman and EA on a Page use only core properties and SKOS in their viewpoints. The 4.0 completeness shape now asks for concerns, as 3.2's does. In la-gram: a palette axis comes only from the schemes the metamodel names as its classification (`arch:conceptClassification`) — a nested viewpoint catalogue had become one; the About panel lists a viewpoint's concerns — *palette-generator.test, type-guide.test*
- **Meta checked against the corrected ArchiMate 4.0 tables** (linked-archi-meta): every relationship and every `am4:` name in the guides, articles, examples and assets scanned. Fixed: (1) the relationship shapes — a direct triple whose predicate the tables never permit from its subject (a data object assigned to a process) was unconstrained, and `am4:composedOf` was not checked at all, in both generators; the 3.2 generator also read the matrix's *f* and *v* as serving and flow, the wrong way round (visible between work packages, plateaus and implementation events); (2) the 4.0 principle shapes — four could never fire (deployment and technology diversity looked for a node *assigned to* a component, redundant automation for a component *realizing* a process or function), stewardship now uses assignment (4.0's "golden source"), and the rules restricted to a business or application process, function or service — which 4.0 does not have — now apply to every one (renamed to match: `ProcessPerformerShape`, `ServiceWithoutRealizationShape`, `ProcessAutomatedByMultipleApplicationsShape`, `FunctionAutomatedByMultipleApplicationsShape`; the application-service rule removed, the service rule covering it; *Capability Without Behaviour Realization* had flagged every capability), tested on a fixture with pyshacl; (3) the 4.0 guide's snippets quote the published assets (taxonomy, classes, element shape, relationship shapes, derivation, viewpoint, template), a work package *realizes* a plateau, the Part 6 gateway *realizes* a requirement, ownership is `bs:ownedBy` and lifecycle `ap:atLifecycleStage`; (4) the 3.2-vs-4.0 duplication diagram is drawn in 3.2; (5) the practice series, TOGAF and TIME guides, TIME cross-mappings, GIST note, federation diagram and ACME ontology use names that exist (`am4:SystemSoftware`, `am4:Assessment`, `am4:Service`, `am4:ApplicationInterface`, …); (6) NordFreight's views conform to viewpoints that exist, and the 4.0 catalogue gains the Application Cooperation viewpoint (Table C-12).
- **A relationship type picked in the palette is required** (Req 4.5): it used to be a preference, so a pair that did not permit it quietly got the best permitted type — Realization between two application components (which ArchiMate 4.0's tables do not permit; 3.2's did) became something else, unexplained. Now such a pair cannot be connected, and releasing on it shows a toast: "Realization is not permitted from Application Component to Application Component. Permitted: …" (`RdfRuleProvider.refusal`, `DiagramCanvas` `onNotice`) — *connect-interaction.test*
- **ArchiMate 4.0 example models conform** (linked-archi-meta): ACME's applications were said to realize the system software they run on (now the system software serves them) and to serve capabilities (now they realize them; the technology-dependencies query and a governance message follow); NordFreight's requirement and principles influenced core elements (now realized by them), its Tracking API served stakeholders (now associated with them), and its shipment and waybill were `am4:Object`, which ArchiMate 4.0 does not have (now business objects). A new validation profile, `archimate4`, checks the 4.0 examples against the relationship tables in CI.
- **ArchiMate 4.0 relationship table read the right way round** (Req 4.2, 4.13): realization was missing wherever modellers expect it — an application component, node, role or actor realizing a service, system software realizing a component — and so was the assignment of active structure to behaviour, while a process could "realize" a node. The cause was in linked-archi-meta: the matrix behind `archimate4-relationship-shapes.ttl` had been transcribed from the specification's table images with rows as the source (the tables read source along the top, "From →", target down the side, "To ↓"), only every other row (the white rows' black text is invisible on a dark background), and the missing half filled in by guesswork. The six tables were read again cell by cell (all 1 764 cells; the 882 transcribed before agree once transposed), the matrix replaced, the generator pointed at it and the shapes regenerated; the guessed `-complete` matrix is removed — *relationship-table.test*
- **Kinds of access, and the directed association** (Req 4.14, 13.1; DD-31): in linked-archi-meta, both ArchiMate versions have `ReadAccess`, `WriteAccess` and `ReadWriteAccess` under `Access`, and `DirectedAssociation` under `Association`, each sharing its class's predicate and drawn as the specification draws it — open arrowheads at the source (read), the target (write) or both, and a half arrowhead at the target. `accessType` is deprecated (`owl:deprecated`, `dcterms:isReplacedBy`); its SHACL shape is now a warning (the 3.2 relationship shapes regenerated). In la-gram: a bare triple with a shared predicate is the most general class — when typing a relationship from a predicate, in the notation index and in the legacy migration; the kinds are offered wherever their class is, and a directed association ranks last and does not make an append ambiguous, as association does; the exchange importer maps `accessType` (absent = Write, the format's default) and `isDirected="true"`; the add-property list leaves out deprecated properties — *archimate-importer.test, relationship-manager.test, relationship-table.test, palette-generator.test, property-catalog.test, rdf-append-menu-provider.test, connect-integration.test, workbench.spec*
- **ArchiMate relationship ends** (Req 2.18): assignment's source end is a filled dot, as the Graph tab already drew it — the published `circle-dot.svg` was a hollow ring with a small dot, and la-gram's built-in dot now has the same geometry (a 3.5-unit dot whose edge meets the line end). In linked-archi-meta, both ArchiMate notations now match the specification's pictures: realization and access are dotted, access has no end (it had the dot), flow ends in a filled arrowhead (it had the half arrowhead), and 3.2's assignment has the dot and a filled arrowhead (it had composition's diamond and an open arrowhead). `arch-vis:CircleDot` is labelled "Dot", and the decoration comments name what ArchiMate uses each for — *decoration-symbols.test, notation-shapes.test*
- **`npm run sync-assets`** (`scripts/sync-assets.mjs`): refreshes `assets/` from a linked-archi-meta checkout by running its publishing scripts (`copy-ttl-sources.sh`, `copy-icon-assets.sh`) into a temporary folder and copying each bundled file from its published path (TTLs by namespace, icons by path; new icons in bundled folders added); `--check` reports and exits 1. First run brought in the 2026-10-08 relationship shapes for ArchiMate 3.2 and 4.0 (relationships as sources and targets where the spec allows).
- **A notation's own shapes, as data** (Req 2.18): core-vis keeps the eight core shapes; the 14 shapes added for ArchiMate, EDGY and C4 moved into those notations' files, each with `arch-vis:fallbackShape` and its geometry as path templates (`arch-vis:shapeVariables`, `outlinePath`, `detailPath`, `contentBox`, `labelBox`), checked by a core-vis SHACL shape. la-gram reads them (`readCustomShape`) and draws them from the templates (`drawCustomShape`, its own expression parser) — the per-shape code is gone, and a core shape is matched in core-vis's namespace only. The canvas draws as before (same outlines, checked against the published pictures).
- **C4 as published** (Req 2.18, 2.19, 3.6): in linked-archi-meta, the `Person`, `MobileDevice` and `WebBrowser` shapes and `Cylinder` at C4's proportions; the C4 ontology's kinds of container and external elements are subclasses — `c4:Database`, `c4:MobileApp`, `c4:ClientSideWebApp`, `c4:ExternalPerson`, `c4:ExternalSoftwareSystem` — each with a descriptor of its own (no conditions on element values: a look per kind is a class, a look per audience a notation set). Every C4 and Structurizr term links to its c4model.com page and Structurizr DSL section (a 404 and two missing anchors fixed); `structurizr:InfrastructureNode` is no longer a subclass of `DeploymentNode`, as in the DSL; `c4:technology` also on components and Using relationships, as c4model.com asks. The C4 notation is shape-only, with the person shape. The property panel makes a `sh:in` property a choice (adding and editing; ArchiMate's `am4:accessType`, Backstage's `bs:lifecycleState`), a boolean a working checkbox, and an added value typed by its shape; the catalog offers a link whose shape lists its values. Also in linked-archi-meta: every notation's default sizes typed `xsd:double` (199 pairs in 8 files violated core-vis-shapes), and the paused notation-order plan verified done.
- **EDGY as published** (Req 2.18): `arch-vis:RightArrow` and `arch-vis:Stadium` join the core-vis vocabulary, replacing EDGY's own `edgynot:RightArrow`, `TagPill` and `MetricPill` (deprecated, `dcterms:isReplacedBy`); EDGY's activity, story, process and journey are arrows, its tags and metrics pills with the name inside. la-gram reads `arch-vis:fontColor` for the label — EDGY's white-bordered facets get black names, the black tag a white one, and C4's dark boxes the white text they declare. EDGY is not bundled: it shows this once linked-archi-meta is published.
- **ArchiMate data and pictures agree** (Req 2.18), in linked-archi-meta: the 3.2 notation had the application and technology colours swapped (application elements green, technology cyan) — now application `#AFFFFF`, technology `#AFFFAF`, as the pictures and 4.0; 3.2 Gap, Location, Grouping and the Or junction take their pictures' colours. The elements ArchiMate tells apart by shape alone — business and data object, product, contract, representation, deliverable, meaning, value, work package, grouping — are `ShapeOnly`, as their pictures (no badge). Seven 3.2 pictures drawn by hand (business function, event, service and interaction; application process and service; representation) are now generated like the rest: rounded behaviour corners, the right colours, the interaction badge in place of the collaboration one, representation wavy with a band. `archimate-pictures.test.ts` holds the data to the pictures: colour, badge, corners.
- **Outline badges** (Req 2.18): the ArchiMate 4.0 and 3.2 badge glyphs in linked-archi-meta were solid grey where the published pictures paint the element colour; those parts are now transparent (66 glyphs), with a mask where such a part covers a line drawn before it (application component, collaboration, artifact), so a badge looks like its picture's on any fill — checked against every picture marked by its generator (`archimate-glyphs.test.ts`). The vocabulary's `arch-vis:iconSymbol` states the convention.
- **ArchiMate shapes as published** (Req 2.18): new core-vis shape types — `BandedRectangle`, `DoubleBandedRectangle`, `TabbedRectangle`, `Box3D`, `WavyRectangle`, `WavyBandedRectangle`, `Cloud`, `Folder`, `Cylinder` — and `arch-vis:borderStyle`, in linked-archi-meta with their geometry in the vocabulary; the ArchiMate 4.0 and 3.2 notations use them (objects banded, contract double-banded, product tabbed, device/equipment/facility/plateau as 3D boxes, deliverable/gap wavy, representation wavy and banded, meaning a cloud, grouping a dashed folder; location and resource square-cornered, as their pictures). The canvas draws them, docks against their outlines and lays the badge and label out inside the inner lines.
- **Relationship ends from the published markers** (Req 2.17): the canvas draws each decoration from its `arch-vis:decorSymbol` SVG (bundled under `assets/core-vis/markers/`), sanitised and placed by the convention now written into the vocabulary; built-in geometry only as a fallback. Asset fetches revalidate (`cache: 'no-cache'`), so a re-synced snapshot or a new publication is not hidden by the browser cache.
- **Change an element's type** (Req 3.11): from the property panel's type field (a choice of the loaded element types, grouped as in the palette — also for elements not in the view) or the right-click menu's "Change type…" (searchable); same IRI, name, properties and placements; the default name follows; relationships not permitted with the new type named before, kept after; undoable on the canvas.
- **Right-click menu** (Req 11.9): on elements and relationships — Rename, Change type…, Append…; Properties, Show in model tree, Show relationship graph; Copy IRI; Delete from view, Delete from model…
- **Rename on the canvas** (Req 3.3): double-click an element's box (or F2) and type its name — Enter keeps, Esc drops, undo/redo restore; the name in the shown language, never empty. `diagram-js-direct-editing` (MIT, bpmn-io) is a new dependency.
- **Linked.Archi Core** (superseded by Basic, Req 1.12): the core ontology as a metamodel, first in the Metamodels menu — a generic **Element** (palette group "Generic") and a generic **Relationship**, alone or alongside a language, whose grouping stays the default. Bundled manifest and classification (`assets/core/core-metamodel.ttl`, `core-tax.ttl`) until meta.linked.archi publishes them; the palette and the relationship manager offer a core class only when the core's own classification names it. The generic relationship ranks last and never makes an append ambiguous.

- **Graph query, fast** (Req 17.6): the generated query is reshaped for Oxigraph — a property path for the two directions, a filter instead of `BIND`, every hop as `OPTIONAL { … } FILTER(BOUND(?r))` so the optimizer cannot reorder it: 10 ms at depth 5 on 100 elements (was 7 s), 42 ms on 500 (was minutes). Offered as **SELECT** (a table, the default) or **CONSTRUCT**, and *Run in SPARQL tab* runs it.
- **SPARQL tab** (Req 16.2): results as tables — SELECT under its projected columns, CONSTRUCT as subject / predicate / object — with prefixed names that reveal the concept; the long query scrolls in its own box and the results come into sight.
- **Layout** (Req 11.1, 11.4, 11.6–11.7): the model tree hides ("☰ Model" in the toolbar) and resizes by its right edge, like the palette and the RDF panel. The bottom panel maximizes over the workspace (⤢, or double-click the tab strip; ⤡, Esc or folding restores; opening a view restores it) — in the window rather than a separate one (design decision 12); the Graph drawing follows its area's size.
- **About ‹type›** (Req 3.10): a section under the model tree, in the left panel — folds to its header, resizes by its top edge, both remembered — with what the ontology and the taxonomy say about the selected concept's type, or a type picked in the palette — definition, other names, guidance, a relationship's typical ends, a viewpoint's concepts and stakeholders (for a view: its viewpoint), superclasses, changes, the specification link; classification per axis with the group's notes and its other types. Sections fold (remembered); linked types open in place with a way back. In Electron, web links open in the system browser.
- **Build**: the web bundle is named by its content (`bundle.<hash>.js`) — `npm run serve` sends no cache headers, and a plain reload kept running a cached `bundle.js` after a rebuild.
- **Views from results** (Req 16.3, 17.7): *Render as new view* works (it was a button with nothing behind it) for SELECT and CONSTRUCT results, and the Graph tab has **＋ New view**, laid out as drawn.
- **Graph performance** (Req 17.6, 17.8): running the Graph tab's SPARQL CONSTRUCT in Oxigraph took seconds from 100 elements (7 s at depth 5) and grew with the model, so the tab walks the store breadth first instead — milliseconds, growing with what is reached; the query stays the export, and tests require the walk and the query to return the same triples (decision 11).
- **SPARQL tab**: an empty `CONSTRUCT` result with a `#` in a `PREFIX` IRI came back as an empty table — the query-form detection read comments inside IRIs and let the prefix-stripping swallow the query; it now masks IRIs and strings first and takes the first form keyword.

### 2026-09-27 — relationship graph (commit `0ac9922`)

- **Relationship graph** (Req 17): a **Graph** tab under the canvas — the relationships around the selected element to a chosen depth (1–5), filterable by element and relationship type (filters prune the traversal), drawn with the notation (Cytoscape.js, a new dependency — decision 10 in the design); exports the SPARQL CONSTRUCT behind it (`.rq`, or into the SPARQL tab) and what is drawn as Turtle.

### 2026-09-26 — relationships, append menu (commit `e857a45`)

- **Relationships** (Req 4.2, 4.4, 4.13): what connect, append and "change type" offer comes from the relationship shapes (ArchiMate's matrix), not the domain/range hints alone — before, 68% of the relationships an ArchiMate 4.0 append created by default failed validation. The append menu's icons load (they were asset-relative paths the page could not resolve), and it asks which relationship when several specific ones are permitted. It has two tabs, **New element** and **Existing relationships**: the second brings what the element is already related to in the model into the view, beside it, with the relationship.

### 2026-09-26 — layout, properties, docs (commit `b03482d`)

- **Layout** (Req 11): model tree left (full height); palette right (hideable "▦ Palette", resizable); under the canvas, tabs **Properties / Validation / SPARQL Query** — resizable by the top edge, folding to the tabs, remembered; the number of Violations on the Validation tab.
- **Property panel** (Req 3.4, 3.6): the Properties tab, with vertical tabs — *‹Kind› information* (ID, type, `inModel`, name, definition; the name and the definition always listed, emptying the definition removes it), *Properties* (added ones + add field), *Analysis*, *Appears in views* — counts, Up/Down, the open tab remembered.
- **Adding a property** (Req 3.6): a picker grouped by applicability (`rdfs:domain`, SHACL), *Used in this model*, *Documentation*, folded *More*; no geometry, styling or metamodel-authoring terms; `skos:definition` and `dcterms:description` not offered; name first, CURIE second; plain names become properties in the model namespace; the list floats, so the bottom panel does not clip it.
- **Assets:** `archimate4-viewpoint-shapes.ttl` re-synced from `linked-archi-meta` (severity on the property shapes): a view without a viewpoint is a Warning in ArchiMate 4.0 too.
- **Docs:** specs, README, conventions and the tool spec brought up to date; the tool spec gains the model-namespace, property-editing and format decisions and an implementation-status appendix.

### 2026-09-25 — RDF view, IRIs, first property panel changes (commit `b99cdd1`)

- **RDF panel** (Req 5.7): the live model as Turtle (or TriG, JSON-LD, N-Quads, N-Triples, RDF/XML) on the far right, hidden by default (`{ } RDF`, `?rdf=1`); geometry toggle, counts, copy, download, highlighting, selection ⇄ statements; resizable.
- **HTTP URIs and a model namespace** (Req 9.7a/b): `urn:la-gram:` replaced by `{base}{notation}/{uuid}/`, base `https://example.org/` (or `?base=`); flat local names so the whole model is written with `m:`; the namespace and prefix stated on the model with `vann:`; **Model settings** changes them and moves the model's IRIs (legacy IRIs flattened); collaborators follow. DD-15 graph IRIs under the namespace; the collaboration server's snapshot uses the model's prefix; `rdf:type` first under each subject.
- **Property panel:** hideable and resizable on the right (since moved to the bottom tabs); fields ordered ID, type, `inModel`, `prefLabel`, then the rest; no `inView` rows.

### 2026-09-25 — Phase 1: spec alignment (commit `b5bcfd4`)

- Requirements, design and tasks ported from the `la-modeller-excalidraw` specification (numbers 1–11 kept for comparison; 12–16 la-gram's own); the implementation-independent tool spec copied to `docs/`.
- Test fixtures read from the bundled assets instead of absolute paths.
- Model / view / canvas on the published vocabulary (`arch:inModel`, `arch:inView`, qualified relationships + unqualified triples, `arch-vis:` geometry), several views, the model tree, six file formats with the DD-15 partition, ArchiMate Exchange import, legacy migration on open.
- Metamodels discovered and loaded at runtime (catalogue, load by IRI, uploads, several at once, switching), presentation contexts, validation against the real shapes.
- Real-time collaboration: store ⇄ Y.Doc triple set, deterministic convergence, presence and soft locks, a Hocuspocus server persisting rooms as `.nt` + `.ttl`.
- Fixed on the way: validation read an empty shapes graph, Save exported the metamodel, counter-based IRIs, malformed literals from the property panel, reconnect not updating the model.

