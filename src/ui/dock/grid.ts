/**
 * Reading the dock's grid: which groups lie beside the views, and which share a row.
 *
 * From the grid as dockview serializes it (`api.toJSON().grid`), its public form: a tree of branches, each laying its
 * children side by side (`HORIZONTAL`) or one above the other (`VERTICAL`), the orientation turning at each level, and
 * leaves, each a group by its id.
 */

export type GridOrientation = 'HORIZONTAL' | 'VERTICAL';

/** A node of the serialized grid: a branch's `data` is its children, a leaf's the group's state. */
export interface GridNode {
  readonly type: 'leaf' | 'branch';
  readonly data: unknown;
  readonly size?: number;
  readonly visible?: boolean;
}

/** The grid, as `api.toJSON().grid` gives it. */
export interface Grid {
  readonly root: GridNode;
  readonly orientation: GridOrientation;
}

/** The size a group keeps: its width, among groups side by side, or its height, among groups one above the other. */
export type Kept = 'width' | 'height';

function orthogonal(orientation: GridOrientation): GridOrientation {
  return orientation === 'HORIZONTAL' ? 'VERTICAL' : 'HORIZONTAL';
}

function children(node: GridNode): GridNode[] {
  return node.type === 'branch' && Array.isArray(node.data) ? (node.data as GridNode[]) : [];
}

function groupId(node: GridNode): string | undefined {
  const id = node.type === 'leaf' ? (node.data as { id?: unknown } | undefined)?.id : undefined;
  return typeof id === 'string' ? id : undefined;
}

function shown(node: GridNode): boolean {
  return node.visible !== false;
}

/** The branches from the root down to a group's leaf, each with its orientation and the child the path goes on by. */
function pathTo(grid: Grid, group: string): Array<{ branch: GridNode; orientation: GridOrientation; next: GridNode }> | undefined {
  const walk = (node: GridNode, orientation: GridOrientation): Array<{ branch: GridNode; orientation: GridOrientation; next: GridNode }> | undefined => {
    for (const child of children(node)) {
      if (groupId(child) === group) return [{ branch: node, orientation, next: child }];
      const below = walk(child, orthogonal(orientation));
      if (below) return [{ branch: node, orientation, next: child }, ...below];
    }
    return undefined;
  };
  return walk(grid.root, grid.orientation);
}

/** The groups shown under a node: the node itself if it is a group. */
function groupsUnder(node: GridNode): string[] {
  if (node.type === 'leaf') {
    const id = groupId(node);
    return id !== undefined && shown(node) ? [id] : [];
  }
  return shown(node) ? children(node).flatMap(groupsUnder) : [];
}

/**
 * The size each shown group keeps while the views take a change of room (WB-DD-16): a window resized, a group hidden,
 * shown or floated. At each branch from the root down to the views, the groups beside the path keep their size along
 * that branch: a group side by side with the views' column its width, one above or under the views its height. The
 * views' own group keeps none: it takes the difference.
 */
export function keptSizes(grid: Grid, views: string): Map<string, Kept> {
  const kept = new Map<string, Kept>();
  for (const { branch, orientation, next } of pathTo(grid, views) ?? []) {
    const along: Kept = orientation === 'HORIZONTAL' ? 'width' : 'height';
    for (const child of children(branch)) {
      if (child === next || !shown(child)) continue;
      for (const id of groupsUnder(child)) kept.set(id, along);
    }
  }
  return kept;
}

/**
 * The groups that fold with a group to their tab row (WB-DD-5), or `undefined` when it cannot fold.
 *
 * A group folds against a group above or under it: the nearest branch over it that lays its children one above the
 * other, with another shown there. Groups side by side share one height, so a fold takes its row: every group laid
 * beside it under that branch. A row holding a column, or the views, does not fold.
 */
export function foldingRow(grid: Grid, group: string, views: string): string[] | undefined {
  const path = pathTo(grid, group);
  if (!path) return undefined;
  for (let i = path.length - 1; i >= 0; i--) {
    const { branch, orientation, next } = path[i]!;
    if (orientation !== 'VERTICAL' || children(branch).filter(shown).length < 2) continue;
    // `next` is the row: a group, or a branch of groups side by side.
    if (next.type === 'branch' && children(next).some((c) => c.type === 'branch' && shown(c))) return undefined;
    const row = groupsUnder(next);
    return row.includes(views) ? undefined : row;
  }
  return undefined;
}
