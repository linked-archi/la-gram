/**
 * Web / Electron renderer entry point.
 *
 * Bootstraps the application (`createApp()`, which awaits the Oxigraph WASM
 * initialization needed in the browser) and then mounts the UI into an
 * `<app-shell>`. All panel construction and wiring lives in `ui/mount-ui.ts`.
 *
 * ## URL parameters
 *
 * | Parameter    | Meaning                                                        |
 * |--------------|----------------------------------------------------------------|
 * | `metamodel`  | Metamodel IRI(s) to load at startup (repeatable or comma-separated); ArchiMate 4.0 by default |
 * | `assets`     | `bundled-first` (default), `remote-first` or `offline`         |
 * | `model`      | URL of a model file to open at startup                         |
 * | `room`       | Collaboration room to join (see `collab/`)                     |
 * | `ws`         | Collaboration server; by default the deployment's, else `ws://localhost:1234` |
 * | `user`       | Display name shown to collaborators                            |
 * | `rdf`        | `1` to start with the RDF panel open (hidden by default)       |
 * | `base`       | Base new models' namespaces are minted under, `https://example.org/` by default |
 * | `git`        | a repository file's link to open from Git at startup; `off` switches Git storage off for the session (see `modules.ts`) |
 */
// First: a channel's build keeps its browser storage apart (storage-scope.ts), before anything reads it.
import './storage-scope-install.js';
import { createApp } from './app.js';
import { mountUi } from './ui/mount-ui.js';
import { startCollaboration } from './collab/start.js';
import type { AssetMode } from '@linked.archi/kernel/metamodel-manager/asset-sources.js';
import { ModuleSwitchboard, moduleChosen } from './modules.js';
import { loadDeploymentConfig } from './config.js';

async function bootstrap(): Promise<void> {
  const params = new URLSearchParams(window.location.search);
  // The deployment's configuration, beside the page (Req 19): read while the app starts.
  const deployment = loadDeploymentConfig();
  const metamodels = params
    .getAll('metamodel')
    .flatMap((v) => v.split(','))
    .map((v) => v.trim())
    .filter(Boolean);
  const assets = params.get('assets');
  const assetMode: AssetMode | undefined =
    assets === 'offline' || assets === 'remote-first' || assets === 'bundled-first' ? assets : undefined;

  const app = await createApp({
    ...(metamodels.length > 0 ? { metamodels } : {}),
    ...(assetMode ? { assetMode } : {}),
    ...(params.get('base') ? { base: params.get('base') as string } : {}),
    validationDelayMs: 300,
    // Validation starts with the app — unless switched off here, by `?validation=off` or in File › Settings… (Req
    // 6.16): a large model then opens without its copy for validation. The deployment's say comes below.
    validate: moduleChosen('validation', params) !== false,
    // Who changed a concept, when and with which la-gram, recorded as it is edited (Req 9.16).
    recordEdits: true,
  });
  const root = document.getElementById('app') ?? document.body;
  const ui = mountUi(app, root, {
    rdfOpen: params.get('rdf') === '1',
    // Start with the *Annotations* module off if `?annotations=off` or the user's choice saved by File › Settings…
    // says so. A model opened together with the page is then never drawn with its annotations first (Req 3.50). The
    // deployment's configuration is applied further down, once it has been read.
    annotations: moduleChosen('annotations', params) !== false,
  });

  // The metamodels are already in the store; announcing them now — after the
  // panels have subscribed — is what fills the palette. Nothing happens if the
  // assets failed to load, and the app stays usable with an empty palette.
  app.announceLoadedMetamodel();

  const modelUrl = params.get('model');
  if (modelUrl) {
    try {
      const response = await fetch(modelUrl, { headers: { Accept: 'text/turtle' } });
      if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
      const name = modelUrl.split(/[/?#]/).filter(Boolean).pop() ?? 'model.ttl';
      const text = await response.text();
      // Under the loader, as File › Open (Req 11.13).
      await ui.busy(`Opening ${name}…`, async () => ui.layOutOpened(await app.openModel(text, name)));
    } catch (err: unknown) {
      console.error(`[la-gram] Could not open ${modelUrl}`, err);
    }
  }

  // The deployment can name the server of the rooms (Req 19.9), so a room is joined only once its configuration is read.
  const { config, failed, problems } = await deployment;
  const room = params.get('room');
  const collaboration = startCollaboration(app, ui, {
    ...(room ? { room } : {}),
    ...(params.get('ws') ? { serverUrl: params.get('ws') as string } : {}),
    ...(params.get('user') ? { userName: params.get('user') as string } : {}),
    ...(config.rooms ? { deployment: config.rooms } : {}),
  });

  // The configuration's problems are said; one that failed its check fails
  // closed: the modules it governs do not start (Req 19.4).
  // What the Metamodels menu offers by default: the deployment's list, where it gives one (Req 19.8).
  if (config.metamodels) ui.setOfferedMetamodels(config.metamodels.offered);
  for (const problem of problems) {
    console.warn(`[la-gram] ${problem}`);
    ui.report(failed ? `${problem} Git storage is off until it is fixed.` : problem, failed ? 'error' : 'warning');
  }

  // Switchable modules (Req 18.1). A build without one never registers it: the
  // branch is dropped, and with it the module's chunk.
  const modules = new ModuleSwitchboard(params, undefined, undefined, failed ? { git: 'unavailable' } : config.modules);
  if (__LA_GRAM_GIT__) {
    // `?git=<link>` opens that file once, when the module first starts.
    let openAtStart = params.get('git') && params.get('git') !== 'off' ? (params.get('git') as string) : undefined;
    const loadGit = () => import(/* webpackChunkName: "git" */ './git/module.js');
    modules.register({
      id: 'git',
      label: 'Git storage',
      detail: 'open a model from a GitHub or GitLab repository, and save it there as a commit',
      load: loadGit,
      start: async () => {
        const { startGitStorage } = await loadGit();
        const open = openAtStart;
        openAtStart = undefined;
        return startGitStorage(app, ui, {
          config: config.git,
          ...(open ? { open } : {}),
        });
      },
    });
  }
  // *Suggested for ‹type›* (Req 3.24) as a module (Req 3.36), off unless switched on: with it on, every selection asks
  // what to suggest, which on a large model is felt. Its code is the Properties tab's own, so there is nothing to load.
  modules.register({
    id: 'suggestions',
    label: 'Suggested properties',
    defaultOn: false,
    detail: '“Suggested for ‹type›” under the Properties tab: what the type declares and what others of its type have, not filled in yet',
    start: async () => {
      ui.propertyPanel.suggestions = true;
      return {
        stop: () => {
          ui.propertyPanel.suggestions = false;
        },
      };
    },
  });
  ui.propertyPanel.suggestions = modules.enabled('suggestions');
  // The ArchiMate 4 draft's exchange format as a module (AX4-2), listed in File › Settings… and on unless switched off:
  // an ArchiMate 4 model has no other exchange format. It stays a test feature that follows the draft as it changes,
  // so a deployment or a user can switch it off. Its code is the import's and the export's own, so there is nothing
  // to load; switched, the File menu's *Export ArchiMate exchange…* says at once whether the open model can be
  // exported. A deployment that makes it unavailable shows nothing of the draft.
  const showExportProblem = (): void => {
    ui.appToolbar.archimateExportProblem = app.archimateExportProblem() ?? '';
  };
  modules.register({
    id: 'archimate4-exchange',
    label: 'ArchiMate 4 exchange (draft)',
    detail: 'import and export ArchiMate 4 models in the draft ArchiMate 4 exchange format: a test feature, which follows the draft as it changes',
    start: async () => {
      app.setArchimate4Exchange(true);
      showExportProblem();
      return {
        stop: () => {
          app.setArchimate4Exchange(false);
          showExportProblem();
        },
      };
    },
  });
  app.setArchimate4ExchangeOffered(modules.list().some((m) => m.id === 'archimate4-exchange'));
  // As it is switched from the start, not once the modules before it have loaded: a model is open by then.
  app.setArchimate4Exchange(modules.enabled('archimate4-exchange'));
  showExportProblem();
  // Validation as a module (Req 6.16), on unless switched off: off, the model is not validated, and the memory and the
  // time that takes on a large model are spared. Its code is the app's own: it started with the app (above) unless the
  // user had it off, and stops here if the deployment has it off.
  modules.register({
    id: 'validation',
    label: 'Validation',
    detail: 'the model checked against its metamodels’ shapes as it changes; off, a large model opens without the memory and the time that takes',
    start: async () => {
      app.setValidationOn(true);
      return {
        stop: () => app.setValidationOn(false),
      };
    },
  });
  // The *Annotations* module, which is on by default (Req 3.50). While it is off, diagrams are drawn without the
  // annotations and highlights of their model, and the interface offers no action on them. The module has no code of
  // its own to load, because drawing annotations is part of the canvas and the panels. If the deployment makes the
  // module unavailable, the module is never registered, so it stays off and la-gram shows no notice about annotations.
  modules.register({
    id: 'annotations',
    label: 'Annotations',
    detail: 'notes, shapes, lines and highlights drawn over a diagram to present it. When this module is off, diagrams are drawn without their annotations, and the model keeps them.',
    start: async () => {
      ui.setAnnotations(true);
      return {
        stop: () => ui.setAnnotations(false),
      };
    },
  });
  // Tell the interface the module's state before the modules start. Where only the deployment has the module off or
  // unavailable, the interface was mounted with the module on. Without this call, the interface would draw
  // annotations until every module that is on has started, which can take time. The second argument says whether
  // the module is registered, which it is not when the deployment makes it unavailable. The interface shows no
  // notice about a model's annotations before this call, because it does not know until then whether the module is
  // offered.
  const annotationsOffered = modules.list().some((m) => m.id === 'annotations');
  ui.setAnnotations(modules.enabled('annotations'), annotationsOffered);
  ui.setModuleSwitches(
    () => modules.list(),
    (id, on) => modules.set(id, on),
  );
  await modules.startEnabled();
  // A module's panel kept in the arrangement held its place until now; one none has added waits put away (WB-DD-7).
  ui.workbench.modulesStarted();
  // Off by the deployment — `off` with no choice of the user's, or `unavailable` — validation, started with the app,
  // stops.
  if (!modules.isRunning('validation')) app.setValidationOn(false);
  // A user can switch the *Annotations* module off in File › Settings… while `startEnabled()` is still starting the
  // modules registered before *Annotations*. The *Annotations* module has not started at that moment, so the
  // switchboard has no `stop()` of the module to call, and the interface would go on drawing annotations. Apply the
  // module's state again when every module that is on has started (Req 3.50).
  if (!modules.isRunning('annotations')) ui.setAnnotations(false, annotationsOffered);

  // Closing or reloading the window asks first when changes would be lost. In a room, those are the changes of this
  // window that the server has not received or cannot save, because the room keeps every other change (key design
  // decision 157). Outside a room, they are the changes that are not saved to a file.
  window.addEventListener('beforeunload', (event) => {
    if (collaboration.changesAtRisk() ?? app.isDirty()) {
      event.preventDefault();
    }
  });

  // Expose the app instance for debugging in development
  const w = window as unknown as Record<string, unknown>;
  w.__LA_GRAM_APP__ = app;
  w.__LA_GRAM_UI__ = ui;
  w.__LA_GRAM_COLLAB__ = collaboration;
  w.__LA_GRAM_MODULES__ = modules;
}

bootstrap().catch((err) => {
  console.error('Failed to start la-gram:', err);
});
