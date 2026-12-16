// @vitest-environment jsdom
/**
 * What is imported is exported (AX-23): an ArchiMate exchange file imported and exported at once holds what the file
 * holds — its elements, their attributes and their texts, in whatever order (`exchange-content.ts`).
 *
 * What an export does not hold yet is listed here, a file at a time, under what it is that the model does not keep,
 * with what the import says of it (AX-25). A line the export comes to hold fails the test, and so does one it comes
 * to lose: a list shrinks with what is kept and never grows unseen.
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createApp } from '../app.js';
import { exportedDifferentlyMessage, notKeptMessage } from '../import-export/archimate-importer.js';
import { profilesNotImported } from '../import-export/exchange-profiles.js';
import { contentDifference } from '../import-export/__tests__/exchange-content.js';

const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', name), 'utf8');

/** A file imported, and exported at once: the export's text, and what the import said it did not keep, or keeps and exports another way. */
async function importedAndExported(name: string): Promise<{ exported: string; said: string[] }> {
  const app = await createApp({ assetMode: 'offline', validate: false });
  app.setArchimate4Exchange(true);
  const imported = await app.importArchiMate(fixture(name), name);
  const said = [profilesNotImported(imported.profiles), notKeptMessage(imported.notKept), exportedDifferentlyMessage(imported.notKept)].filter(
    (message) => message !== undefined,
  );
  return { exported: app.exportArchiMate().text, said };
}

/** What a model does not keep of a file: the lines only the file has, and those its export has in their place. */
interface NotKept {
  what: string;
  file: string[];
  export?: string[];
}

// Not kept, and said after the import (AX-25). A property's values are kept, each in its language, and an amount with
// its unit (AX-35): `archimate-roundtrip.xml` and `archimate4-roundtrip.xml` come back whole.
const FURTHER_LABELS = 'the labels of a group, a note and a line beyond its first';
const STEREOTYPE = 'a reference to a stereotype';
const UNDEFINED_TYPE = 'a type the file does not define: its property definition is read as text';
const OWN_LABEL = 'the label of an element’s placement, which is drawn with its element’s name';
const UNREAD = 'what the import reads nothing of';
const VIEWPOINT_NAME = 'how a viewpoint’s name is spelt: an export names it as the format lists it';
const DEFINITION_NO_NAME = 'that a definition has no name: an export names it, as the format asks';
const ANY_TYPE = 'that a specialization names no type: it is a class under the type of each concept it is on, which an export names';
const END_OFF = 'that a line’s end is one, where the file gives it off the line’s node: it is kept as a bend';
// Not made of the file's profiles, and said after the import (AX4-12).
const STRUCTURE = 'a structure: an attribute of it is text, and a value of it its fields as one text';
const NO_TYPE = 'a specialization that names no type, and that no concept has';

/** The frame's value in its structure's fields, and its attribute's type, with what an export has: the same in both content files. */
const FRAME_FILE = [
  'model > elements > element#e-bike > properties > property[pd-frame](material=steel, size=54)',
  'model > elements > element#e-bike > properties > property[pd-frame](material=steel, size=54) > value(material=steel, size=54)',
  'model > elements > element#e-bike > properties > property[pd-frame](material=steel, size=54) > value(material=steel, size=54) > field[material] = "steel"',
  'model > elements > element#e-bike > properties > property[pd-frame](material=steel, size=54) > value(material=steel, size=54) > field[size] = "54"',
  'model > propertyDefinitions > propertyDefinition#pd-frame profileDefinitionRef="pr-fleet" type="td-frame"',
];
const FRAME_EXPORT = [
  'model > elements > element#e-bike > properties > property[pd-frame](steel, 54)',
  'model > elements > element#e-bike > properties > property[pd-frame](steel, 54) > value @- = "steel, 54"',
  'model > propertyDefinitions > propertyDefinition#pd-frame profileDefinitionRef="pr-fleet" type="string"',
];

const FILES: Record<string, { said: string[]; notKept: NotKept[] }> = {
  'archimate-roundtrip.xml': { said: [], notKept: [] },
  'archimate4-roundtrip.xml': { said: [], notKept: [] },
  'archimate-content.xml': {
    said: [
      'Not imported: 1 structure (a value of it is kept as text) and 1 specialization that names no type and is assigned to no concept. ' +
        'Kept as a custom property: 1 property whose value is not what its profile takes.',
      'Not kept:\n' +
        '• 2 labels where a group, a note or a line has several (its first is kept)\n' +
        '• 1 label on an element’s placement or a relationship’s line (drawn with its own name)\n' +
        '• 1 name beyond the first in one language (the first is kept)\n' +
        '• the documentation of 1 shape in a view (no place for it)\n' +
        '• the type of 1 property definition, which the file does not define (read as text)\n' +
        '• 1 reference to a stereotype (the format defines none to refer to)\n' +
        '• what the viewpoints the file defines say beyond their names, documentation, purpose and allowed types: ' +
        '1 concern with its stakeholders, 1 description of content and 1 modelling note\n' +
        '• 1 line width of 0 or not a whole number (drawn at the usual width)',
      'Kept, but exported differently:\n' +
        '• the spelling of 1 viewpoint name (written as the format lists it)\n' +
        '• 1 definition with no name (an export names it)\n' +
        '• 1 specialization that names no type (an export names the types of what it is assigned to)\n' +
        '• 1 line end given off what the line joins (kept as a bend)',
    ],
    notKept: [
      {
        what: FURTHER_LABELS,
        file: [
          'model > views > diagrams > view#v-main > connection#c-note > label @nl = "in het seizoen"',
          'model > views > diagrams > view#v-main > node#n-front > label @nl = "Balie"',
        ],
      },
      {
        what: STEREOTYPE,
        file: ['model > elements > element#e-dock stereotypeRef="st-smart" xsi:type="Facility"'],
        export: ['model > elements > element#e-dock xsi:type="Facility"'],
      },
      {
        what: UNDEFINED_TYPE,
        file: ['model > propertyDefinitions > propertyDefinition#pd-odd type="Mileage"'],
        export: ['model > propertyDefinitions > propertyDefinition#pd-odd type="string"'],
      },
      {
        what: STRUCTURE,
        file: [
          ...FRAME_FILE,
          'model > typeDefinitions',
          'model > typeDefinitions > typeDefinition#td-frame',
          'model > typeDefinitions > typeDefinition#td-frame > field[material] > name @en = "Material"',
          'model > typeDefinitions > typeDefinition#td-frame > field[material] type="string"',
          'model > typeDefinitions > typeDefinition#td-frame > field[size] > name @en = "Size"',
          'model > typeDefinitions > typeDefinition#td-frame > field[size] type="number"',
          'model > typeDefinitions > typeDefinition#td-frame > name @en = "Frame"',
        ],
        export: FRAME_EXPORT,
      },
      {
        what: NO_TYPE,
        file: [
          'model > profileDefinitions > profileDefinition#pr-draft > name @en = "Draft"',
          'model > profileDefinitions > profileDefinition#pr-draft specialization="true"',
        ],
      },
      { what: OWN_LABEL, file: ['model > views > diagrams > view#v-main > node#n-book > label @en = "Booking"'] },
      {
        what: VIEWPOINT_NAME,
        file: ['model > views > diagrams > view#v-apps viewpoint="Application Co-operation"'],
        export: ['model > views > diagrams > view#v-apps viewpoint="Application Cooperation"'],
      },
      { what: DEFINITION_NO_NAME, file: [], export: ['model > propertyDefinitions > propertyDefinition#pd-plain > name @- = "pd plain"'] },
      { what: ANY_TYPE, file: [], export: ['model > profileDefinitions > profileDefinition#pr-seasonal > assignableType = "BusinessRole"'] },
      {
        what: END_OFF,
        file: ['model > views > diagrams > view#v-apps > connection#c-read > sourceAttachment x="150" y="47"'],
        export: ['model > views > diagrams > view#v-apps > connection#c-read > bendpoint[1] x="150" y="47"'],
      },
      {
        what: UNREAD,
        file: [
          // The model's version and its metadata in Dublin Core's elements are kept (AX-32), and come back.
          'model > elements > element#e-desk > name @en-gb = "Rental desk"',
          // The folder `org-relations` keeps its identifier (AX-29), and comes back with it.
          'model > views > diagrams > view#v-main > node#n-app > documentation @en = "The app the desk uses."',
          // A line of no width: a look's is 1 or more.
          'model > views > diagrams > view#v-apps > node#n-data-2 > style lineWidth="0"',
          // Of a viewpoint the file defines, its concerns, its content and its modelling notes. The rest of it is
          // kept and comes back (AX-34): its names, its documentation, what it is for and the types it allows, the
          // view that refers to it, and the view of a viewpoint the format lists and ArchiMate 3.2 does not have.
          'model > views > viewpoints > viewpoint#vp-fleet > concern',
          'model > views > viewpoints > viewpoint#vp-fleet > concern > label @en = "Bicycles out of service"',
          'model > views > viewpoints > viewpoint#vp-fleet > concern > stakeholders',
          'model > views > viewpoints > viewpoint#vp-fleet > concern > stakeholders > stakeholder',
          'model > views > viewpoints > viewpoint#vp-fleet > concern > stakeholders > stakeholder > label @en = "Shop owner"',
          'model > views > viewpoints > viewpoint#vp-fleet > modelingNote',
          'model > views > viewpoints > viewpoint#vp-fleet > modelingNote > documentation @en = "One docking station to a view."',
          'model > views > viewpoints > viewpoint#vp-fleet > viewpointContent = "Overview"',
        ],
      },
    ],
  },
  'archimate4-content.xml': {
    said: [
      'Not imported: 1 structure (a value of it is kept as text).',
      'Not kept: 3 labels where a group, a note or a line has several (its first is kept).',
    ],
    notKept: [
      {
        what: FURTHER_LABELS,
        file: [
          'model > views > diagrams > view#v-main > connection#c-note > label @de = "in der Saison"',
          'model > views > diagrams > view#v-main > connection#c-note > label @nl = "in het seizoen"',
          'model > views > diagrams > view#v-main > node#n-front > label @nl = "Balie"',
        ],
      },
      {
        what: STRUCTURE,
        file: [
          ...FRAME_FILE,
          'model > typeDefinitions > typeDefinition#td-frame > field#material > name @en = "Material"',
          'model > typeDefinitions > typeDefinition#td-frame > field#material type="string"',
          'model > typeDefinitions > typeDefinition#td-frame > field#size > name @en = "Size"',
          'model > typeDefinitions > typeDefinition#td-frame > field#size type="number"',
          'model > typeDefinitions > typeDefinition#td-frame > name @en = "Frame"',
          'model > typeDefinitions > typeDefinition#td-frame kind="structure"',
        ],
        export: FRAME_EXPORT,
      },
    ],
  },
};

describe('an ArchiMate exchange file imported and exported at once (AX-23)', () => {
  for (const [name, { said, notKept }] of Object.entries(FILES)) {
    it(`holds what ${name} holds, but for what is not kept of it, which is said where a model can keep it (AX-25)`, async () => {
      const result = await importedAndExported(name);
      expect(contentDifference(fixture(name), result.exported)).toEqual({
        onlyInFile: notKept.flatMap((not) => not.file).sort(),
        onlyInExport: notKept.flatMap((not) => not.export ?? []).sort(),
      });
      expect(result.said).toEqual(said);
    }, 60_000);
  }
});
