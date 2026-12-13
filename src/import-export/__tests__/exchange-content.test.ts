// @vitest-environment jsdom
/**
 * What an exchange file holds, as the tests compare an export with the file it was imported from (AX-23): order and
 * spacing aside, the same said another way the same, and every other difference found.
 */

import { describe, it, expect } from 'vitest';
import { contentDifference, exchangeContent } from './exchange-content.js';

const XMLNS = 'http://www.opengroup.org/xsd/archimate/3.0/';
const model = (inner: string, attributes = 'identifier="m"') =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<model xmlns="${XMLNS}" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ${attributes}>${inner}</model>`;
const SAME = { onlyInFile: [], onlyInExport: [] };

describe('what an exchange file holds (AX-23)', () => {
  it('is a line for each element: where it is, its attributes and its text', () => {
    const lines = exchangeContent(
      model(`
  <name xml:lang="en">Shop</name>
  <elements>
    <element identifier="e1" xsi:type="BusinessActor"><name xml:lang="en">Customer</name></element>
  </elements>
  <views><diagrams>
    <view identifier="v1" xsi:type="Diagram">
      <name>Main</name>
      <node identifier="n1" elementRef="e1" xsi:type="Element" x="10" y="20" w="120" h="55"/>
    </view>
  </diagrams></views>`),
    );
    expect(lines).toEqual(
      [
        `model xmlns="${XMLNS}" identifier="m"`,
        'model > name @en = "Shop"',
        'model > elements',
        'model > elements > element#e1 xsi:type="BusinessActor"',
        'model > elements > element#e1 > name @en = "Customer"',
        'model > views',
        'model > views > diagrams',
        'model > views > diagrams > view#v1',
        'model > views > diagrams > view#v1 > name @- = "Main"',
        'model > views > diagrams > view#v1 > node#n1 elementRef="e1" h="55" w="120" x="10" xsi:type="Element" y="20"',
      ].sort(),
    );
  });

  it('places what has no identifier by what it says: a property, a folder, a structure’s field, a bend by its turn', () => {
    const lines = exchangeContent(
      model(`
  <elements>
    <element identifier="e1" xsi:type="Node">
      <properties>
        <property propertyDefinitionRef="pd-tag"><value>b</value><value>a</value></property>
        <property propertyDefinitionRef="pd-size"><value><field fieldRef="unit">cm</field><field fieldRef="value">54</field></value></property>
      </properties>
      <profiles><profile profileDefinitionRef="pr-1"/></profiles>
    </element>
  </elements>
  <organizations>
    <item><label xml:lang="en">Business</label><label xml:lang="de">Geschäft</label><item identifierRef="e1"/></item>
  </organizations>
  <views><diagrams><view identifier="v1" xsi:type="Diagram">
    <connection identifier="c1" xsi:type="Line" source="n1" target="n2"><bendpoint x="1" y="2"/><bendpoint x="3" y="4"/></connection>
  </view></diagrams></views>`),
    );
    const of = (start: string) => lines.filter((line) => line.startsWith(start)).map((line) => line.slice(start.length));
    expect(of('model > elements > element#e1 > ')).toEqual(
      [
        'properties',
        'properties > property[pd-tag](a | b)',
        'properties > property[pd-tag](a | b) > value @- = "a"',
        'properties > property[pd-tag](a | b) > value @- = "b"',
        'properties > property[pd-size](unit=cm, value=54)',
        'properties > property[pd-size](unit=cm, value=54) > value(unit=cm, value=54)',
        'properties > property[pd-size](unit=cm, value=54) > value(unit=cm, value=54) > field[unit] = "cm"',
        'properties > property[pd-size](unit=cm, value=54) > value(unit=cm, value=54) > field[value] = "54"',
        'profiles',
        'profiles > profile[pr-1]',
      ].sort(),
    );
    expect(of('model > organizations > ')).toEqual(
      ['item(Business | Geschäft)', 'item(Business | Geschäft) > label @en = "Business"', 'item(Business | Geschäft) > label @de = "Geschäft"', 'item(Business | Geschäft) > item→e1'].sort(),
    );
    expect(of('model > views > diagrams > view#v1 > connection#c1 > ')).toEqual(['bendpoint[1] x="1" y="2"', 'bendpoint[2] x="3" y="4"']);
  });

  it('says nothing of the order a file lists its elements and attributes in, of its spacing, or of the prefix it gives a namespace', () => {
    const file = model(`
  <name xml:lang="en">Shop</name>
  <name xml:lang="de">Laden</name>
  <elements>
    <element identifier="e1" xsi:type="BusinessActor"><name xml:lang="en">Customer</name></element>
    <element identifier="e2" xsi:type="BusinessRole"><name xml:lang="en">Buyer</name></element>
  </elements>
  <relationships>
    <relationship identifier="r1" source="e1" target="e2" xsi:type="Assignment"/>
  </relationships>`);
    const exported = `<model identifier="m" xmlns:i="http://www.w3.org/2001/XMLSchema-instance" xmlns="${XMLNS}"><relationships><relationship i:type="Assignment" target="e2" source="e1" identifier="r1"></relationship></relationships>
<elements><element i:type="BusinessRole" identifier="e2"><name xml:lang="en">
      Buyer
    </name></element><element i:type="BusinessActor" identifier="e1"><name xml:lang="en">Customer</name></element></elements><name xml:lang="de">Laden</name><name xml:lang="en">Shop</name></model>`;
    expect(contentDifference(file, exported)).toEqual(SAME);
  });

  it('says nothing of the place of a schema, a hint to whoever checks the file', () => {
    const named = (place: string) => model('<name xml:lang="en">Shop</name>', `identifier="m" xsi:schemaLocation="${XMLNS} ${place}"`);
    const file = named('http://www.opengroup.org/xsd/archimate/3.0/archimate3_Diagram.xsd');
    expect(contentDifference(file, named('http://www.opengroup.org/xsd/archimate/3.1/archimate3_Diagram.xsd'))).toEqual(SAME);
    expect(contentDifference(file, model('<name xml:lang="en">Shop</name>'))).toEqual(SAME);
    expect(exchangeContent(file)).toContain(`model xmlns="${XMLNS}" identifier="m"`);
  });

  it('takes the same said another way as the same: a number by its value, a default left out — an opaque colour, a plain font, a diagram’s type among them — a line’s end its bends give', () => {
    const file = model(`
  <elements>
    <element identifier="e1" xsi:type="Node">
      <properties>
        <property propertyDefinitionRef="pd-rent"><value xml:lang="en">450.50</value></property>
        <property propertyDefinitionRef="pd-cost"><value>007</value></property>
        <property propertyDefinitionRef="pd-price"><value><field fieldRef="unit">EUR</field><field fieldRef="value">12.0</field></value></property>
      </properties>
    </element>
    <element identifier="e2" xsi:type="Node"><name xml:lang="en-GB">Colour server</name></element>
  </elements>
  <relationships>
    <relationship identifier="r1" source="e1" target="e2" xsi:type="Association" isDirected="1"/>
    <relationship identifier="r2" source="e1" target="e2" xsi:type="Association" isDirected="false"/>
    <relationship identifier="r3" source="e1" target="e2" xsi:type="Access"/>
  </relationships>
  <propertyDefinitions>
    <propertyDefinition identifier="pd-rent" type="number" profileDefinitionRef="pr-1"><name>Rent</name><defaultValue>1.0</defaultValue></propertyDefinition>
    <propertyDefinition identifier="pd-cost" type="number"><name>Cost</name></propertyDefinition>
    <propertyDefinition identifier="pd-price" type="currency"><name>Price</name></propertyDefinition>
  </propertyDefinitions>
  <profileDefinitions>
    <profileDefinition identifier="pr-1" specialization="1"><name>Leased</name><assignableType>Node</assignableType></profileDefinition>
    <profileDefinition identifier="pr-2" specialization="0"><name>Audited</name></profileDefinition>
  </profileDefinitions>
  <views><diagrams><view identifier="v1">
    <node identifier="n1" elementRef="e1" xsi:type="Element" notation="box" x="0" y="0" w="100" h="50">
      <style><fillColor r="255" g="255" b="181" a="100"/><lineColor r="92" g="92" b="92" a="50"/><font name="Sans" size="9" style="plain"><color r="0" g="0" b="0" a="100"/></font></style>
    </node>
    <node identifier="n2" elementRef="e2" xsi:type="Element" x="300" y="0" w="100" h="50"/>
    <connection identifier="c1" relationshipRef="r1" xsi:type="Relationship" source="n1" target="n2">
      <sourceAttachment x="100" y="25"/>
      <targetAttachment x="300" y="25"/>
    </connection>
  </view></diagrams></views>`);
    const exported = model(`
  <elements>
    <element identifier="e1" xsi:type="Node">
      <properties>
        <property propertyDefinitionRef="pd-rent"><value>450.5</value></property>
        <property propertyDefinitionRef="pd-cost"><value>7</value></property>
        <property propertyDefinitionRef="pd-price"><value><field fieldRef="unit">EUR</field><field fieldRef="value">12</field></value></property>
      </properties>
    </element>
    <element identifier="e2" xsi:type="Node"><name xml:lang="en-gb">Colour server</name></element>
  </elements>
  <relationships>
    <relationship identifier="r1" source="e1" target="e2" xsi:type="Association" isDirected="true"/>
    <relationship identifier="r2" source="e1" target="e2" xsi:type="Association"/>
    <relationship identifier="r3" source="e1" target="e2" xsi:type="Access" accessType="Write"/>
  </relationships>
  <propertyDefinitions>
    <propertyDefinition identifier="pd-rent" type="number" profileDefinitionRef="pr-1"><name>Rent</name><defaultValue>1</defaultValue></propertyDefinition>
    <propertyDefinition identifier="pd-cost" type="number"><name>Cost</name></propertyDefinition>
    <propertyDefinition identifier="pd-price" type="currency"><name>Price</name></propertyDefinition>
  </propertyDefinitions>
  <profileDefinitions>
    <profileDefinition identifier="pr-1" specialization="true"><name>Leased</name><assignableType>Node</assignableType></profileDefinition>
    <profileDefinition identifier="pr-2"><name>Audited</name></profileDefinition>
  </profileDefinitions>
  <views><diagrams><view identifier="v1" xsi:type="Diagram">
    <node identifier="n1" elementRef="e1" xsi:type="Element" x="0" y="0" w="100" h="50">
      <style><fillColor r="255" g="255" b="181"/><lineColor r="92" g="92" b="92" a="50"/><font name="Sans" size="9"><color r="0" g="0" b="0"/></font></style>
    </node>
    <node identifier="n2" elementRef="e2" xsi:type="Element" x="300" y="0" w="100" h="50"/>
    <connection identifier="c1" relationshipRef="r1" xsi:type="Relationship" source="n1" target="n2"/>
  </view></diagrams></views>`);
    expect(contentDifference(file, exported)).toEqual(SAME);
    expect(contentDifference(exported, file)).toEqual(SAME);
    // A colour that is not opaque and a font that is not plain say so.
    expect(exchangeContent(file).filter((line) => / > (?:lineColor|font) [a-z]+=/.test(line))).toEqual([
      'model > views > diagrams > view#v1 > node#n1 > style > font name="Sans" size="9"',
      'model > views > diagrams > view#v1 > node#n1 > style > lineColor a="50" b="92" g="92" r="92"',
    ]);
  });

  it('keeps a number that is text, and a line’s end its bends do not give', () => {
    const file = model(`
  <elements>
    <element identifier="e1" xsi:type="Node">
      <properties><property propertyDefinitionRef="pd-room"><value>007</value></property></properties>
    </element>
    <element identifier="e2" xsi:type="Node"/>
  </elements>
  <propertyDefinitions><propertyDefinition identifier="pd-room" type="string"><name>Room</name></propertyDefinition></propertyDefinitions>
  <views><diagrams><view identifier="v1" xsi:type="Diagram">
    <node identifier="n1" elementRef="e1" xsi:type="Element" x="0" y="0" w="100" h="50"/>
    <node identifier="n2" elementRef="e2" xsi:type="Element" x="300" y="0" w="100" h="50"/>
    <connection identifier="c1" xsi:type="Line" source="n1" target="n2"><sourceAttachment x="100" y="10"/></connection>
  </view></diagrams></views>`);
    const exported = file.replace('<value>007</value>', '<value>7</value>').replace('<sourceAttachment x="100" y="10"/>', '');
    expect(contentDifference(file, exported)).toEqual({
      onlyInFile: [
        'model > elements > element#e1 > properties > property[pd-room](007)',
        'model > elements > element#e1 > properties > property[pd-room](007) > value @- = "007"',
        'model > views > diagrams > view#v1 > connection#c1 > sourceAttachment x="100" y="10"',
      ],
      onlyInExport: [
        'model > elements > element#e1 > properties > property[pd-room](7)',
        'model > elements > element#e1 > properties > property[pd-room](7) > value @- = "7"',
      ],
    });
  });

  it('takes a text that names no language as the export’s in the model’s language, and a language lost as a difference', () => {
    const plain = model('<name xml:lang="de">Laden</name><elements><element identifier="e1" xsi:type="Node"><name>Server</name></element></elements>');
    const tagged = plain.replace('<name>Server</name>', '<name xml:lang="de">Server</name>');
    expect(contentDifference(plain, tagged)).toEqual(SAME);
    // The other way round a language was lost; and a language that is not the model's was never the file's.
    expect(contentDifference(tagged, plain)).toEqual({
      onlyInFile: ['model > elements > element#e1 > name @de = "Server"'],
      onlyInExport: ['model > elements > element#e1 > name @- = "Server"'],
    });
    expect(contentDifference(plain, plain.replace('<name>Server</name>', '<name xml:lang="en">Server</name>'))).toEqual({
      onlyInFile: ['model > elements > element#e1 > name @- = "Server"'],
      onlyInExport: ['model > elements > element#e1 > name @en = "Server"'],
    });
    // With no name in a language, the model's is English.
    const unnamed = model('<elements><element identifier="e1" xsi:type="Node"><name>Server</name></element></elements>');
    expect(contentDifference(unnamed, unnamed.replace('<name>Server</name>', '<name xml:lang="en">Server</name>'))).toEqual(SAME);
  });

  it('takes a text that says nothing for none, as a file writes what has no name, no documentation or no value', () => {
    const file = model(`
  <elements>
    <element identifier="e1" xsi:type="Node">
      <name xml:lang="en"></name>
      <documentation xml:lang="en">  </documentation>
      <properties><property propertyDefinitionRef="pd-1"><value xml:lang="en"/></property></properties>
    </element>
  </elements>
  <propertyDefinitions><propertyDefinition identifier="pd-1" type="string"><name>Owner</name><defaultValue/></propertyDefinition></propertyDefinitions>`);
    const without = model(`
  <elements>
    <element identifier="e1" xsi:type="Node"><properties><property propertyDefinitionRef="pd-1"><value></value></property></properties></element>
  </elements>
  <propertyDefinitions><propertyDefinition identifier="pd-1" type="string"><name>Owner</name></propertyDefinition></propertyDefinitions>`);
    expect(contentDifference(file, without)).toEqual(SAME);
    expect(exchangeContent(file).filter((line) => line.includes('element#e1'))).toEqual([
      'model > elements > element#e1 > properties',
      'model > elements > element#e1 > properties > property[pd-1]()',
      'model > elements > element#e1 xsi:type="Node"',
    ]);
    // A text is one that says something.
    expect(contentDifference(file, file.replace('<name xml:lang="en"></name>', '<name xml:lang="en">Server</name>'))).toEqual({
      onlyInFile: [],
      onlyInExport: ['model > elements > element#e1 > name @en = "Server"'],
    });
  });

  it('takes the language of a typed value of a profile’s attribute as none, and that of a text as content', () => {
    const file = model(`
  <elements>
    <element identifier="e1" xsi:type="Node">
      <properties>
        <property propertyDefinitionRef="pd-end"><value xml:lang="en">2027-06-30</value></property>
        <property propertyDefinitionRef="pd-level"><value xml:lang="en">high</value></property>
        <property propertyDefinitionRef="pd-note"><value xml:lang="en">Soon</value></property>
        <property propertyDefinitionRef="pd-day"><value xml:lang="en">2027-07-01</value></property>
      </properties>
    </element>
  </elements>
  <propertyDefinitions>
    <propertyDefinition identifier="pd-end" type="date" profileDefinitionRef="pr-1"><name>End</name></propertyDefinition>
    <propertyDefinition identifier="pd-level" type="td-level" profileDefinitionRef="pr-1"><name>Level</name></propertyDefinition>
    <propertyDefinition identifier="pd-note" type="string" profileDefinitionRef="pr-1"><name>Note</name></propertyDefinition>
    <propertyDefinition identifier="pd-day" type="date"><name>Day</name></propertyDefinition>
  </propertyDefinitions>
  <typeDefinitions>
    <typeDefinition identifier="td-level" kind="enumeration"><name>Level</name><literal identifier="high"><name>High</name></literal></typeDefinition>
  </typeDefinitions>
  <profileDefinitions><profileDefinition identifier="pr-1"><name>Leased</name></profileDefinition></profileDefinitions>`);
    const exported = file.replaceAll(' xml:lang="en"', '');
    expect(contentDifference(file, exported)).toEqual({
      onlyInFile: [
        // A date of no profile is a custom property, text as any other.
        'model > elements > element#e1 > properties > property[pd-day](2027-07-01) > value @en = "2027-07-01"',
        'model > elements > element#e1 > properties > property[pd-note](Soon) > value @en = "Soon"',
      ],
      onlyInExport: [
        'model > elements > element#e1 > properties > property[pd-day](2027-07-01) > value @- = "2027-07-01"',
        'model > elements > element#e1 > properties > property[pd-note](Soon) > value @- = "Soon"',
      ],
    });
  });

  it('finds what a file has and its export has not, and the other way: an element, an attribute, a text, a bend’s turn, one of two alike', () => {
    const file = model(`
  <elements>
    <element identifier="e1" xsi:type="Node">
      <name xml:lang="en">Server</name>
      <properties>
        <property propertyDefinitionRef="pd-tag"><value>blue</value></property>
        <property propertyDefinitionRef="pd-tag"><value>blue</value></property>
      </properties>
    </element>
    <element identifier="e2" xsi:type="Device"><name xml:lang="en">Scanner</name></element>
  </elements>
  <views><diagrams><view identifier="v1" xsi:type="Diagram" viewpoint="Layered">
    <node identifier="n1" elementRef="e1" xsi:type="Element" x="0" y="0" w="100" h="50"/>
    <node identifier="n2" elementRef="e2" xsi:type="Element" x="300" y="200" w="100" h="50"/>
    <connection identifier="c1" xsi:type="Line" source="n1" target="n2"><bendpoint x="50" y="225"/><bendpoint x="60" y="230"/></connection>
  </view></diagrams></views>`);
    const exported = model(`
  <elements>
    <element identifier="e1" xsi:type="Node">
      <name xml:lang="en">Servers</name>
      <properties>
        <property propertyDefinitionRef="pd-tag"><value>blue</value></property>
      </properties>
    </element>
  </elements>
  <views><diagrams><view identifier="v1" xsi:type="Diagram">
    <node identifier="n1" elementRef="e1" xsi:type="Element" x="0" y="0" w="100" h="50"/>
    <node identifier="n2" elementRef="e2" xsi:type="Element" x="300" y="200" w="100" h="50"/>
    <connection identifier="c1" xsi:type="Line" source="n1" target="n2"><bendpoint x="60" y="230"/><bendpoint x="50" y="225"/></connection>
  </view></diagrams></views>`);
    const view = 'model > views > diagrams > view#v1';
    expect(contentDifference(file, exported)).toEqual({
      onlyInFile: [
        'model > elements > element#e1 > name @en = "Server"',
        'model > elements > element#e1 > properties > property[pd-tag](blue)',
        'model > elements > element#e1 > properties > property[pd-tag](blue) > value @- = "blue"',
        'model > elements > element#e2 xsi:type="Device"',
        'model > elements > element#e2 > name @en = "Scanner"',
        `${view} viewpoint="Layered"`,
        `${view} > connection#c1 > bendpoint[1] x="50" y="225"`,
        `${view} > connection#c1 > bendpoint[2] x="60" y="230"`,
      ].sort(),
      onlyInExport: [
        'model > elements > element#e1 > name @en = "Servers"',
        view,
        `${view} > connection#c1 > bendpoint[1] x="60" y="230"`,
        `${view} > connection#c1 > bendpoint[2] x="50" y="225"`,
      ].sort(),
    });
  });

  it('reads no file that is not well-formed', () => {
    expect(() => exchangeContent('<model><name></model>')).toThrow('Not well-formed XML');
  });
});
