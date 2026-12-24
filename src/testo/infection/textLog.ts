import type { TextLogEntry } from './model';

/** The context lines sebastian/diff puts around a change. */
const CONTEXT = 3;
const HEADER = /^\d+\) .+:(\d+)\s+\[M\] \S+ \[ID\] (\S+)\s*$/;
const UNDERLINE = /^=+$/;

/**
 * Reads Infection's `--logger-text` report written with `--log-verbosity=all`, the only output with the code of every
 * mutant and the test output each caused (spec S9, criterion 11; `KI:TestoMutationTextLog.kt`). An entry is a
 * `N) file:line [M] Mutator [ID] hash` header, a unified diff and the output indented by two spaces. Nothing marks
 * where the diff ends, so the hunk closes after its trailing context unless another change follows within the gap
 * sebastian/diff would still have merged into it.
 */
export function parseTextLog(text: string): Map<string, TextLogEntry> {
  const lines = text.split(/\r?\n/);
  const entries = new Map<string, TextLogEntry>();
  let index = 0;
  while (index < lines.length) {
    const header = HEADER.exec(lines[index] ?? '');
    if (header === null) {
      index++;
      continue;
    }
    let end = index + 1;
    while (end < lines.length && !isBoundary(lines, end)) {
      end++;
    }
    const entry = parseEntry(lines.slice(index + 1, end), Number(header[1]));
    if (entry !== undefined) {
      entries.set(header[2] ?? '', entry);
    }
    index = end;
  }
  return entries;
}

function isBoundary(lines: readonly string[], index: number): boolean {
  const line = lines[index] ?? '';
  return HEADER.test(line) || (UNDERLINE.test(lines[index + 1] ?? '') && line.endsWith(':'));
}

function parseEntry(body: readonly string[], line: number): TextLogEntry | undefined {
  const start = body.findIndex((each) => each.startsWith('@@'));
  if (start < 0) {
    return undefined;
  }
  const diff = body.slice(start);
  const end = diffEnd(diff);
  let original = '';
  let mutated = '';
  for (const each of diff.slice(0, end)) {
    if (each.startsWith('@@')) {
      continue;
    }
    if (each.startsWith('-')) {
      original += `${each.slice(1)}\n`;
    } else if (each.startsWith('+')) {
      mutated += `${each.slice(1)}\n`;
    } else {
      const context = each.startsWith(' ') ? each.slice(1) : each;
      original += `${context}\n`;
      mutated += `${context}\n`;
    }
  }
  const rest = [...diff.slice(end)];
  while (rest.length > 0 && (rest[0] ?? '').trim() === '') {
    rest.shift();
  }
  while (rest.length > 0 && (rest.at(-1) ?? '').trim() === '') {
    rest.pop();
  }
  const output = rest.map((each) => (each.startsWith('  ') ? each.slice(2) : each)).join('\n');
  // Infection's line is where the mutated code starts: the diff's first change.
  const changes = diff.slice(1, end);
  const above = Math.max(0, changes.findIndex(isChange));
  const removed = Math.max(1, changes.filter((each) => each.startsWith('-')).length);
  return { original, mutated, output, firstLine: Math.max(1, line - above), line, span: removed };
}

function diffEnd(diff: readonly string[]): number {
  let lastChange = -1;
  for (let index = 1; index < diff.length; index++) {
    if (isChange(diff[index] ?? '')) {
      lastChange = index;
    } else if (lastChange >= 0 && index - lastChange > CONTEXT) {
      const merged = diff.slice(index, Math.min(diff.length, lastChange + 2 * CONTEXT + 2)).some(isChange);
      if (!merged) {
        return index;
      }
    }
  }
  return diff.length;
}

function isChange(line: string): boolean {
  return line.startsWith('-') || line.startsWith('+') || line.startsWith('@@');
}
