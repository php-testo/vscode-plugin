// @vitest-environment testo-happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { createMutantDiff } from '../../../../media/mutantDiff/mutantDiff';
import { PENDING_TEXT, SELECT_TEXT, type MutantDiffContent } from '../../../../src/testo/infection/mutantDiffPage';
import { snippetDiff } from '../../../../src/testo/infection/snippetDiff';

// Spec S18 criteria 2–4: the «Mutant Diff» page draws what the host posts: the texts, and the diff in either mode.

const diff = snippetDiff('{\n    return $a > 1;\n}\n', '{\n    return $a >= 1;\n}\n', 4);

function shown(mode: 'unified' | 'sideBySide'): MutantDiffContent {
  return { kind: 'diff', title: 'GreaterThan · Math.php', mode, diff };
}

let root: HTMLElement;

beforeEach(() => {
  document.body.innerHTML = '<div id="mutantDiff"></div>';
  root = document.getElementById('mutantDiff') as HTMLElement;
});

const texts = (selector: string): string[] => [...root.querySelectorAll(selector)].map((each) => each.textContent);

describe('the Mutant Diff page (spec S18)', () => {
  it('shows the texts for no mutant and for a mutant whose code is not known (criterion 3)', () => {
    const page = createMutantDiff(root);
    page.receive({ type: 'view', view: { kind: 'text', text: SELECT_TEXT } });
    expect(root.textContent).toBe(SELECT_TEXT);
    page.receive({ type: 'view', view: { kind: 'text', text: PENDING_TEXT } });
    expect(root.textContent).toBe(PENDING_TEXT);
    expect(root.querySelector('table')).toBeNull();
  });

  it('draws the unified diff with its title, the sides, both line numbers and the changed part marked (criterion 2)', () => {
    createMutantDiff(root).receive({ type: 'view', view: shown('unified') });
    expect(texts('.title')).toEqual(['GreaterThan · Math.php']);
    expect(texts('thead th')).toEqual(['Original', 'Mutant', '', '']);
    const rows = [...root.querySelectorAll('tbody tr')];
    expect(rows.map((each) => each.className)).toEqual(['same', 'removed', 'added', 'same']);
    expect(rows.map((each) => [...each.querySelectorAll('.number')].map((cell) => cell.textContent))).toEqual([
      ['4', '4'],
      ['5', ''],
      ['', '5'],
      ['6', '6'],
    ]);
    expect(texts('tbody .code')).toEqual(['{', '    return $a > 1;', '    return $a >= 1;', '}']);
    // The pair shares `    return $a >` and ` 1;`: only the inserted `=` differs.
    expect(texts('mark')).toEqual(['', '=']);
  });

  it('draws Side by Side with Original on the left and Mutant on the right (criteria 2, 4)', () => {
    createMutantDiff(root).receive({ type: 'view', view: shown('sideBySide') });
    expect(texts('thead th')).toEqual(['Original', 'Mutant']);
    const changed = root.querySelectorAll('tbody tr')[1];
    expect([...(changed?.querySelectorAll('td') ?? [])].map((cell) => [cell.className, cell.textContent])).toEqual([
      ['number removed', '5'],
      ['code removed', '    return $a > 1;'],
      ['number added', '5'],
      ['code added', '    return $a >= 1;'],
    ]);
  });

  it('redraws in the other mode and leaves one diff on the page (criterion 4)', () => {
    const page = createMutantDiff(root);
    page.receive({ type: 'view', view: shown('unified') });
    page.receive({ type: 'view', view: shown('sideBySide') });
    expect(root.querySelectorAll('table')).toHaveLength(1);
    expect(root.querySelector('table')?.className).toBe('sideBySide');
  });

  it('draws code as text, never as markup', () => {
    const markup = snippetDiff('<b>x</b>\n', '<i>x</i>\n', 1);
    createMutantDiff(root).receive({ type: 'view', view: { kind: 'diff', title: '<b>T</b>', mode: 'unified', diff: markup } });
    expect(root.querySelector('b, i')).toBeNull();
    expect(texts('.title')).toEqual(['<b>T</b>']);
  });
});
