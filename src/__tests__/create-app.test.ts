/**
 * Tests for `createApp()` — the real bootstrap, no stubs.
 *
 * Two things matter here and nowhere else:
 * 1. Startup actually loads the bundled metamodel, so the palette has content.
 * 2. Startup survives an unreadable asset bundle. A rejected `createApp()` in the
 *    browser means a blank screen; an empty palette is recoverable.
 */

import { describe, it, expect, afterEach, vi } from 'vitest';
import { DataFactory } from 'n3';
import { createApp, slowValidationNote } from '../app.js';
import { configureAssetRoot } from '@linked.archi/kernel/metamodel-manager/bundled-assets.js';

describe('createApp', () => {
  afterEach(() => {
    configureAssetRoot(null);
    vi.restoreAllMocks();
  });

  it('loads the bundled ArchiMate 4.0 metamodel at startup', async () => {
    const app = await createApp();

    expect(app.loadedMetamodel).not.toBeNull();
    expect(app.loadedMetamodel?.metamodelIri).toBe(
      'https://meta.linked.archi/archimate4/metamodel#ArchiMate4',
    );

    // The palette is real, not a placeholder.
    const palette = app.components.paletteGenerator.generatePalette(
      app.loadedMetamodel!.metamodelIri,
    );
    expect(palette.elementGroups.flatMap((g) => g.elements).length).toBeGreaterThan(0);
    expect(palette.elementGroups.length).toBeGreaterThan(1);
    expect(palette.relationshipTypes.length).toBeGreaterThan(0);
  });

  it('reads which properties take one value from the loaded metamodels, not from the model', async () => {
    const app = await createApp();
    const VIS = 'https://meta.linked.archi/core-vis#';
    const ARCH = 'https://meta.linked.archi/core#';
    const EX = 'https://example.org/vocab#';
    const component = () => ['https://meta.linked.archi/archimate4/onto#ApplicationComponent'];
    // A model claiming a property functional is not a rule.
    app.components.store.addQuads([
      DataFactory.quad(
        DataFactory.namedNode(`${EX}colour`),
        DataFactory.namedNode('http://www.w3.org/1999/02/22-rdf-syntax-ns#type'),
        DataFactory.namedNode('http://www.w3.org/2002/07/owl#FunctionalProperty'),
      ) as never,
    ]);
    const rules = app.singleValued();
    expect(rules.limitOf(`${VIS}fillColor`, component)).toBe('one');
    expect(rules.limitOf(`${ARCH}inModel`, component)).toBe('one');
    expect(rules.limitOf(`${ARCH}inView`, component)).toBeUndefined();
    expect(rules.limitOf(`${EX}colour`, component)).toBeUndefined();
    // Kept until the metamodels change.
    expect(app.singleValued()).toBe(rules);
    await app.loadMetamodel('https://meta.linked.archi/basic/metamodel#Basic');
    expect(app.singleValued()).not.toBe(rules);
  });

  it('opening a model that declares a metamodel not loaded yet leaves nothing of the model before it in the file it saves', async () => {
    const app = await createApp({ assetMode: 'offline', validationDelayMs: 1e9 });
    const before = app.session.modelIri!;
    await app.openModel(
      `@prefix arch: <https://meta.linked.archi/core#> .
<https://example.org/m/model> a arch:Model ; arch:modelConformsToMetamodel <https://meta.linked.archi/archimate3/metamodel#ArchiMate3.2> .
`,
      'old.ttl',
    );
    // Loading ArchiMate 3.2 for it once wrote "the model before conforms to 3.2 and 4.0" among its triples.
    const saved = app.saveModel('turtle').text;
    expect(saved).not.toContain(before.slice(0, before.lastIndexOf('/')));
    expect(app.session.metamodelIris()).toEqual(['https://meta.linked.archi/archimate3/metamodel#ArchiMate3.2']);
  }, 60_000);

  it('opening a model loads the metamodels it declares and unloads the others; declaring none keeps them (Req 9.17)', async () => {
    const AM3 = 'https://meta.linked.archi/archimate3/metamodel#ArchiMate3.2';
    const AM4 = 'https://meta.linked.archi/archimate4/metamodel#ArchiMate4';
    const model = (n: number, metamodels: string[]) =>
      `@prefix arch: <https://meta.linked.archi/core#> .
<https://example.org/m${n}/model> a arch:Model${metamodels.map((m) => ` ; arch:modelConformsToMetamodel <${m}>`).join('')} .
`;
    const app = await createApp({ assetMode: 'offline', validationDelayMs: 1e9 });
    const loaded = () => app.loadedMetamodels().map((m) => m.metamodelIri).sort();
    expect(loaded()).toEqual([AM4]);
    const am4Ontology = app.loadedMetamodels()[0]!.graphsByRole.ontology ?? [];
    expect(am4Ontology.length).toBeGreaterThan(0);
    const inGraph = (graph: string) => app.components.store.getQuads(null, null, null, DataFactory.namedNode(graph) as never).length;
    const announced: Array<string | undefined> = [];
    app.components.eventBus.on('metamodel-loaded', (e) => announced.push(e.detail?.metamodelIri as string | undefined));

    // An ArchiMate 3.2 model, opened with 4.0 loaded: 3.2 alone, 4.0's documents gone, announced once.
    const opened = await app.openModel(model(1, [AM3]), 'three.ttl');
    expect(opened.missingMetamodels).toEqual([]);
    expect(loaded()).toEqual([AM3]);
    for (const graph of am4Ontology) expect(inGraph(graph)).toBe(0);
    expect(announced).toEqual([AM3]);

    // Both declared: both. None declared: what is loaded stays.
    await app.openModel(model(2, [AM3, AM4]), 'both.ttl');
    expect(loaded()).toEqual([AM3, AM4].sort());
    await app.openModel(model(3, []), 'none.ttl');
    expect(loaded()).toEqual([AM3, AM4].sort());

    // Only 4.0, loaded already: 3.2 unloaded, nothing to load — announced once, by what remains.
    announced.length = 0;
    await app.openModel(model(4, [AM4]), 'four.ttl');
    expect(loaded()).toEqual([AM4]);
    expect(announced).toEqual([AM4]);
    expect(app.session.metamodelIris()).toEqual([AM4]);
  }, 120_000);

  it('a viewpoint chosen for a view without one: validated at once, its warning gone (Req 6.3)', async () => {
    const app = await createApp({ assetMode: 'offline', validationDelayMs: 0, validation: 'inline' });
    const { viewIri } = app.newModel('Viewpoints');
    let latest: Array<{ focusNode: { value: string }; message: string }> = [];
    app.components.eventBus.on('validation-updated', (e) => {
      latest = (e.detail?.results ?? []) as typeof latest;
    });
    const noViewpoint = () => latest.filter((r) => r.focusNode.value === viewIri && /viewConformsToViewpoint/.test(r.message));
    app.scheduleValidation();
    await Promise.resolve();
    expect(noViewpoint()).toHaveLength(1);
    // As the toolbar's Viewpoint does: no element edited, no event of validation's own.
    app.session.setViewpoint(viewIri, app.components.viewpointManager.getViewpoints()[0].iri);
    await Promise.resolve();
    expect(noViewpoint()).toEqual([]);
  }, 60_000);

  it('changes made together are validated once, at once (Req 6.3)', async () => {
    const app = await createApp({ assetMode: 'offline', validationDelayMs: 0, validation: 'inline' });
    const { viewIri } = app.newModel('Together');
    await Promise.resolve();
    let validations = 0;
    app.components.eventBus.on('validation-updated', () => validations++);
    // Changes that announce no event: only the store tells of them.
    const viewpoints = app.components.viewpointManager.getViewpoints();
    for (const viewpoint of viewpoints.slice(0, 5)) app.session.setViewpoint(viewIri, viewpoint.iri);
    expect(validations).toBe(0);
    await Promise.resolve();
    expect(validations).toBe(1);
  }, 60_000);

  it('validation off: nothing validated, nothing due; on, the model as it is then; off again, the service gone (Req 6.16)', async () => {
    const app = await createApp({ assetMode: 'offline', validationDelayMs: 0, validation: 'inline', validate: false });
    expect([app.validationOn, app.validation]).toEqual([false, null]);
    const { viewIri } = app.newModel('Off');
    const events: string[] = [];
    let latest: Array<{ focusNode: { value: string }; message: string }> = [];
    app.components.eventBus.on('validation-updated', (e) => {
      events.push('updated');
      latest = (e.detail?.results ?? []) as typeof latest;
    });
    app.components.eventBus.on('validation-switched', (e) => events.push(`switched ${String(e.detail?.on)}`));
    app.scheduleValidation();
    await app.runValidation();
    await Promise.resolve();
    expect([events, app.validationPending()]).toEqual([[], false]);

    // On: given the model as it is — a view without a viewpoint, made while off — and validated.
    app.setValidationOn(true);
    expect(events).toEqual(['switched true', 'updated']);
    const noViewpoint = () => latest.filter((r) => r.focusNode.value === viewIri && /viewConformsToViewpoint/.test(r.message));
    expect(noViewpoint()).toHaveLength(1);

    // Off again: the service disposed of, the findings gone, and an edit validated no more.
    const dispose = vi.spyOn(app.validation!, 'dispose');
    app.setValidationOn(false);
    expect(dispose).toHaveBeenCalledOnce();
    expect([app.validation, events.slice(2), latest]).toEqual([null, ['switched false', 'updated'], []]);
    app.session.setViewpoint(viewIri, app.components.viewpointManager.getViewpoints()[0].iri);
    await Promise.resolve();
    expect(events).toHaveLength(4);
    // Switching to what it is already says nothing.
    app.setValidationOn(false);
    expect(events).toHaveLength(4);
  }, 60_000);

  it('a model past the limit is held as it opens, none of it given to validation; validated anyway until another opens (Req 6.17)', async () => {
    const app = await createApp({ assetMode: 'offline', validationDelayMs: 0, validation: 'inline' });
    const M = 'https://example.org/large/';
    const model = (name: string, n: number) => `@prefix arch: <https://meta.linked.archi/core#> .
@prefix am4: <https://meta.linked.archi/archimate4/onto#> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .
<${M}${name}> a arch:Model ; skos:prefLabel "${name}"@en ; arch:modelConformsToMetamodel <https://meta.linked.archi/archimate4/metamodel#ArchiMate4> .
${Array.from({ length: n }, (_, i) => `<${M}${name}/e${i}> a am4:BusinessActor ; skos:prefLabel "Actor ${i}"@en ; arch:inModel <${M}${name}> .`).join('\n')}
`;
    const events: string[] = [];
    app.components.eventBus.on('validation-switched', (e) => events.push(`switched ${String(e.detail?.on)} ${String(e.detail?.why ?? '')}`.trim()));
    app.setValidationLimit(100);
    expect(app.validationLimitSet).toBe(100);
    const first = app.validation!;
    const apply = vi.spyOn(first, 'apply');
    const dispose = vi.spyOn(first, 'dispose');

    await app.openModel(model('one', 60), 'one.ttl');
    const held = app.validationHeld;
    expect(held).toMatchObject({ why: 'size', limit: 100 });
    expect((held as { triples: number }).triples).toBeGreaterThan(100);
    expect([app.validationOn, app.validationPending(), dispose.mock.calls.length]).toEqual([false, false, 1]);
    // Not a quad of the large model was given to validation. Held as the file was read, said again as the model was
    // adopted, with its size then.
    expect(apply.mock.calls.every(([added]) => added.length < 100)).toBe(true);
    expect([...new Set(events)]).toEqual(['switched false size']);

    // Validated anyway: on, and still after an edit.
    let latest: unknown[] | undefined;
    app.components.eventBus.on('validation-updated', (e) => {
      latest = e.detail?.results as unknown[];
    });
    app.validateAnyway();
    expect([app.validationOn, app.validationHeld, events.at(-1)]).toEqual([true, null, 'switched true']);
    expect(latest).toBeDefined();
    app.components.elementManager.createElement('https://meta.linked.archi/archimate4/onto#BusinessActor', app.session.modelIri!);
    await Promise.resolve();
    expect(app.validationOn).toBe(true);

    // Another model past it: held again. A small one: validated by itself. No limit: any size.
    await app.openModel(model('two', 60), 'two.ttl');
    expect([app.validationOn, app.validationHeld?.why]).toEqual([false, 'size']);
    app.newModel('Small');
    expect([app.validationOn, app.validationHeld]).toEqual([true, null]);
    await app.openModel(model('three', 60), 'three.ttl');
    expect(app.validationOn).toBe(false);
    app.setValidationLimit(undefined);
    expect([app.validationOn, app.validationLimitSet]).toEqual([true, undefined]);
    // Switched off, the module wins: said as off, not as the size.
    app.setValidationLimit(100);
    app.setValidationOn(false);
    expect(app.validationHeld).toEqual({ why: 'off' });
    app.setValidationOn(true);
    expect(app.validationHeld?.why).toBe('size');
  }, 60_000);

  it('switched off while a validation is due: nothing is due any more (Req 6.16)', async () => {
    const app = await createApp({ assetMode: 'offline', validationDelayMs: 1e9, validation: 'inline' });
    app.newModel('Due');
    app.scheduleValidation();
    expect(app.validationPending()).toBe(true);
    app.setValidationOn(false);
    expect(app.validationPending()).toBe(false);
    app.scheduleValidation();
    expect(app.validationPending()).toBe(false);
  }, 60_000);

  it('emits metamodel-loaded once the UI has had a chance to subscribe', async () => {
    const app = await createApp();

    const seen: string[] = [];
    app.components.eventBus.on('metamodel-loaded', (e) => {
      seen.push(e.detail?.metamodelIri as string);
    });

    expect(app.announceLoadedMetamodel()).toBe(true);
    expect(seen).toEqual(['https://meta.linked.archi/archimate4/metamodel#ArchiMate4']);
  });

  it('still starts with an empty palette when the assets cannot be read', async () => {
    // Point asset resolution at a directory that has no `assets/` in it.
    configureAssetRoot('/nonexistent-la-gram-asset-root');
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});

    const app = await createApp();

    expect(app.loadedMetamodel).toBeNull();
    expect(app.announceLoadedMetamodel()).toBe(false);
    expect(errors).toHaveBeenCalled();

    const palette = app.components.paletteGenerator.generatePalette();
    expect(palette.elementGroups).toEqual([]);
    expect(palette.relationshipTypes).toEqual([]);
  });
});

describe('a slow validation, told in the console', () => {
  it('by part, the SPARQL-based rules and the references among them; a quick one not at all', () => {
    expect(slowValidationNote({ shacl: 10611, tables: 142, sparql: 5339, references: 214, nodes: 'all' })).toBe(
      '[app] Validated the whole model in the worker in 16306 ms: SHACL 10611 ms, tables 142 ms, SPARQL-based rules 5339 ms, references 214 ms',
    );
    // The rules alone can make it slow.
    expect(slowValidationNote({ shacl: 2, tables: 0, sparql: 1532, references: 0, nodes: 9 })).toBe(
      '[app] Validated 9 nodes in the worker in 1534 ms: SHACL 2 ms, tables 0 ms, SPARQL-based rules 1532 ms, references 0 ms',
    );
    expect(slowValidationNote({ shacl: 7, tables: 0, sparql: 134, references: 0, nodes: 11 })).toBeUndefined();
    expect(slowValidationNote({ shacl: 900, tables: 50, nodes: 'all' })).toBeUndefined();
  });

  it('names the rules that took half a second or more, slowest first (the kernel\'s KD-30)', () => {
    const slowRules = [
      { shape: 'https://meta.linked.archi/core-vis-shapes#NestedNodeShape', ms: 110901 },
      { shape: 'https://meta.linked.archi/archimate3/principle-shapes#SinglePointOfFailureShape', ms: 2800 },
    ];
    expect(slowValidationNote({ shacl: 9030, tables: 131, sparql: 113701, references: 284, nodes: 'all', slowRules })).toBe(
      '[app] Validated the whole model in the worker in 123146 ms: SHACL 9030 ms, tables 131 ms, SPARQL-based rules 113701 ms, ' +
        'references 284 ms; slowest: NestedNodeShape 110901 ms, SinglePointOfFailureShape 2800 ms',
    );
  });
});
