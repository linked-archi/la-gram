/**
 * Keeps la-gram's window at the model of the room it is in: takes the model when the window joins, and follows what the
 * others in the room change (key design decisions 150 and 151).
 *
 * The room connection has put the model, or the change, in the store before it calls this module. This module writes
 * nothing to the store, because every change to it would reach everybody in the room.
 */

import { declaresMetamodel, type App } from '../app.js';
import type { MountedUi } from '../ui/mount-ui.js';
import type { StoreChange } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { labelOf } from '@linked.archi/kernel/model-manager/model-queries.js';

/** The model of the room that the window is in. */
export interface RoomModel {
  /**
   * Shows the room's model, with the metamodels that it declares. Returns `false`, and leaves the window as it was, if
   * the room has no model resource (`arch:Model`).
   */
  take(): Promise<boolean>;
  /** Shows a change that somebody else made. Without `change`, any part of the model can have changed. */
  follow(change?: StoreChange): void;
}

/**
 * @param say Shows a message to the user (`MountedUi.report`).
 * @param inRoom Returns whether the window is still in the room. Once it is not, no message is shown any more.
 */
export function modelOfRoom(app: App, say: MountedUi['report'], inRoom: () => boolean): RoomModel {
  /** The declared metamodels that a message has named as missing, so that each is named once. */
  const named = new Set<string>();

  const nameMissing = (iris: readonly string[]): void => {
    const missing = iris.filter((iri) => !named.has(iri));
    if (missing.length === 0 || !inRoom()) return;
    for (const iri of missing) named.add(iri);
    const [it, its] = missing.length === 1 ? ['it', 'its'] : ['them', 'their'];
    say(
      `Could not load: ${missing.join(', ')}. The room's model uses ${it}, so ${its} elements are drawn as plain boxes ` +
        `here. If you have ${its} files, upload them in the Metamodels menu.`,
      'warning',
      { sticky: true },
    );
  };

  /** Loads the metamodels that the model declares now, after somebody has changed which. */
  const followMetamodels = async (): Promise<void> => {
    const { changed, missing } = await app.followMetamodels();
    if (changed && inRoom()) {
      const names = app.loadedMetamodels().map((m) => m.info.name || labelOf(app.components.store, m.metamodelIri));
      const now = names.length > 0 ? ` It now uses ${new Intl.ListFormat('en').format(names)}.` : '';
      say(`Somebody in the room changed the model's metamodels.${now}`);
    }
    nameMissing(missing);
  };

  return {
    take: async () => {
      const opened = await app.openRoomModel();
      if (opened) nameMissing(opened.missingMetamodels);
      return opened !== undefined;
    },
    follow: (change) => {
      // Somebody can have moved the model to another namespace, or replaced it. Follow it to its new IRIs before the
      // canvas is drawn again.
      app.session.resync();
      app.components.eventBus.emit('model-changed', { origin: 'remote' });
      if (!change || [...change.added, ...change.removed].some(declaresMetamodel)) void followMetamodels();
    },
  };
}
