import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { readXml } from '../../coverage/xml';
import { coveredSourceFiles } from './coverageCopy';
import type { MutantTest } from './viewText';

/**
 * The tests whose failure killed a mutant (spec S9, criterion 16; `KI:TestoMutantTests.kt` `killing`): Testo's Infection
 * adapter prints each run's result as one JSON object whose `failures[].test` names a test as `Class::method`. The
 * first JSON value of [output] is read; anything else is not a failure.
 */
export function killingTests(output: string | undefined): MutantTest[] {
  const json = output === undefined ? undefined : firstObject(output);
  if (json === undefined) {
    return [];
  }
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return [];
  }
  const failures = isRecord(value) ? value['failures'] : undefined;
  if (!Array.isArray(failures)) {
    return [];
  }
  const tests = new Map<string, MutantTest>();
  for (const failure of failures) {
    const test = isRecord(failure) ? testOf(failure['test']) : undefined;
    if (test !== undefined) {
      tests.set(`${test.fqcn}::${test.method}`, test);
    }
  }
  return [...tests.values()];
}

/** `Class::method`, split at the last `::`, as IDEA's `TestId.parse`. */
function testOf(reference: unknown): MutantTest | undefined {
  if (typeof reference !== 'string') {
    return undefined;
  }
  const separator = reference.lastIndexOf('::');
  const fqcn = reference.slice(0, Math.max(0, separator));
  const method = reference.slice(separator + 2);
  return separator < 0 || fqcn === '' || method === '' ? undefined : { fqcn, method };
}

/** The text of the first balanced `{…}` of [text], strings respected, or undefined. */
function firstObject(text: string): string | undefined {
  const start = text.indexOf('{');
  if (start < 0) {
    return undefined;
  }
  let depth = 0;
  let inString = false;
  for (let index = start; index < text.length; index++) {
    const char = text[index];
    if (inString) {
      if (char === '\\') {
        index++;
      } else if (char === '"') {
        inString = false;
      }
    } else if (char === '"') {
      inString = true;
    } else if (char === '{') {
      depth++;
    } else if (char === '}' && --depth === 0) {
      return text.slice(start, index + 1);
    }
  }
  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Which tests ran over which line, off the coverage-xml a mutation run started from (criterion 16;
 * `KI:TestoMutantTests.kt` TestoCoveringTestIndex): a file's report is read the first time one of its mutants asks.
 */
export class CoveringTestIndex {
  private sources: string[] | undefined;
  private readonly byFile = new Map<string, Map<number, MutantTest[]>>();

  constructor(private readonly coverageXml: string) {}

  /** The tests covering [lines] of the mutated file at [file], as the interpreter named it. */
  covering(file: string, lines: { readonly first: number; readonly count: number }): MutantTest[] {
    const source = sourceOf(file, this.coveredSources());
    if (source === undefined) {
      return [];
    }
    let byLine = this.byFile.get(source);
    if (byLine === undefined) {
      byLine = this.read(source);
      this.byFile.set(source, byLine);
    }
    const tests = new Map<string, MutantTest>();
    for (let line = lines.first; line < lines.first + lines.count; line++) {
      for (const test of byLine.get(line) ?? []) {
        tests.set(`${test.fqcn}::${test.method}`, test);
      }
    }
    return [...tests.values()];
  }

  private coveredSources(): string[] {
    if (this.sources === undefined) {
      try {
        this.sources = coveredSourceFiles(this.coverageXml);
      } catch {
        this.sources = [];
      }
    }
    return this.sources;
  }

  private read(source: string): Map<number, MutantTest[]> {
    const byLine = new Map<number, MutantTest[]>();
    let text: string;
    try {
      text = readFileSync(path.join(this.coverageXml, `${source}.xml`), 'utf8');
    } catch {
      return byLine;
    }
    let line: MutantTest[] | undefined;
    readXml(text, {
      open(element) {
        if (element.name === 'line') {
          const number = Number(element.attributes['nr']);
          line = Number.isInteger(number) ? [] : undefined;
          if (line !== undefined) {
            byLine.set(number, line);
          }
        } else if (element.name === 'covered') {
          const test = testOf(element.attributes['by']);
          if (test !== undefined) {
            line?.push(test);
          }
        }
      },
    });
    return byLine;
  }
}

/** The covered source [file] is, the longest of [sources] it ends with (`KI:TestoMutationService.kt:550-553`). */
function sourceOf(file: string, sources: readonly string[]): string | undefined {
  const normalized = file.replace(/\\/g, '/');
  return sources.filter((source) => normalized === source || normalized.endsWith(`/${source}`)).sort((a, b) => b.length - a.length)[0];
}

/** The coverage-xml of the Testo process the mutation run in [dir] (`<run folder>/p<N>/infection/<ms>`) started from. */
export function sourceCoverageXml(dir: string): string {
  return path.join(path.dirname(path.dirname(dir)), 'coverage-xml');
}
