import { describe, expect, it } from 'vitest';
import { extensionVersion } from '../../src/testo/extensionVersion';

describe('extensionVersion', () => {
  it('reads the version of the package.json VS Code gives', () => {
    expect(extensionVersion({ name: 'testo-vscode', version: '0.1.0' })).toBe('0.1.0');
  });

  it('says unknown without a package.json or a string version', () => {
    expect(extensionVersion(undefined)).toBe('unknown');
    expect(extensionVersion(null)).toBe('unknown');
    expect(extensionVersion({ version: 1 })).toBe('unknown');
  });
});
