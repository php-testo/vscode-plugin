/**
 * Where a Testo test lives: the address Testo reports a test by (`php_qn://file::\Class::method`) and the one the
 * extension builds for a test it finds in the source, in one shape, so both lead to the same test id.
 */
export interface TestLocation {
  /** The file, as {@link normalizePath} gives it. */
  readonly path: string;
  /** A class or a free function, fully qualified with the leading backslash. */
  readonly symbol?: string;
  /** A method of {@link symbol}. */
  readonly member?: string;
  /** The data set pointer Testo appends to a test name (`3:0`): attribute index, then data set index. */
  readonly coordinates?: string;
  /**
   * The Testo test type (`test`, `inline`, `bench` …) an item stands for when one tail serves several: Testo sends the
   * same tail for each and tells them apart only by `testType`. Part of the id, never of the filter.
   */
  readonly kind?: string;
  /**
   * The Testo test type a class runs with when it is a case of its own and not a class of tests: `rector-fixture` for
   * a `#[TestRectorFixtures]` class. Never part of the id.
   */
  readonly runType?: string;
}

const SCHEME = 'php_qn://';

/**
 * Reads a `php_qn://` address; undefined for another scheme or an address of more than three parts. [toHost] maps the
 * file from where Testo ran to the host first (spec S10, criterion 15).
 */
export function parseLocationHint(hint: string, toHost: (file: string) => string = sameFile): TestLocation | undefined {
  if (!hint.startsWith(SCHEME)) {
    return undefined;
  }
  const parts = hint.slice(SCHEME.length).split('::');
  const [file, symbol, member] = parts;
  if (file === undefined || file === '' || parts.length > 3) {
    return undefined;
  }
  const path = normalizePath(toHost(file));
  if (symbol === undefined) {
    return { path };
  }
  // The coordinates hang on the last name; an identifier holds no colon, so the first one starts them.
  const last = splitCoordinates(member ?? symbol);
  const location =
    member === undefined ? { path, symbol: last.name } : { path, symbol, member: last.name };
  return last.coordinates === undefined ? location : { ...location, coordinates: last.coordinates };
}

/** A file as it is: no mapping. */
export function sameFile(file: string): string {
  return file;
}

function splitCoordinates(segment: string): { name: string; coordinates?: string } {
  const colon = segment.indexOf(':');
  return colon < 0 ? { name: segment } : { name: segment.slice(0, colon), coordinates: segment.slice(colon + 1) };
}

/** A file path in one form for comparing: forward slashes and a lower-case drive letter. */
export function normalizePath(path: string): string {
  const slashed = path.replace(/\\/g, '/');
  return /^[A-Za-z]:\//.test(slashed) ? slashed.charAt(0).toLowerCase() + slashed.slice(1) : slashed;
}

/** The Test Explorer id of a location: equal for a reported test and the declaration it came from. */
export function testId(location: TestLocation): string {
  let id = normalizePath(location.path);
  if (location.symbol !== undefined) {
    id += `::${location.symbol}`;
  }
  if (location.member !== undefined) {
    id += `::${location.member}`;
  }
  if (location.coordinates !== undefined) {
    id += `:${location.coordinates}`;
  }
  if (location.kind !== undefined) {
    id += `@${location.kind}`;
  }
  return id;
}
