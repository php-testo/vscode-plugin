import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// S13 criterion 1: one setting per Testo lens, so each can be hidden alone.

interface Property {
  readonly type?: string;
  readonly default?: unknown;
  readonly scope?: string;
  readonly markdownDescription?: string;
}

const manifest = JSON.parse(readFileSync('package.json', 'utf8')) as {
  contributes: { configuration: { properties: Readonly<Record<string, Property>> } };
};
const { properties } = manifest.contributes.configuration;

describe('the lens settings (S13 criterion 1)', () => {
  it.each([
    ['testo.codeLens.run', 'Run'],
    ['testo.codeLens.history', 'Show history'],
    ['testo.codeLens.coveringTests', 'covering test'],
  ])('contributes %s: a folder boolean, on by default, naming its lens', (key, lens) => {
    const property = properties[key];
    expect(property).toMatchObject({ type: 'boolean', default: true, scope: 'resource' });
    expect(property?.markdownDescription).toContain(lens);
  });
});
