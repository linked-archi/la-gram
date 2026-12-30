/**
 * The import of a CSV file into a catalog (Req 12.9). The person chooses a file, and la-gram shows what would change in
 * the model. Nothing changes before the person presses *Import*.
 */

import { readCsvFile } from '../csv/csv-text.js';
import type { ImportTarget } from '../csv/import-model.js';
import { planImport, type ImportPlan } from '../csv/import-plan.js';
import type { Dialogs } from './dialogs.js';
import { changesAnything, importedMessage, planSummary } from './panels/csv-review.js';

/** A file that a person has chosen. */
export interface PickedFile {
  name: string;
  /** The file's text, read as UTF-8. */
  text: string;
  /** The file as it is saved, for a file that can have another encoding. */
  bytes?: Uint8Array;
}

/** What the import needs of the rest of la-gram. */
export interface CsvImportHost {
  dialogs: Pick<Dialogs, 'form'>;
  /** The name of the catalog. */
  catalogName: string;
  /** Aborted when the catalog is deleted. The review is closed then. */
  deleted: AbortSignal;
  /** Asks for a file of one of these types. Returns `null` if the person cancels. */
  pickFile(accept: string): Promise<PickedFile | null>;
  /** Does some work, and shows the message until it is done. */
  busy<T>(message: string, work: () => T): Promise<T>;
  /** Returns the catalog, to read it and the model as they are now. */
  target(): ImportTarget;
  /** Makes all the changes of a plan in the model, as one step to undo. */
  carryOut(plan: ImportPlan): void;
  /** Tells the person how the import ended. */
  report(message: string, level: 'info' | 'warning'): void;
}

/**
 * Imports a CSV file into a catalog. Throws an error if the file cannot be read. The error's message is written for the
 * person who chose the file.
 */
export async function importCsv(host: CsvImportHost): Promise<void> {
  const { catalogName, deleted } = host;
  const picked = await host.pickFile('.csv,.tsv,.txt');
  if (!picked) return;
  const { name } = picked;
  const read = await host.busy(`Reading ${name}…`, () => {
    const file = readCsvFile(name, picked.bytes ?? new TextEncoder().encode(picked.text));
    return { file, plan: planImport(file, host.target()) };
  });

  const { file } = read;
  let { plan } = read;
  let message = `${name} was compared with the model.${changesAnything(plan) ? ' Nothing changes before you press Import.' : ''}`;
  while (await isAccepted(host, plan, message)) {
    const reviewed = JSON.stringify(plan);
    const isImported = await host.busy(`Importing ${name}…`, () => {
      if (deleted.aborted) return false;
      // In a room, somebody else can have changed the model while the review was open. Only what was reviewed is imported.
      plan = planImport(file, host.target());
      if (JSON.stringify(plan) !== reviewed) return false;
      host.carryOut(plan);
      return true;
    });
    if (isImported) {
      host.report(importedMessage(name, plan), 'info');
      return;
    }
    message = `The model has changed since ${name} was compared with it, so nothing was imported yet. This is the new comparison.`;
  }
  if (deleted.aborted) host.report(`${name} was not imported, because the catalog “${catalogName}” has been deleted.`, 'warning');
}

/** Shows the review of a plan. Returns whether the person presses *Import*, which is offered only if something changes. */
async function isAccepted({ dialogs, catalogName, deleted }: CsvImportHost, plan: ImportPlan, message: string): Promise<boolean> {
  const values = await dialogs.form(
    `Import CSV into “${catalogName}”`,
    [
      {
        name: 'review',
        label: 'Review',
        type: 'custom',
        value: planSummary(plan).join('\n'),
        element: () => Object.assign(document.createElement('csv-review'), { plan }),
      },
    ],
    { message, confirmLabel: changesAnything(plan) ? 'Import' : null, className: 'la-dialog-review', signal: deleted },
  );
  return values !== null;
}
