---
title: Properties
description: The Properties tab in la-gram, with its information, properties, analysis and views tabs, adding properties, who changed a concept and when, and changing a type.
---
# Properties

The *Properties* tab, at first under the canvas, shows what is selected, on the canvas, in the model tree or in a
list, in vertical tabs. With nothing selected, it shows the open view. A figure or a line from one is
drawing, not model: it has its information and its look only; the heading of one drawn over the diagram says
so, *Note · annotation* ([Making annotations](canvas.md#making-annotations)). A
[view reference](canvas.md#view-references) is its view's placement: selected, the tab shows the view,
with the reference's own *Text* and *Opens* after the view's information, and the reference's look.
++up++ and ++down++ move through the tabs, and the tab last open stays open for the next selection, and
the next visit.

Fields are named in words, and links by the name of what they link to. Click a field's name, or a link,
for the IRIs behind it: the property's, and the value's for a link. Each IRI that is a web address is a
link itself: click it to open what it names in a new window — a metamodel's type opens its page on
meta.linked.archi.

| Tab | For |
|---|---|
| *Element information*, *Relationship information*, *View information*… | what it is: see below |
| *Properties* (with a count) | its properties, adding one, and what its type suggests |
| *Analysis* (with a count) | its relationships |
| *Appears in views* (with a count) | the views it is drawn in |
| *Appearance*, *Label*, *Figure*, *Image* | how this placement is drawn: [Appearance, labels and pictures](appearance.md). Picked in the model tree too, an element or a relationship has an *Appearance* tab for its [own look](appearance.md#element-look), and an element an *Image* tab for its [*Pictures by presentation*](appearance.md#element-picture) |

## Information tab {#information-tab}

The first tab is named after what is selected: *Element information*, *Relationship information* or
*View information*.

| Field | What it is |
|---|---|
| *ID* | its local name (`web-shop`); click *ID* for the full IRI, a link that opens it in a new window |
| *Type* | its type: for an element, a choice of every element type; for a relationship, a choice of the types its two ends permit ([Change type](#change-type)). The *IRI* button beside the field shows or hides the current type's full IRI without opening the choice |
| *Profile* | a profile it has beside its type, read-only: a class the model declares for itself under no type of a loaded metamodel ([Types a model keeps itself](metamodels.md#model-own-types)), as a profile of an ArchiMate exchange file that is no specialization is [imported](files.md#where-definitions-show). A row for each; none for a concept that has no profile |
| *Model* | the model it is in |
| *Name* | its name, `skos:prefLabel`, in English |
| *Definition* | its definition, `skos:definition` (*Add a definition…* while empty) |
| *Names by presentation* | a name for each presentation context, drawn in its place while that presentation is chosen; empty, its own name is drawn. **Folded** ([below](#names-by-presentation)) |
| *Last changed* | when it was last changed, by whom and with which la-gram, read-only ([below](#last-changed)); a converted model's source, too |

1. Select "Web shop".
2. In *Definition*, type "Where customers place their orders." and click outside the field.

### Names by presentation {#names-by-presentation}

*Names by presentation* shows when the loaded metamodels define presentation contexts. It is **folded**:
its title says how many of the presentations have a name (*Names by presentation 1 of 5 set*); click it
to open it, and again to fold it. It stays as you leave it, open or folded, from one element to the next,
until la-gram is opened again. The element's own looks, by presentation, are at the foot of its
[*Appearance* tab](appearance.md#element-look), and its own pictures at the foot of its
[*Image* tab](appearance.md#element-picture).

A name for an audience is written as a SKOS-XL `skosxl:altLabel`, its text also a `skos:altLabel`; the
element's own name stays its `skos:prefLabel`, and `{name}` in a
[label expression](appearance.md#label-expressions) shows the audience's name.

1. Select "Web shop", and click *Names by presentation* to open it.
2. Beside **Developer / Engineering**, type "shop-web".
3. Choose *Presentation* › **Developer / Engineering** in the toolbar: the diagram says "shop-web".

## Last changed {#last-changed}

la-gram records who changed a concept, when and with which la-gram, as it is changed. *Last changed*, at
the end of the information tab, shows it: *20 Nov 2026, 16:40 · by Ada Lovelace · with la-gram 0.3.0*. It
cannot be edited, and is never offered as a property: la-gram writes it, and so do the converters, whose
source a converted concept names below it (*Was derived from*).

| What | Recorded |
|---|---|
| which concepts | the model, its elements, relationships and views. Moving, resizing or restyling a placement, or rerouting a line, changes its view; renaming an element changes the element; every change changes the model |
| on the concept | *Created* (`dcterms:created`) when it is made, and *Modified* (`dcterms:modified`) at every change: on the [Properties tab](#properties-tab), saved with it. A value you type there yourself stays |
| in the model's provenance | the editing activity that changed it last (`prov:wasGeneratedBy`) and when (`prov:generatedAtTime`); the activity, from the first change after the model was opened or saved to the next save, with **la-gram** at its version and **you**. Saved in its own graph ([File formats](../reference/file-formats.md#graphs)), shown in the RDF panel unless *provenance* is unticked ([The RDF panel](rdf-panel.md#provenance)) |
| who you are | *File › Settings… › You* (*Name*, *Email*, and your Git account unless you untick it: [Settings](settings.md#you-tab)); without a name, your Git account's, else your collaboration name in a shared room, else nobody: la-gram alone |
| not recorded | opening, importing, a new model, undo and redo (the stamps go and come back with the change), merging, pulling, restoring a version, moving the model to another namespace, and a collaborator's changes, which their la-gram records |

la-gram at a version is the address of that version's page, `https://app.linked.archi/la-gram/v0.3.0`;
the activities and the users are named in the model's namespace, `{ns}provenance/edit-…` and
`{ns}provenance/user-…`. A user's name is a digest of their Git account, else their address, else their
name, so it carries nothing personal; what the model says of the user — name, address, account — is
updated each time an activity starts. A model keeps only what is behind its current state: an activity no
concept was last changed by goes, with a user no activity names. What exactly changed, and who changed it,
is what the [History tab](history.md#compare) compares.

```turtle
me:3f2a… dcterms:created "2026-11-20T09:12:04Z"^^xsd:dateTime ;
    dcterms:modified "2026-11-20T16:40:31Z"^^xsd:dateTime ;
    prov:wasGeneratedBy mp:edit-5c0e… ;
    prov:generatedAtTime "2026-11-20T16:40:31Z"^^xsd:dateTime .

mp:edit-5c0e… a prov:Activity ;
    prov:startedAtTime "2026-11-20T16:02:10Z"^^xsd:dateTime ;
    prov:endedAtTime "2026-11-20T16:40:31Z"^^xsd:dateTime ;
    prov:wasAssociatedWith <https://app.linked.archi/la-gram/v0.3.0>, mp:user-9d41… .

mp:user-9d41… a prov:Person ;
    schema:name "Ada Lovelace" ;
    schema:sameAs <https://gitlab.com/ada> ;
    schema:alternateName "ada" .
```

1. Choose *File › Settings…*, *You*, and type your name.
2. Rename "Web shop": its *Last changed* says now, by you, with this la-gram.
3. Undo: it says what it said before.

## Properties tab {#properties-tab}

*Properties* lists what has been added to the concept: text, numbers, dates, and links — to another element
or relationship, a view, a value of the metamodel's reference data such as a lifecycle stage, or an address
outside the model — and *Created* and *Modified*, which la-gram keeps as the concept changes
([Last changed](#last-changed)). Its relationships are on the [Analysis tab](#analysis-tab), not here, and
its provenance is not a property.

The properties are a list, a row for each value: the property's name on the left and the value beside it,
edited in place, in the order *Add a property…* lists them: by prefixed name, then by name. A link is shown by
the name of what it links to, and is not typed over: to change it, remove it and add another. Click a name for its
IRIs. A bin at the end of the row removes the value, a link's too: it shows when the
pointer is over the row or the row is in use (on a touch screen, always), and is named for what it removes,
*Remove Cost: 100*, *Remove See also: Sorting hall*. Before the bin, + adds another value of the property
(*Add a value of Cost*), and shows when the bin does. A relationship's *Source* and *Target* and a view's
viewpoint have no bin: a line's ends are changed on the canvas, and a view's viewpoint with the toolbar's
[*Viewpoint*](models-and-views.md#viewpoints).

### Values from a vocabulary {#vocabulary-values}

Where a property's shape says what its values are (`sh:class`), and that is a vocabulary's values — an approval
state, a lifecycle stage — rather than the model's elements, the value is a choice of them by name: those the
loaded metamodels declare, and those the model declares itself. A relationship's *Approval state*, from
Linked.Archi Core, is *Approved* or *Proposed*. A value that is not among them stays, listed with them, until
another is chosen. A property whose values are the model's concepts, a stakeholder say, links to them as any
link does, and so does one whose vocabulary has more than 50 values.

1. Select a relationship whose *Approval state* is *Proposed*, and open *Properties*.
2. In *Approval state*, choose *Approved*.

```turtle
@prefix arch: <https://meta.linked.archi/core#> .
@prefix m: <https://example.org/acme/shop/> .

m:relationship-7c1e… arch:approvalState arch:Approved .
```

### Filter and Show IRIs {#filter}

Above the list, a bar has a filter and a switch.

| Control | Values |
|---|---|
| *Filter properties* | words; a property stays, with all its values, when its name, its IRI, its prefixed name or one of its values has every word, in any case; **empty**: all. *2 of 7* says how many stay; ++esc++ empties it, and so does selecting another concept |
| *Show IRIs* | **off**; on, each property's prefixed name — its IRI when no prefix covers it — is shown under its name, in the list and in *Suggested for ‹type›*. Remembered in this browser ([Stored data](../reference/stored-data.md#panel-choices)) |

The filter also narrows *Suggested for ‹type›*, by name and IRI.

1. Select "Web shop", open *Properties*, and type "team" in *Filter properties*: *Owner* stays, with each of its
   values, because one is "Shop team"; the bar says how many of the properties stay, *1 of ‹all›*.
2. Press ++esc++: all of them are back.
3. Tick *Show IRIs*: `dcterms:created` is under *Created*, `schema:additionalProperty` under *Owner*.

### Several selected {#several-selected}

Select several elements on the canvas — click one, then ++shift++-click the others — and the *Properties* tab is
theirs: *Properties of the 3 selected: a change applies to every one of them.* Each property any of them has is
listed once.

| A property | Is | A change |
|---|---|---|
| all have, with the same values | listed as one element's | edit a value, remove it, or add another with + or *+ Add a value*: on each |
| some have, or with different values | a row, its value empty: *Differs: on 2 of 3*, or *Differs: 3 different values*; a choice of its values when its shape lists them | a value given there replaces the property on each, so all have it alike; the bin removes it from each |

*+ Add property* adds to each. Every change is one step, which undo takes back on all of them. *Filter properties*
and *Show IRIs* work as for one. *Suggested for ‹type›*, the findings, renaming or converting a property, and
*Created* and *Modified* are each element's own, shown when it is selected alone; the other tabs show the first
selected.

1. Select "Web shop", then ++shift++-click "Payments" on the canvas, and open *Properties*.
2. *Cost* reads *Differs: on 1 of 2*: only "Web shop" has one. Type "120", and press ++enter++: both have *Cost*
   "120", listed as one.
3. Undo: "Web shop" has its own again, and "Payments" none.

### Findings {#findings}

The selected concept's validation findings — what the [Validation tab](validation.md) lists for it — show under the
property each is about, in its colour: ✖ a violation, ⚠ a warning, ℹ an information. On the *Element information*
tab, a finding about the name shows under *Name*. Findings no row shows are listed at the top of *Properties*, each
by the property's name: a value the metamodel requires and the concept has none of, or the concept as a whole (*has
no relationships to any other element*). A finding about one value of a [custom property](#custom-properties) — a
metamodel's shape for `schema:PropertyValue`, say — shows under that value. They follow each validation, a moment
after an edit.

1. Select an ArchiMate element whose name has no language — a model written by hand, `skos:prefLabel "Billing"`.
2. Under *Name*: ✖ *Every ArchiMate element instance must have at least one skos:prefLabel, and it must be
   language-tagged…*
3. Type the name again: it is saved in English, and the finding goes.

A property with several values is a group: its name once, with how many values beside it (*Owner 2*), the
values joined by a line down their left, and *+ Add a value* under them. *+ Add a value* — or a single value's
+ — opens a row under the values as *+ Add property*'s, for that property: its value, which proposes what others
of the type have ([values proposed](#values-proposed)), then *Add* and ×. *Add*, or ++enter++ in the value, adds
it, and the focus goes back to *+ Add a value*. ++esc++ or × leaves it. A property whose shape allows no more values (`sh:maxCount`), a
boolean, and *Created* and *Modified* have neither.

1. Select "Web shop", open *Properties*, and add *Cost* "100" with *+ Add property*.
2. Point at *Cost*, and click + before the bin.
3. Type "120", and choose *Add*: *Cost 2* lists both values, with *+ Add a value* under them.

```turtle
@prefix m: <https://example.org/acme/shop/> .
@prefix schema: <https://schema.org/> .
@prefix ws: <https://example.org/acme/shop/web-shop/property/> .

m:web-shop schema:additionalProperty ws:44106e9f7b25c61b7572, ws:8825c49f1a392a04c5b1 .
ws:44106e9f7b25c61b7572 a schema:PropertyValue ; schema:name "Cost" ; schema:value "100" .
ws:8825c49f1a392a04c5b1 a schema:PropertyValue ; schema:name "Cost" ; schema:value "120" .
```

*+ Add property*, under the list, opens a row that adds one: the property in the name's column, its value
beside it, then *Add*. ++enter++ in the value adds it too. Either closes the row and puts the focus back on
*+ Add property*, to add the next. ++esc++ — once the property list is closed — or × leaves the row without
adding.

| What | Offers |
|---|---|
| *Add a property…* | what applies to its type (by the vocabularies' `rdfs:domain` and the SHACL shapes) — its links among them, `ad:hasDecisionGoal` for a decision, but not one drawn as a relationship on the canvas — what the model already uses — its [custom properties](#custom-properties) by name among it, and a property from a vocabulary that is not loaded once a concept has it, `https://schema.org/about` — and documentation properties; or a prefixed name or IRI typed, as a property, and any other name, as a custom property |
| *Language* | beside a value added as text — not a choice, a link, a number, a date or a custom property — its language as a tag: `en`, `de`, `de-CH`, picked from the list or typed; **the language the concept's values of the property have**, else **`en`** for SKOS and Dublin Core text and text the metamodel asks a language of, else **empty**: none. What is no tag is refused. A value picked from those proposed keeps its own |
| the value | a choice when the property's shape lists its values (`sh:in`), or says they are a vocabulary's ([Values from a vocabulary](#vocabulary-values)); *true* or *false* for a boolean; a number field for a number, a date for a date; for a link — a property its vocabulary declares a link, or one from a vocabulary not loaded whose values in the model are links — the model's elements, relationships and views by name (*Search the model, or type an address or text*), with a switch for each kind — *Elements*, *Relationships*, *Views*, all **on** — to leave one out; for text others of the type have values of, those values (*Type a value, or pick one others have*); else text (*Value*) |

The property's datatype — a boolean, a number, a date — is its shape's (`sh:datatype`), else the one its
vocabulary declares as its range (`rdfs:range`), and the value is saved with it. *Is abstract*, which every
element can have, has the range `xsd:boolean`: it is *true* or *false*, and a checkbox once listed, at the start
of its value's place as text is. A value of a
property that gives no datatype keeps its own when edited: `"10"^^xsd:integer` stays an integer.

A property's shape is one for a class the concept is of: a loaded metamodel's, or one
[the model keeps itself](metamodels.md#model-own-types). Where a concept is of two classes, the shapes
for both apply.

1. Select "Web shop", and open *Properties*.
2. Choose *+ Add property*. In *Add a property…*, type `dcterms:creator` and pick it.
3. In *Value*, type "Acme platform team"; *Language* reads `en`. Press ++enter++: *Creator* is listed, and the row
   closes.
4. Choose *+ Add property* again, pick `skos:note`, type "Wird 2027 abgelöst" as the value and `de` in *Language*,
   and choose *Add*: *Note* is listed, marked *German*.

```turtle
@prefix dcterms: <http://purl.org/dc/terms/> .
@prefix m: <https://example.org/acme/shop/> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .

m:web-shop dcterms:creator "Acme platform team"@en ;
    skos:note "Wird 2027 abgelöst"@de .
```

In *Add a property…*, an entry says at the end of its line whether the metamodel's shape for the type requires
a value (*required*), and how many of the model's concepts of the same type have it, this one included
(*on 3 of 4*). Each group is sorted by the prefixed name under each entry, alphabetically, whatever the names say, then by
name: *Created* (`dcterms:created`) before the custom properties *Cost* and *Owner* (`schema:additionalProperty`),
and *Cost* before *Owner*; *has decision goal* (`ad:hasDecisionGoal`) before *Justification* (`ad:justification`).
A property no prefix covers, shown by its whole IRI, comes after those that have one.

### Custom properties {#custom-properties}

A custom property is a name and a value that no vocabulary declares: what an Archi or Structurizr property
becomes when it is converted, what an ArchiMate exchange file's property becomes when it is
[imported](files.md#import-archimate-exchange) — and becomes again when [exported](files.md#export-archimate-exchange)
— and what *Add a property…* makes of a name typed that is no prefixed name and no IRI. It is offered last, *＋ Custom property: Cost center (EUR)*, and keeps the name as typed. Its value is plain
text, also when it reads as an address.

It is kept as the Linked.Archi converters keep one: a `schema:PropertyValue` the concept has through
`schema:additionalProperty`, with its `schema:name` and `schema:value`, named under the concept by a digest of what
it says. The same name and value on the same concept are the same resource whichever tool wrote them.

On the Properties tab, a custom property is listed by its name with the other properties, its value edited in
place, and removed with its bin. It takes values proposed, *+ Add a value* and + as any property does, and
*Suggested for ‹type›* and *Add a property…* offer the model's custom properties by name. Click its name for its
*Name*, to [rename it](#rename-a-custom-property), *Convert to*, to [make it a property](#convert), the property's
IRI, `schema:additionalProperty`, and its *Property value IRI*. A property in the model's namespace is typed with
its prefix, `m:owner`. A [catalog](catalog-and-matrix.md#catalog) has a column for each custom property, headed by
its name, its values edited in place.

1. Select "Web shop", open *Properties*, and choose *+ Add property*.
2. Type "Cost center (EUR)": the last entry reads *＋ Custom property: Cost center (EUR)*. Press ++enter++.
3. Type "4711" in the value, and press ++enter++: *Cost center (EUR)* is listed.

```turtle
@prefix m: <https://example.org/acme/shop/> .
@prefix schema: <https://schema.org/> .
@prefix ws: <https://example.org/acme/shop/web-shop/property/> .

m:web-shop schema:additionalProperty ws:a4de9f5d61c99ad2beaf .
ws:a4de9f5d61c99ad2beaf a schema:PropertyValue ;
    schema:name "Cost center (EUR)" ;
    schema:value "4711" .
```

A custom property imported from an ArchiMate exchange file may hold more than la-gram gives one: several values
under one *Property value IRI* — a text in each language, say — and an amount in a currency. Each value is a row. A
value in another language than English has its language beside it, *Dutch*; an amount has its currency, *EUR*.
Editing a row changes that value, which keeps its language or its currency, and its bin removes that value alone;
the last one goes with the property. *+ Add a value* adds a value of the name as it does for any custom property:
plain text, under a *Property value IRI* of its own. An export writes each back as the file had it.

```turtle
m:web-shop schema:additionalProperty ws:bea72aa52557e430ef54, ws:eda4a5f61230cd650a9b .
ws:bea72aa52557e430ef54 a schema:PropertyValue ;
    schema:name "Owner" ;
    schema:value "Shop team"@en, "Winkelteam"@nl .
ws:eda4a5f61230cd650a9b a schema:PropertyValue ;
    schema:name "Licence cost" ;
    schema:value <https://example.org/acme/shop/web-shop/property/eda4a5f61230cd650a9b/value/c4cfd6f577fc2e72d076> .
<https://example.org/acme/shop/web-shop/property/eda4a5f61230cd650a9b/value/c4cfd6f577fc2e72d076> a schema:MonetaryAmount ;
    schema:value "450.50" ;
    schema:currency "EUR" .
```

#### A property the model defines {#model-defined-properties}

A model can define a property for its custom properties that belongs to no profile: an ArchiMate exchange file's
property definitions are kept so when it is [imported](files.md#import-archimate-exchange), and
[*Model settings*](models-and-views.md#model-settings-definitions) lists them. *Add a property…* offers each by its
name under *Used in this model*, for every concept, whether one has it or not, with *defined by this model* at the
end of its line: *defined by this model · on 1 of 4* where one of the 4 concepts of the type has it. Its tooltip
gives the definition's description, or else *A custom property this model defines: a name and a value that no
vocabulary declares.*

A custom property added under that name is a value of the definition: besides its name and value, it says the
definition's identifier as its `schema:propertyID`, and an [export](files.md#export-archimate-exchange) writes it
under that definition. Where two definitions share a name, the name stands for the first by identifier.

1. Import a file that defines *Review date*, `pd-review`, which no element has yet.
2. Select "Web shop", open *Properties*, and choose *+ Add property*: *Review date* is under *Used in this model*,
   *defined by this model* at the end of its line.
3. Choose it, type "2027-03-01" in the value, and press ++enter++. Exported, the file's *Review date* has that
   value for *Web shop*.

### Rename a custom property {#rename-a-custom-property}

Click a custom property's name. Its details open with *Name* first, the name as a field. When anything else in
the model has a custom property of that name, a choice under the field says where to rename it. Type the new name,
then press ++enter++ or leave the field. The property is renamed, every value of it, as one step; undo takes it
back. ++esc++ puts the name back, and an empty name or the same name changes nothing.

| Field | Values |
|---|---|
| *Name* | the property's name as plain text, kept as typed, spaces at either end trimmed; **its name now** until changed |
| where | **Only here**: the selected concept; *Across the model (3)*: everything in the model with a custom property of that name — elements, relationships, views and the model itself — 3 of them, this one included. Shown only when something else has the name; back to **Only here** after each rename |

Each value keeps its IRI. If a concept already has the same value under the new name, it is kept once. Only here,
other concepts with a property of the old name keep it, as every edit on the tab changes the selected concept only;
a value a file shares between two concepts stays as it is for the other one, and the selected concept gets its own
copy under the new name. Across the model, a shared value is renamed once, for all of them.

1. Select "Web shop", open *Properties*, and click *Cost center (EUR)*.
2. In *Name*, type "Cost center", and press ++enter++: *Cost center* is listed, its value "4711".

```turtle
ws:a4de9f5d61c99ad2beaf a schema:PropertyValue ;
    schema:name "Cost center" ;
    schema:value "4711" .
```

To rename it on every concept that has it, as when "Payment API" has *Cost center (EUR)* too:

1. Select "Web shop", open *Properties*, and click *Cost center (EUR)*.
2. Under *Name*, choose *Across the model (2)*.
3. Type "Cost center", and press ++enter++: both have *Cost center*, each with its own value.

### Convert a property {#convert}

A custom property can be made a property of its own — one a vocabulary declares, such as Dublin Core's
`dcterms:creator`, or a new one in the model's namespace — so that a query reaches its values as any property's.
A property's values can be made a custom property too. Click the property's name: its details have *Convert to*.

| Field | Values |
|---|---|
| *Convert to*, a custom property's | the property, picked from what *Add a property…* lists but the custom properties, or typed: a prefixed name (`dcterms:creator`), an IRI, or a name for a new property in the model's namespace, offered as *＋ New property: Team owner* with its prefixed name, `m:teamOwner` — the words run together, the first from a small letter unless it is an acronym (`SLA tier` → `m:SLATier`). **None** at first; *Convert* converts to the one picked |
| *Convert to*, a property's | *Custom property*: its values become a custom property named as the property is (*Creator*). Not offered for the type, the name, the definition, *Created* or *Modified* |
| where | **Only here**: the selected concept; *Across the model (3)*: everything in the model with the property, as for [renaming](#rename-a-custom-property). Shown only when something else has it; back to **Only here** after each change |

Made a property, each value is written as *+ Add property* would write one of it:

| The property takes | A value becomes |
|---|---|
| a datatype — its shape's, or its range's: a number, a date, a boolean | a value of it: "300" is `300` as an `xsd:decimal`. One that is not ("about 400") stays a custom property, and a message says which |
| one of the values its shape lists (`sh:in`) | the one it is, or names, whatever the case; any other stays a custom property |
| links | a link when the value is an address (`https://…`, `urn:…`), text otherwise |
| text | text in the language its *Language* would start with: **English** for SKOS and Dublin Core text, else none |

The custom property's values go with it, unless something else links to one. Made a custom property, each value
becomes one, text keeping its language and datatype, a link its address as text. A value the concept has already
is not had twice. Each conversion is one step; undo takes it back.

1. Select "Web shop", open *Properties*, and click *Owner*.
2. In *Convert to*, type `dcterms:creator`, and press ++enter++.
3. Choose *Across the model (2)*, and *Convert*: "Web shop" and "Payments" have *Creator*, in English, and no
   *Owner*.

```turtle
@prefix dcterms: <http://purl.org/dc/terms/> .
@prefix m: <https://example.org/acme/shop/> .

m:web-shop dcterms:creator "Shop team"@en .
m:payments dcterms:creator "Payments team"@en .
```

A new property, and back:

1. Select "Web shop", and click *Cost center*.
2. In *Convert to*, type "Cost center": the list offers *＋ New property: Cost center*, `m:costCenter`. Pick it, and
   choose *Convert*: *Cost center* is listed, its IRI `m:costCenter`.
3. Click *Cost center* again, and choose *Convert to* *Custom property*: it is a custom property again, named
   *Cost center*.

```turtle
@prefix m: <https://example.org/acme/shop/> .

m:web-shop m:costCenter "4711" .
```

### Suggested for ‹type› {#suggested}

*Suggested for ‹type›*, between the list and *+ Add property*, holds what the concept has no value of yet that
its type would take, with how many: *Suggested for Application Component*, *2 properties*. It is folded,
**closed** at first; opened, it stays open from one concept to the next until la-gram is reloaded. With nothing
to suggest, it is not shown. It is a module, *Suggested properties*, **off** at first: switch it on in
[*File › Settings… › Modules*](settings.md#modules-tab). Off, the fold is not shown, nothing is suggested when a
concept is selected, and *Add a property…* offers what it does.

| Listed | When |
|---|---|
| marked \* | the metamodel's shape for the type asks for a value (`sh:minCount` 1 or more) — listed first |
| the type's | the metamodel declares it for the type: its `rdfs:domain`, the classes it is for (`arch:domainIncludes`), or a SHACL shape for the type — *Is abstract*, for one, applies to every element. Where a language's property narrows a core one and both apply, the language's alone: *Source Multiplicity* (`am4:sourceMultiplicity`) on an ArchiMate 4.0 relationship, not the core's ([Multiplicity](canvas.md#multiplicity)) |
| *on 1 of 2* | others of the type in this model have it: how many of the type have it, of how many — the most used first. A type's subtypes count as the type, and a subtype's concept is counted among its parent type's when a concept can be of the parent: a Microservice, under Application Component, among the Application Components (the tooltip says *of type Application Component*). An abstract grouping such as *Application Domain Element* is not counted over |
| *on other types* | it is from a vocabulary that is not loaded, and concepts of other types in this model have it — listed last, for every type, while *From vocabularies not loaded, used on other types* is on |

A property from a vocabulary that is not loaded has no declared domain, so where the model uses it is all
la-gram knows of it: it is suggested for every type. The switch above the rows, *From vocabularies not loaded, used
on other types (1)*, with how many it adds, leaves those out: **on** at first, and remembered in this browser
([Stored data](../reference/stored-data.md#panel-choices)). To
suggest an outside property for some types only, name it in a form of the metamodel, made with
[Metamodel Studio](https://linked-archi.github.io/metamodel-studio/): la-gram then lists it under *For ‹type›* for
those types, and as required when the form asks for a value.

1. Give "Web shop", an Application Component, `https://schema.org/about` with an address.
2. Select "Clerk", a Business Role, and open *Suggested for Business Role*: *About* is listed last, *on other types*.
3. Clear *From vocabularies not loaded, used on other types (1)*: *About* is no longer listed, for any type, until
   it is ticked again.

Each row has the property's name, greyed, an empty value that takes the same control as the add row's — a
choice, the model's concepts by name for a link, the values others have, or *Value* — and *Add*, shown as a listed
value's bin is: while the pointer is over the row or the row is in use (on a touch screen, always).

| To add | Do |
|---|---|
| text | type it, with its language in the field beside it — as the add row's *Language*: **the language the concept's values of it have**, else **`en`** for SKOS and Dublin Core text, else **empty** — then ++enter++ in either, *Add*, or leave both |
| a number, a date | type it, then ++enter++, *Add*, or leave the field |
| a value others have | pick it from the list, or type it and press ++enter++, choose *Add*, or leave the field |
| a link | pick a concept or view, or type an address and press ++enter++ or choose *Add* — leaving the field adds nothing |
| a choice, *true* or *false* | choose it |

The property moves up into the list, and the focus goes on to the next suggestion, unless you have clicked into
another field. *Add* with nothing in the value puts the focus there.

1. Select a second actor, open *Properties*, and open *Suggested for Business Actor*.
2. In *See also*, type `https://example.org/wiki/clerk`, and choose *Add*: *See also* is listed, linking to the
   address.
3. The first actor has a *Note* too. In its row, type "Guichet", type `fr` in the field beside it — `en` at first —
   and press ++enter++: *Note* is listed, marked *French*.

A property from a vocabulary that is not loaded is typed once, as its IRI, and then offered like any other. With a
link as its value, its value on the next concept is a link too.

1. Select "Web shop", choose *+ Add property*, type `https://schema.org/about`, and press ++enter++. Type
   `https://example.org/topics/payments` as the value, and press ++enter++: *About* is listed, a link to the address.
2. Select "Payment portal", another Application Component, and open *Suggested for Application Component*: *About*
   is there, *on 1 of 2*, and its value lists the address first, under *Used for Application Component*.
3. On an element of another type, *Add a property…* lists *About* under *Used in this model*.

```turtle
@prefix m: <https://example.org/acme/shop/> .
@prefix schema: <https://schema.org/> .

m:web-shop schema:about <https://example.org/topics/payments> .
```

The counts follow the model: a value another concept gets — from a collaborator too — counts a moment later,
without selecting this one again. How many of the type have it (*on 1 of 2*) shows beside the name while the pointer is over the row or the row
is in use. Click the name to keep it shown and to see the property's IRI under the row; click it again to hide
both. Hover over a name for its prefixed IRI, why it is suggested, and its definition.

### Values proposed {#values-proposed}

An empty value — a suggestion's, the add row's, *+ Add a value*'s — proposes what the model's other concepts of
the same type have for the property, and this one does not yet. For text, the field lists them under *Used for
‹type›* when you click or type in it: the most used first, each with how many have it (*on 1 of 2*), a value in
another language than English named (*German*). What you type is offered last, *New value: …*. In a suggestion's
row, pick one, or type your own and press ++enter++ or leave the field. In the add row and *+ Add a value*'s, pick
or type one, then choose *Add* or press ++enter++. A value picked is added as the others have it — in its language,
of its datatype — unless the property's shape or range says its datatype. For a link, the concepts others link
to are listed first, under *Used for ‹type›*, then the rest of the model. A number, a date or a choice proposes
nothing, and neither does a property five or more concepts have, each a value of its own — a cost, an identifier. A property from a vocabulary that is not loaded, suggested on a type none of whose concepts has it,
proposes what the model's concepts have instead, under *Used in this model*, with how many have it (*on 1*).

1. Select "Payments", open *Properties*, and add *Owner* "Payments team" with *+ Add property*.
2. Select "Web shop", the other application component, and open *Suggested for Application Component*.
   Point at *Owner*: it reads *on 1 of 2*.
3. Click in *Owner*'s value: it proposes "Payments team", *on 1 of 2*. Type "Shop team", and press ++enter++:
   *Owner* is listed above.
4. Choose *+ Add property*, type `owner` and pick *Owner*. Its value proposes "Payments team": pick it, and
   choose *Add*. *Owner 2* lists both values, joined, with *+ Add a value* under them.

```turtle
@prefix m: <https://example.org/acme/shop/> .
@prefix schema: <https://schema.org/> .
@prefix pay: <https://example.org/acme/shop/payments/property/> .
@prefix ws: <https://example.org/acme/shop/web-shop/property/> .

m:payments schema:additionalProperty pay:e0cc5ae10fc0ba24ee26 .
pay:e0cc5ae10fc0ba24ee26 a schema:PropertyValue ; schema:name "Owner" ; schema:value "Payments team" .
m:web-shop schema:additionalProperty ws:96a96568047c54c4dc5a, ws:68490232dc4c06d8ff10 .
ws:96a96568047c54c4dc5a a schema:PropertyValue ; schema:name "Owner" ; schema:value "Shop team" .
ws:68490232dc4c06d8ff10 a schema:PropertyValue ; schema:name "Owner" ; schema:value "Payments team" .
```

## Analysis tab {#analysis-tab}

*Analysis* lists the element's relationships, each with its direction (→ from it, ← to it), its type and
the element at the other end; both are links that select them. For a relationship, it shows its two ends
first. The count on the tab is the number of relationships.

1. Select "Web shop", and open *Analysis*.
2. It reads → **Realization** "Online ordering", ← **Association** "Shop team", ← **Realization** "Shop
   server", ← **Serving** "Hosting" and ← **Serving** "Card payment".
3. Click "Online ordering": it is selected.

## Appears in views {#appears-in-views}

*Appears in views* lists the views the concept is drawn in (*In no view.* when there are none). Clicking
one opens it with the concept selected, in a catalog its row: its tab is brought forward, or it opens in a new
tab ([Open a view](models-and-views.md#open-a-view)). A middle-click opens it in a new tab behind the tab in use,
which stays open and in use. The concept is selected there when you first open that tab.

1. Select "Customer", and open *Appears in views*.
2. It lists "How the shop serves its customers" and "Who is who". Click "Who is who": the catalog opens in a
   new tab, with the row of "Customer" selected.
3. Middle-click "How the shop serves its customers": a second tab of the diagram opens after the catalog's,
   which stays in use.
4. Open the second tab: "Customer" is selected in the diagram.

## Change type {#change-type}

An element's or a relationship's type changes in place: it keeps its identity, its name, its properties
and its placements.

- In *Element information*, the *Type* field searches every element type of the loaded metamodels by
  name, grouped as in the palette. Types that share a name show their IRIs; *Show IRIs* shows every
  one's, a switch remembered for every such list.
- In *Relationship information*, the *Type* field lists the relationship types the metamodel permits
  between the relationship's two ends, the one proposed first at the top, grouped by their category
  (*Structural Relationship*, *Dependency Relationship*…). It changes a relationship drawn in the open
  view as its line's *Change relationship type…* does, and one selected in the model tree in the model.
  A link stated only as a triple has no *Type* to change: its type is read-only.
- To inspect the current type, click *IRI* beside the field. Its full IRI appears below, a link that
  opens it in a new window; click *IRI* again to hide it. The type stays the same.
- On the canvas, right-click › *Change type…* (an element) or *Change relationship type…* (a line) opens
  a searchable menu of the same.

Relationships the new type does not permit are named before the change, in *Change Web shop to
Application Interface?*: they are kept, and validation flags them until they are changed or deleted.
*Change type* confirms; undo takes it back.

1. Select "Gift wrapping", and in *Type* type "process".
2. Pick **Process**. "Gift wrapping" is now a Process, in the same place, with the same name.
3. Undo, to make it a Service again.
4. In the model tree, under *Relationships*, select the Assignment from "Customer" to "Place order". Its
   *Type* lists what may relate a business actor to a process. Pick **Association**, then undo.
