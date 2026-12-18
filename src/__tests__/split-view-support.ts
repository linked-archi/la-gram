/**
 * What the views-at-once tests (Req 24) share: the dialogs they answer, an app mounted for a test of its own, and the
 * waits and presses. The tests are in several files, `split-view*.test.ts`, as each file runs in a worker of its own:
 * a worker keeps the apps of one file only.
 */

import { vi } from 'vitest';
import { createApp, type App } from '../app.js';
import { mountUi, type MountedUi } from '../ui/mount-ui.js';
import type { Dialogs } from '../ui/dialogs.js';
import type { DiagramCanvas } from '../ui/canvas/diagram-canvas.js';

export const AM4 = 'https://meta.linked.archi/archimate4/onto#';
const MARKER = 'la-selected-elsewhere';
export const SKOS_PREF_LABEL = 'http://www.w3.org/2004/02/skos/core#prefLabel';

/** The dialogs: nothing answered, and yes to what is confirmed, unless a test answers otherwise. */
export const dialogs: Dialogs = {
  prompt: vi.fn(async () => null),
  form: vi.fn(async () => null),
  confirm: vi.fn(async () => true),
  choose: vi.fn(async () => null),
  info: vi.fn(async () => undefined),
  toast: vi.fn(),
};

/** After the task that changed the model: the other panes are brought up to date then (SV-DD-2). */
export const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
export const press = (element: Element) => element.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
export const marked = (canvas: DiagramCanvas, iri: string, marker = MARKER): boolean => {
  const diagram = canvas.getDiagram() as unknown as { get(name: string): unknown };
  const registry = diagram.get('elementRegistry') as { getAll(): Array<{ businessObject?: { iri?: string } }> };
  const djs = diagram.get('canvas') as { hasMarker(element: unknown, marker: string): boolean };
  const shapes = registry.getAll().filter((e) => e.businessObject?.iri === iri);
  return shapes.length > 0 && shapes.every((s) => djs.hasMarker(s, marker));
};
/** Dockview opens a pressed tab a frame later, a drag of it having had the chance to start. */
export const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/** An app of its own, mounted: for a test that changes which views the model has, or opens another model. */
export const mountedApp = async (): Promise<{ app: App; ui: MountedUi; dispose(): void }> => {
  const own = await createApp({ assetMode: 'offline', validationDelayMs: 0 });
  const root = document.createElement('div');
  document.body.append(root);
  const mounted = mountUi(own, root, { dialogs, pickFile: async () => null, saveFile: () => undefined });
  own.announceLoadedMetamodel();
  return {
    app: own,
    ui: mounted,
    dispose: () => {
      mounted.dispose();
      root.remove();
    },
  };
};
