import type { DataSetSource } from './dataSets';
import type { DeclaredAttribute } from './declarations';
import type { LiteralKey } from './phpValues';
import { DATA_ATTRIBUTES, TestoAttributes, type TestKind } from './testoRules';

/** An item under a test: a kind, a provider, a data set, an inline test or a bench. Lines are zero-based. */
export interface FoundChild {
  readonly label: string;
  readonly line: number;
  readonly endLine: number;
  /** The data pointer Testo appends to the test's name: `p`, `p:d`. */
  readonly coordinates?: string;
  /** The test type, when one tail stands for several. */
  readonly kind?: TestKind;
  readonly children: readonly FoundChild[];
}

/** What the children of one test are made from. */
export interface TestSource {
  /** The test's lines, for a kind child that has no attribute of its own. */
  readonly line: number;
  readonly endLine: number;
  readonly kinds: readonly TestKind[];
  readonly attributes: readonly DeclaredAttribute[];
  /** The data sets of a `#[DataProvider]` with a provider, when the provider is found and they can be counted. */
  readonly dataSetsOf: (attribute: DeclaredAttribute) => readonly DataSetSource[] | undefined;
}

/**
 * The children of a test: one per kind when it is a test of two or more kinds, each holding that kind's children;
 * else the children of its one kind. Spec S2, criteria 5, 7, 8, 9.
 */
export function testChildren(test: TestSource): FoundChild[] {
  if (test.kinds.length < 2) {
    const [kind] = test.kinds;
    return kind === undefined ? [] : childrenOfKind(kind, test);
  }
  return test.kinds.map((kind) => {
    const first = kind === 'test' ? undefined : test.attributes.find((attribute) => attribute.name === attributeOf(kind));
    const lines = first === undefined ? { line: test.line, endLine: test.endLine } : linesOf(first);
    return { label: kind, ...lines, kind, children: childrenOfKind(kind, test) };
  });
}

function attributeOf(kind: 'inline' | 'bench'): string {
  return kind === 'inline' ? TestoAttributes.testInline : TestoAttributes.bench;
}

function childrenOfKind(kind: TestKind, test: TestSource): FoundChild[] {
  if (kind === 'test') {
    return dataChildren(test);
  }
  const attributes = test.attributes.filter((attribute) => attribute.name === attributeOf(kind));
  if (attributes.length < 2) {
    return [];
  }
  // Each attribute takes the provider slot of the address, with one data set in it.
  return attributes.map((attribute, index) => dataSet(`${String(index)}:0`, index, index, linesOf(attribute), kind));
}

/** The providers of a test with two or more data attributes, each with its data sets; else the data sets alone. */
function dataChildren(test: TestSource): FoundChild[] {
  const providers = test.attributes.filter((attribute) => DATA_ATTRIBUTES.includes(attribute.name));
  const setsOf = (attribute: DeclaredAttribute, index: number): FoundChild[] =>
    (dataSetsOfAttribute(attribute, test) ?? []).map((set, number) =>
      dataSet(`${String(index)}:${String(number)}`, number, set.key, set, 'test'),
    );
  if (providers.length === 1 && providers[0] !== undefined) {
    return setsOf(providers[0], 0);
  }
  return providers.map((attribute, index) => ({
    label: attribute.label,
    ...linesOf(attribute),
    coordinates: String(index),
    children: setsOf(attribute, index),
  }));
}

function dataSetsOfAttribute(attribute: DeclaredAttribute, test: TestSource): readonly DataSetSource[] | undefined {
  if (attribute.name === TestoAttributes.dataSet) {
    return [{ ...linesOf(attribute), key: attribute.dataSetName ?? 0 }];
  }
  if (attribute.name === TestoAttributes.dataProvider && attribute.provider !== undefined) {
    return test.dataSetsOf(attribute);
  }
  return undefined;
}

function dataSet(
  coordinates: string,
  number: number,
  key: LiteralKey | undefined,
  lines: { line: number; endLine: number },
  kind: TestKind,
): FoundChild {
  const label = key === undefined ? `Dataset #${String(number)}` : `Dataset #${String(number)} [${String(key)}]`;
  return { label, line: lines.line, endLine: lines.endLine, coordinates, kind, children: [] };
}

function linesOf(attribute: DeclaredAttribute): { line: number; endLine: number } {
  return { line: attribute.line, endLine: attribute.endLine };
}
