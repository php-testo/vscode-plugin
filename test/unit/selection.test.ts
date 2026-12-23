import { describe, expect, it } from 'vitest';
import { selectTests } from '../../src/testo/selection';

interface Node {
  readonly id: string;
  readonly children: readonly Node[];
}

function node(id: string, ...children: Node[]): Node {
  return { id, children };
}

// The fixture workspace as the Test Explorer shows it: files, a class with methods, a function.
const calculator = node('CalculatorTest', node('adds'), node('failsOnPurpose'), node('skipped'));
const calculatorFile = node('tests/CalculatorTest.php', calculator);
const functionsFile = node('tests/functions.php', node('standaloneFunction'));
const roots = [calculatorFile, functionsFile];

function ids(roots: readonly Node[], excluded: readonly Node[]): string[] {
  return selectTests(roots, new Set(excluded), (item) => item.children).map((item) => item.id);
}

describe('selectTests', () => {
  it('keeps every root whole when nothing is excluded', () => {
    expect(ids(roots, [])).toEqual(['tests/CalculatorTest.php', 'tests/functions.php']);
  });

  it('drops an excluded root', () => {
    expect(ids(roots, [functionsFile])).toEqual(['tests/CalculatorTest.php']);
  });

  it('opens the ancestors of an excluded test down to its siblings', () => {
    const skipped = calculator.children[2];
    expect(skipped).toBeDefined();
    expect(ids(roots, skipped === undefined ? [] : [skipped])).toEqual(['adds', 'failsOnPurpose', 'tests/functions.php']);
  });

  it('selects nothing when every test is excluded', () => {
    expect(ids(roots, [calculator, functionsFile])).toEqual([]);
  });

  it('opens a requested item that holds an excluded one', () => {
    const adds = calculator.children[0];
    expect(adds).toBeDefined();
    expect(ids([calculator], adds === undefined ? [] : [adds])).toEqual(['failsOnPurpose', 'skipped']);
  });
});
