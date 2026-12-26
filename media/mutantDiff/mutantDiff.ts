import type { MutantDiffHostMessage, MutantDiffContent } from '../../src/testo/infection/mutantDiffPage';
import type { LineMark, SideCell, SnippetDiff, UnifiedLine } from '../../src/testo/infection/snippetDiff';

const SIGNS = { same: ' ', removed: '-', added: '+' } as const;

/** The «Mutant Diff» page (spec S18, criteria 2–4): draws each view the host posts in place of the last. */
export function createMutantDiff(root: HTMLElement): { receive(message: MutantDiffHostMessage): void } {
  return {
    receive(message) {
      root.replaceChildren(...drawn(message.view));
    },
  };
}

function drawn(view: MutantDiffContent): HTMLElement[] {
  if (view.kind === 'text') {
    return [element('p', 'message', view.text)];
  }
  return [element('div', 'title', view.title), view.mode === 'unified' ? unified(view.diff) : sideBySide(view.diff)];
}

function unified(diff: SnippetDiff): HTMLElement {
  const table = element('table', 'unified');
  table.append(head([['Original', 1], ['Mutant', 1], ['', 1], ['', 1]]));
  const body = document.createElement('tbody');
  body.append(...diff.unified.map((line) => unifiedRow(line)));
  table.append(body);
  return table;
}

function unifiedRow(line: UnifiedLine): HTMLElement {
  const row = element('tr', line.kind);
  row.append(
    element('td', 'number', numberText(line.original)),
    element('td', 'number', numberText(line.mutated)),
    element('td', 'sign', SIGNS[line.kind]),
    code('code', line.text, line.mark),
  );
  return row;
}

function sideBySide(diff: SnippetDiff): HTMLElement {
  const table = element('table', 'sideBySide');
  table.append(head([['Original', 2], ['Mutant', 2]]));
  const body = document.createElement('tbody');
  for (const each of diff.sideBySide) {
    const row = document.createElement('tr');
    row.append(...side(each.original), ...side(each.mutated));
    body.append(row);
  }
  table.append(body);
  return table;
}

function side(cell: SideCell | undefined): HTMLElement[] {
  if (cell === undefined) {
    return [element('td', 'number empty', ''), element('td', 'code empty', '')];
  }
  return [element('td', `number ${cell.kind}`, String(cell.number)), code(`code ${cell.kind}`, cell.text, cell.mark)];
}

function head(columns: readonly (readonly [string, number])[]): HTMLElement {
  const head = document.createElement('thead');
  const row = document.createElement('tr');
  for (const [text, span] of columns) {
    const cell = document.createElement('th');
    cell.textContent = text;
    if (span > 1) {
      cell.colSpan = span;
    }
    row.append(cell);
  }
  head.append(row);
  return head;
}

/** A cell of [text] with the part [mark] spans in a `mark` element. */
function code(className: string, text: string, mark: LineMark | undefined): HTMLElement {
  const cell = element('td', className, mark === undefined ? text : '');
  if (mark !== undefined) {
    cell.append(text.slice(0, mark.start), element('mark', '', text.slice(mark.start, mark.end)), text.slice(mark.end));
  }
  return cell;
}

function numberText(value: number | undefined): string {
  return value === undefined ? '' : String(value);
}

function element(tag: string, className: string, text?: string): HTMLElement {
  const each = document.createElement(tag);
  if (className !== '') {
    each.className = className;
  }
  if (text !== undefined) {
    each.textContent = text;
  }
  return each;
}
