import type { DeclaredClass, FileDeclarations } from '../discovery/declarations';

/** One PSR-4 mapping of composer.json: a namespace prefix and its folder, relative to the workspace folder. */
export interface Psr4Mapping {
  /** Without the trailing backslash; empty for the root namespace. */
  readonly prefix: string;
  /** Forward slashes, without `./` or a trailing slash; empty for the folder itself. */
  readonly folder: string;
  /** From `autoload-dev`. */
  readonly dev: boolean;
}

/** Where a new test goes, relative to the workspace folder, and its namespace (none without one). */
export interface TestPlace {
  readonly path: string;
  readonly namespace?: string;
}

/** What the «Testo Test» template writes (`R:fileTemplates/internal/Testo Test.php.ft`). */
export interface TestFile {
  readonly className: string;
  readonly namespace?: string;
  /** The class under test, fully qualified without the leading backslash. */
  readonly tested?: string;
  /** The tested methods, one `#[Test]` method each (`R:fileTemplates/code/Testo Test Method.php.ft`). */
  readonly methods?: readonly string[];
}

const CLASS_NAME = /^[A-Za-z_\x80-\uffff][A-Za-z0-9_\x80-\uffff]*$/;

/**
 * The PSR-4 mappings of a composer.json text (spec S8, criterion 7): `autoload-dev` first, then `autoload`; the first
 * folder of a list. A text that is not JSON, or a mapping of another shape, gives nothing.
 */
export function readPsr4(composerJson: string): Psr4Mapping[] {
  let root: unknown;
  try {
    root = JSON.parse(composerJson);
  } catch {
    return [];
  }
  const section = (name: string): unknown => (isRecord(root) && isRecord(root[name]) ? root[name]['psr-4'] : undefined);
  return [...mappingsOf(section('autoload-dev'), true), ...mappingsOf(section('autoload'), false)];
}

/** The namespace of [folder] (relative, forward slashes): the longest mapped folder's prefix plus the rest of the path. */
export function namespaceOf(folder: string, mappings: readonly Psr4Mapping[]): string | undefined {
  const target = cleanFolder(folder);
  let best: Psr4Mapping | undefined;
  for (const mapping of mappings) {
    if (isUnder(target, mapping.folder) && (best === undefined || mapping.folder.length > best.folder.length)) {
      best = mapping;
    }
  }
  if (best === undefined) {
    return undefined;
  }
  const rest = target.slice(best.folder.length).split('/').filter((part) => part !== '');
  return [best.prefix, ...rest].filter((part) => part !== '').join('\\');
}

/** The class name of criterion 6: trimmed, `Test` appended when missing; undefined when it is no PHP class name. */
export function testClassName(input: string): string | undefined {
  const name = input.trim();
  if (!CLASS_NAME.test(name)) {
    return undefined;
  }
  return name.endsWith('Test') ? name : `${name}Test`;
}

/** The test file New Test for Class writes, relative to the workspace folder, and its class; or why [input] is refused (criterion 8). */
export function testFilePath(input: string): { readonly path: string; readonly className: string } | { readonly error: string } {
  const relative = input.trim().replace(/\\/g, '/');
  if (relative === '') {
    return { error: 'Enter the test file' };
  }
  if (relative.startsWith('/') || /^[A-Za-z]:/.test(relative)) {
    return { error: 'Enter a path relative to the workspace folder' };
  }
  if (relative.split('/').includes('..')) {
    return { error: 'Enter a path inside the workspace folder, without ..' };
  }
  if (!relative.endsWith('.php')) {
    return { error: 'The test file must end with .php' };
  }
  const className = relative.slice(relative.lastIndexOf('/') + 1, -'.php'.length);
  return CLASS_NAME.test(className) ? { path: relative, className } : { error: 'The file name must be a PHP class name' };
}

/**
 * Where «New Test for Class» proposes the test of [fqn] (spec S8, Q2): in the first `autoload-dev` folder, under the
 * class's namespace path relative to its `autoload` prefix; without `autoload-dev`, `tests/<Class>Test.php`.
 */
export function testPlaceFor(fqn: string, mappings: readonly Psr4Mapping[]): TestPlace {
  const parts = fqn.replace(/^\\/, '').split('\\');
  const file = `${parts.pop() ?? ''}Test.php`;
  const dev = mappings.find((mapping) => mapping.dev);
  if (dev === undefined) {
    return { path: `tests/${file}` };
  }
  const source = mappings
    .filter((mapping) => !mapping.dev && isInNamespace(parts, mapping.prefix))
    .sort((a, b) => b.prefix.length - a.prefix.length)[0];
  const rest = source === undefined ? [] : parts.slice(source.prefix === '' ? 0 : source.prefix.split('\\').length);
  const path = [dev.folder, ...rest, file].filter((part) => part !== '').join('/');
  const namespace = [dev.prefix, ...rest].filter((part) => part !== '').join('\\');
  return namespace === '' ? { path } : { path, namespace };
}

/** The text of a new test file: the template's namespace and `use` rules, and one method per tested method. */
export function testFileText(file: TestFile): string {
  const lines = ['<?php', ''];
  if (file.namespace !== undefined) {
    lines.push(`namespace ${file.namespace};`, '');
  }
  const testedUse = file.tested === undefined ? undefined : testedImport(file.tested, file.namespace);
  if (testedUse !== undefined) {
    lines.push(`use ${testedUse};`);
  }
  lines.push('use Testo\\Test;', '', `final class ${file.className} {`);
  const methods = (file.methods ?? []).map((method) =>
    ['    #[Test]', `    public function test${method.charAt(0).toUpperCase()}${method.slice(1)}(): void`, '    {', '    }'].join('\n'),
  );
  if (methods.length > 0) {
    lines.push(methods.join('\n\n'));
  }
  lines.push('}', '');
  return lines.join('\n');
}

/** The template's rule: a tested class without a namespace under a namespaced test, or one in another namespace. */
function testedImport(tested: string, namespace: string | undefined): string | undefined {
  const separator = tested.lastIndexOf('\\');
  const testedNamespace = separator < 0 ? undefined : tested.slice(0, separator);
  if (testedNamespace === undefined) {
    return namespace === undefined ? undefined : tested;
  }
  return testedNamespace === namespace ? undefined : tested;
}

function mappingsOf(section: unknown, dev: boolean): Psr4Mapping[] {
  if (!isRecord(section)) {
    return [];
  }
  const mappings: Psr4Mapping[] = [];
  for (const [prefix, value] of Object.entries(section)) {
    const folder: unknown = Array.isArray(value) ? value[0] : value;
    if (typeof folder === 'string') {
      mappings.push({ prefix: prefix.replace(/\\+$/, ''), folder: cleanFolder(folder), dev });
    }
  }
  return mappings;
}

function cleanFolder(folder: string): string {
  return folder.replace(/\\/g, '/').replace(/^(\.\/)+/, '').replace(/\/+$/, '').replace(/^\.$/, '');
}

function isUnder(folder: string, parent: string): boolean {
  return parent === '' || folder === parent || folder.startsWith(`${parent}/`);
}

function isInNamespace(parts: readonly string[], prefix: string): boolean {
  const prefixParts = prefix === '' ? [] : prefix.split('\\');
  return prefixParts.every((part, index) => parts[index] === part);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The class declared on the 0-based [line] of a file, interfaces and traits left out. */
export function classAtLine(declarations: FileDeclarations, line: number): DeclaredClass | undefined {
  return declarations.classes.find((cls) => cls.kind === 'class' && line >= cls.line && line <= cls.endLine);
}

/** The methods «New Test for Class» offers: public ones, a method without a visibility included, no magic method. */
export function testableMethods(cls: DeclaredClass): string[] {
  return cls.methods
    .filter((method) => !method.modifiers.has('private') && !method.modifiers.has('protected') && !method.name.startsWith('__'))
    .map((method) => method.name);
}
