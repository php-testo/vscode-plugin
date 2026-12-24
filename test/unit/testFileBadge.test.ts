import { beforeAll, describe, expect, it } from 'vitest';
import type { Parser } from 'web-tree-sitter';
import { loadPhpParser } from '../../src/discovery/phpParser';
import { BadgeStates, hasTestFileBadge, testoConfigured, type BadgeInput } from '../../src/testo/testFileBadge';

// Spec S8 criteria 14, 15: the «T» badge of a Testo file in a suite location of a folder where Testo is configured.
let parser: Parser;

beforeAll(async () => {
  parser = await loadPhpParser({
    runtimeDirectory: 'node_modules/web-tree-sitter',
    grammar: 'node_modules/tree-sitter-php/tree-sitter-php.wasm',
  });
});

const SOURCE = '<?php\nfinal class Service\n{\n    public function run(): void {}\n}\n';
const TEST_SOURCE = '<?php\nuse Testo\\Test;\nfinal class Checks\n{\n    #[Test]\n    public function adds(): void {}\n}\n';

function input(path: string, source: string | undefined, extra: Partial<BadgeInput> = {}): BadgeInput {
  return { path, source: () => source, enabled: true, configured: () => true, rules: {}, ...extra };
}

describe('hasTestFileBadge (S8 criterion 14)', () => {
  it('badges a file named as a test, empty too, and a file whose class has a #[Test] method', () => {
    expect(hasTestFileBadge(input('/ws/tests/NewTest.php', ''), parser)).toBe(true);
    expect(hasTestFileBadge(input('/ws/tests/Checks.php', TEST_SOURCE), parser)).toBe(true);
  });

  it('badges no source file, and no file that is not PHP', () => {
    expect(hasTestFileBadge(input('/ws/tests/Service.php', SOURCE), parser)).toBe(false);
    expect(hasTestFileBadge(input('/ws/tests/NotesTest.md', ''), parser)).toBe(false);
  });

  it('reads no file the other checks rule out', () => {
    const read = (): string => {
      throw new Error('read');
    };
    expect(hasTestFileBadge({ ...input('/ws/src/UserTest.php', ''), rules: undefined, source: read }, parser)).toBe(false);
    expect(hasTestFileBadge({ ...input('/ws/tests/Notes.md', ''), source: read }, parser)).toBe(false);
  });

  it('asks whether Testo is configured only for a PHP file in a suite location with the setting on', () => {
    const configured = (): boolean => {
      throw new Error('configured');
    };
    expect(hasTestFileBadge(input('/ws/tests/Notes.md', '', { configured }), parser)).toBe(false);
    expect(hasTestFileBadge(input('/ws/src/UserTest.php', '', { configured, rules: undefined }), parser)).toBe(false);
    expect(hasTestFileBadge(input('/ws/tests/UserTest.php', '', { configured, enabled: false }), parser)).toBe(false);
  });

  it('badges nothing outside every suite location, where Testo is not configured, with the setting off, or unread', () => {
    expect(hasTestFileBadge(input('/ws/src/UserTest.php', '', { rules: undefined }), parser)).toBe(false);
    expect(hasTestFileBadge(input('/ws/tests/UserTest.php', '', { configured: () => false }), parser)).toBe(false);
    expect(hasTestFileBadge(input('/ws/tests/UserTest.php', '', { enabled: false }), parser)).toBe(false);
    expect(hasTestFileBadge(input('/ws/tests/Checks.php', undefined), parser)).toBe(false);
  });
});

describe('testoConfigured (S8 criterion 14)', () => {
  it('holds when the folder has the Testo executable or a Testo config file', () => {
    const exists = (path: string): boolean => path === '/ws/vendor/bin/testo';
    expect(testoConfigured('/ws/vendor/bin/testo', undefined, exists)).toBe(true);
    expect(testoConfigured('/other/vendor/bin/testo', '/other/testo.php', exists)).toBe(true);
    expect(testoConfigured('/other/vendor/bin/testo', undefined, exists)).toBe(false);
  });
});

describe('BadgeStates (S8 criterion 15)', () => {
  it('tells when a file becomes or stops being badged, not when it stays as it was', () => {
    const states = new BadgeStates();
    expect(states.set('/ws/tests/A.php', false)).toBe(false);
    expect(states.set('/ws/tests/A.php', true)).toBe(true);
    expect(states.set('/ws/tests/A.php', true)).toBe(false);
    expect(states.set('/ws/tests/A.php', false)).toBe(true);
    expect(states.set('/ws/tests/B.php', true)).toBe(true);
  });

  it('tells a deleted badged file changed, and forgets every file on clear', () => {
    const states = new BadgeStates();
    states.set('/ws/tests/A.php', true);
    expect(states.remove('/ws/tests/A.php')).toBe(true);
    expect(states.remove('/ws/tests/A.php')).toBe(false);
    states.set('/ws/tests/B.php', true);
    states.clear();
    expect(states.set('/ws/tests/B.php', true)).toBe(true);
  });
});
