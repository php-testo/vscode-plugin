import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installedTestoVersion, isAtLeast } from '../../src/testo/installedVersion';

let project: string;

beforeEach(() => {
  project = mkdtempSync(path.join(tmpdir(), 'testo-version-'));
  mkdirSync(path.join(project, 'vendor/bin'), { recursive: true });
  mkdirSync(path.join(project, 'vendor/composer'), { recursive: true });
  writeFileSync(path.join(project, 'vendor/bin/testo'), '#!/usr/bin/env php\n');
});

afterEach(() => {
  rmSync(project, { recursive: true, force: true });
});

/** Composer 2's `vendor/composer/installed.json`, with the entries of test/fixtures/workspace. */
function installed(testoVersion: string): void {
  const packages = [
    { name: 'testo/assert', version: '0.1.18', version_normalized: '0.1.18.0' },
    { name: 'testo/testo', version: testoVersion, version_normalized: `${testoVersion}.0` },
  ];
  writeFileSync(path.join(project, 'vendor/composer/installed.json'), JSON.stringify({ packages, dev: true, 'dev-package-names': [] }));
}

describe('installedTestoVersion (Q4)', () => {
  it('finds vendor/composer/installed.json from vendor/bin/testo', () => {
    installed('0.10.63');

    expect(installedTestoVersion(path.join(project, 'vendor/bin/testo'))).toBe('0.10.63');
  });

  it('walks up from a script deeper in vendor', () => {
    installed('0.10.41');

    expect(installedTestoVersion(path.join(project, 'vendor/testo/bridge-symfony-console/bin/testo'))).toBe('0.10.41');
  });

  it('takes a v-prefixed tag as its number', () => {
    installed('v0.10.45');

    expect(installedTestoVersion(path.join(project, 'vendor/bin/testo'))).toBe('0.10.45');
  });

  it('knows no version for a dev- branch', () => {
    installed('dev-main');

    expect(installedTestoVersion(path.join(project, 'vendor/bin/testo'))).toBeUndefined();
  });

  it('knows no version without installed.json, or with one it cannot read', () => {
    expect(installedTestoVersion(path.join(project, 'vendor/bin/testo'))).toBeUndefined();

    writeFileSync(path.join(project, 'vendor/composer/installed.json'), '{ not json');
    expect(installedTestoVersion(path.join(project, 'vendor/bin/testo'))).toBeUndefined();
  });

  it('reads the list form of Composer 1', () => {
    writeFileSync(path.join(project, 'vendor/composer/installed.json'), JSON.stringify([{ name: 'testo/testo', version: '0.10.50' }]));

    expect(installedTestoVersion(path.join(project, 'vendor/bin/testo'))).toBe('0.10.50');
  });
});

describe('isAtLeast', () => {
  it('compares dotted numbers part by part', () => {
    expect(isAtLeast('0.10.41', '0.10.41')).toBe(true);
    expect(isAtLeast('0.10.63', '0.10.41')).toBe(true);
    expect(isAtLeast('0.10.40', '0.10.41')).toBe(false);
    expect(isAtLeast('0.9.99', '0.10.41')).toBe(false);
    expect(isAtLeast('1.0', '0.10.41')).toBe(true);
  });

  it('counts an unknown version as too old', () => {
    expect(isAtLeast(undefined, '0.10.41')).toBe(false);
  });
});
