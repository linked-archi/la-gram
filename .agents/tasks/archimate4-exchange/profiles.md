# Profiles and specializations: a proposal for core

Recorded 2026-12-09, as the maintainer asked. A proposal, not decided: the terms and their namespace are for the
maintainer to choose. Nothing has been changed in meta, the kernel or the converters.

## What ArchiMate 4 says

Chapter 14 of the ArchiMate 4 specification has two customization mechanisms, which are one mechanism:

- **A profile** is a named set of typed attributes, defined apart from the language and assigned to a concept when
  the modeller chooses. An attribute may have a default value. Basic types: string, integer, real, boolean,
  currency, date, URL; complex types: a structure of fields, and a list.
- **A specialization** is a profile whose name is the specialized concept's (*Social Network*, a specialization of
  Collaboration). It is made by assigning that profile to the general concept: the concept keeps its type. It
  inherits all the type's properties and may have attributes of its own. Several specializations may be assigned to
  one concept; the default notation is a UML stereotype, *«Social Network»*, or *«a, b»* for several.

## What the draft exchange format writes

- `<typeDefinitions>`: named types, each a *structure* (fields, each a basic type or another type definition) or an
  *enumeration* (named literals), each name in several languages.
- `<profileDefinitions>`: each profile with its names, documentation, the element or relationship types it may be
  assigned to (`assignableType`, none: any), and `specialization="true"` for a specialization.
- A `propertyDefinition` names the profile it belongs to (`profileDefinitionRef`), and its `type` may name a type
  definition.
- A concept's `<profiles>` lists the profiles assigned to it (`<profile profileDefinitionRef>`).
- A property's `<value>` is text, or, for a structure, its `<field fieldRef>` values.

## What Linked.Archi has now

- Nothing in core for profiles or specializations. `am4:Specialization` is the relationship between two elements,
  not this.
- Tailoring at the ontology level (the ArchiMate 4 guide's *Tailoring and Extending the Language*): an
  organization's class, `rdfs:subClassOf am4:ApplicationComponent`, in its own ontology document. That changes the
  language for every model loaded with it; a profile is defined in, and travels with, one model.
- Custom properties: `schema:PropertyValue` pairs on the concept, `schema:propertyID` the definition's identifier
  (as the converters write them; Req 3.28). A property definition is not a resource of its own, so its
  type is lost.

## Recommendation

1. **A profile is a resource of the model, assigned by a property; the concept keeps its type.** This is the
   specification's own reading (*the specialized concept is modeled by assigning such a profile to the general
   concept*), and it changes nothing for what reads a concept's type: the palette, notation, relationship rules,
   validation, derivation, the converters. Set aside: a profile as a class, the concept typed with it as well — a
   class defined in model data, which the store keeps in the default graph apart from the metamodels' graphs, and
   two types on every specialized concept for every reader to tell apart.

   ```turtle
   ex:profile/social-network a arch:Profile ;            # a specialization: see 2
       skos:prefLabel  "Social Network"@en ;
       arch:profileFor am4:Collaboration .                # assignableType; none: any concept
   ex:element/fans arch:hasProfile ex:profile/social-network .
   ```

2. **A specialization is a kind of profile**: `arch:SpecializationProfile rdfs:subClassOf arch:Profile`, so that a
   query or a shape can tell one by its type. The alternative is a boolean, `arch:isSpecialization`, as the format
   writes it. Named not `arch:Specialization`, beside `am4:Specialization`, the relationship.
3. **Property definitions become resources**, each with its identifier, names, type and the profile it belongs to:
   `arch:PropertyDefinition`, `arch:inProfile`, `arch:valueType` (an XSD datatype for a basic type, or a type
   definition). Values stay `schema:PropertyValue` pairs whose `schema:propertyID` is the definition's identifier, so
   every model converted or imported so far stays as it is.
4. **An enumeration is a SKOS concept scheme**, each literal a concept, as core's enumerated vocabularies are named
   individuals (meta's DD-23). **A structure** is left for later: its value written as text, as the draft allows a
   tool that does not support structures to do.
5. **In core**, not in an ArchiMate ontology: profiles are how UML's stereotypes work too, and the converters and
   la-gram read core the same way for every language.

## For the maintainer to decide

1. A profile as a resource assigned to the concept (recommended), or as a class the concept is also typed with.
2. A specialization as `arch:SpecializationProfile` (recommended) or `arch:isSpecialization true`.
3. The names: `arch:Profile`, `arch:hasProfile`, `arch:profileFor`, `arch:PropertyDefinition`, `arch:inProfile`,
   `arch:valueType`, and whether they go into core or an extension of their own.
4. Whether structures and lists wait (recommended), or come with the rest.

## Then, in order

1. **meta**: the terms in core, a shape (a profile assigned only to a type it is `arch:profileFor`), the guide's
   *Tailoring* part saying when a profile and when a tailored class.
2. **kernel**: the bundled core; reading and assigning profiles (`profilesOf`, the managers), as a kernel release.
3. **la-gram**: the draft's `<typeDefinitions>`, `<profileDefinitions>` and `<profiles>` imported and exported
   (AX4-12 replaced); a concept's profiles in the Properties tab; a specialization's *«name»* on its figure.
4. **converters**: the same, by agreement (cross-repository).
