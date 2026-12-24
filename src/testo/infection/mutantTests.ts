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
