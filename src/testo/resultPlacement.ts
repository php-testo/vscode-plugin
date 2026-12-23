import { testId, type TestLocation } from './locationHint';

/** What a started node of a run says about where it belongs. */
export interface ReportedNode {
  readonly location: TestLocation;
  /** The TeamCity `name`, the label of an item made for the node. */
  readonly name: string;
  readonly testType?: string;
  readonly parentNodeId?: string;
}

/** The items the tree holds, and the item each node of the current run was placed on. */
export interface ItemIndex {
  has(id: string): boolean;
  idOfNode(nodeId: string): string | undefined;
}

/** An item made from a result: what it shows and where it hangs. */
export interface CreatedItem {
  readonly id: string;
  readonly label: string;
  readonly location: TestLocation;
  /** The item it hangs under; for the file item, made if missing. */
  readonly parentId: string;
}

/**
 * Where a result goes: an item the tree has, the file item of a `file://` hint (made if missing), or a new item.
 */
export type Placement =
  | { readonly kind: 'existing'; readonly id: string }
  | { readonly kind: 'file'; readonly id: string }
  | ({ readonly kind: 'created' } & CreatedItem);

/**
 * The item a started node lands on: the one of its hint and type, else the one of its hint. A node with no item gets
 * a new one, `@<testType>` in its id, under the first that exists of: the provider child of a data set, the item of
 * its parent node, the file item.
 */
export function placeResult(node: ReportedNode, items: ItemIndex): Placement {
  const { location, testType } = node;
  const fileId = testId({ path: location.path });
  if (location.symbol === undefined) {
    return { kind: 'file', id: fileId };
  }
  const plain = withoutKind(location);
  const typed = testType === undefined ? plain : { ...plain, kind: testType };
  for (const candidate of [typed, plain]) {
    const id = testId(candidate);
    if (items.has(id)) {
      return { kind: 'existing', id };
    }
  }
  return { kind: 'created', id: testId(typed), label: node.name, location: typed, parentId: parentOf(node, items) ?? fileId };
}

function parentOf(node: ReportedNode, items: ItemIndex): string | undefined {
  const provider = providerOf(node.location);
  if (provider !== undefined && items.has(provider)) {
    return provider;
  }
  const parent = node.parentNodeId === undefined ? undefined : items.idOfNode(node.parentNodeId);
  return parent !== undefined && items.has(parent) ? parent : undefined;
}

/** The id of the `…::m:p` child a data set `…::m:p:d` hangs under; undefined when the location is no data set. */
function providerOf(location: TestLocation): string | undefined {
  const [provider, dataSet] = location.coordinates?.split(':') ?? [];
  return provider === undefined || dataSet === undefined ? undefined : testId({ ...withoutKind(location), coordinates: provider });
}

function withoutKind(location: TestLocation): TestLocation {
  const rest = { ...location };
  delete rest.kind;
  return rest;
}

/**
 * The items made from earlier results that stay when a file is read again: those whose parent still [exists], in
 * order, so an item under a kept created item stays too.
 */
export function retainedCreated(created: readonly CreatedItem[], exists: (id: string) => boolean): CreatedItem[] {
  const kept = new Set<string>();
  return created.filter((item) => {
    if (!exists(item.parentId) && !kept.has(item.parentId)) {
      return false;
    }
    kept.add(item.id);
    return true;
  });
}

/**
 * The item ids a panel node's location may open, best first (S4 criterion 20): the test of its type, the plain test,
 * then for a data set its provider child and the method, so a data set with no item of its own still opens its method.
 */
export function itemsToOpen(location: TestLocation, testType: string | undefined): string[] {
  const plain = withoutKind(location);
  if (plain.symbol === undefined) {
    return [testId(plain)];
  }
  const ids = [testType === undefined ? undefined : testId({ ...plain, kind: testType }), testId(plain)];
  if (plain.coordinates !== undefined) {
    const method = { ...plain };
    delete method.coordinates;
    ids.push(providerOf(plain), testId(method));
  }
  return [...new Set(ids.filter((id) => id !== undefined))];
}
