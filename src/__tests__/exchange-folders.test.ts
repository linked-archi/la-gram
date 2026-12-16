// @vitest-environment jsdom
/**
 * An ArchiMate exchange file's folders, imported by *File › Import ArchiMate exchange…* and converted by
 * archimate2linkedarchi: the same folders either way (AX-9–AX-11). `archimate-folders.trig` is the converter's output
 * for `archimate-folders.xml` (`--base https://example.org/la/ --model-id folders`), by the converters' 1.5.0 in the
 * making, at commit 0036b54, which keeps a folder with no name (AX-37) and reads what an item that names something
 * lists as listed beside it (AX-9).
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createApp } from '../app.js';
import { readModelContents } from '@linked.archi/kernel/model-manager/model-queries.js';
import { buildModelTree, type TreeNode } from '../ui/panels/model-explorer.js';
import { withUntitledFolders } from '../import-export/untitled-folders.js';

const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', 'converters', name), 'utf8');

/** Labels, nested: a row with children as `[label, children]`. */
const outline = (nodes: TreeNode[]): unknown[] => nodes.map((n) => (n.children.length > 0 ? [n.label, outline(n.children)] : n.label));

/** The tree as la-gram shows it: a folder with no name as *Untitled* (AX-37). */
const tree = (app: Awaited<ReturnType<typeof createApp>>) => {
  const { store } = app.components;
  const contents = withUntitledFolders(store, readModelContents(store, app.components.viewManager.getViews()));
  return outline(buildModelTree(contents, undefined, new Set(), 'folders')[0]!.children);
};

describe('an exchange file imported, and the same file converted', () => {
  it('shows the same folders in the model tree (AX-11)', async () => {
    const imported = await createApp();
    const report = await imported.importArchiMate(fixture('archimate-folders.xml'), 'archimate-folders.xml');
    expect(report.folderCount).toBe(17);
    const converted = await createApp();
    await converted.openModel(fixture('archimate-folders.trig'), 'archimate-folders.trig');

    // Each folder under the group of what it holds, nested, by name; *Views* is the group itself. A concept two
    // folders list is in both, as the file has it. The folder with no name is *Untitled*. What the item that names
    // the cluster lists is beside it in *Technology & Physical* — the rack server, the hypervisor under that, and
    // a folder — and what the item at the top lists is in no folder, as that one is there: under its type.
    const folders = [
      ['Views', [['Detail views', ['Payments']], 'Overview']],
      [
        'Elements',
        [
          ['Application', ['Order', 'Payment Gateway']],
          ['Business', [['Actors & Roles', ['Buyer', 'Customer']], 'Empty', ['Processes', [['Checkout (2026)', ['Checkout']]]], 'Payment']],
          ['Motivation', ['Grow sales']],
          ['Other', [['Misc', ['Grow sales', 'Order']]]],
          ['Technology & Physical', [['Under an item', ['Machine image']], 'Cluster', 'Hypervisor', 'Rack server']],
          ['Untitled', [['Inside an unnamed item', ['Buyer']], 'Customer']],
          ['Facility', ['Data centre']],
        ],
      ],
      ['Relationships', [['Relations', [['Access', ['Payment Gateway → Order']], 'Checkout → Payment', 'Customer → Buyer', 'Payment → Customer']]]],
    ];
    expect(tree(imported)).toEqual(folders);
    // Converted, the model has the element of a type no ontology defines too, which the import leaves out.
    const application = JSON.stringify(['Application', ['Order', 'Payment Gateway']]);
    const withIt = JSON.stringify(['Application', ['Order', 'Payment Gateway', 'Proprietary']]);
    expect(tree(converted)).toEqual(JSON.parse(JSON.stringify(folders).replace(application, withIt)));
  }, 60_000);
});
