import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const manifest = JSON.parse(readFileSync(join(__dirname, '../../package.json'), 'utf8')) as {
  displayName: string;
  description: string;
  categories: string[];
  keywords: string[];
};

describe('the fields the Marketplace and Open VSX search read', () => {
  it('find the extension by mutation testing and by Infection', () => {
    expect(manifest.keywords).toEqual(expect.arrayContaining(['mutation testing', 'mutation', 'infection']));
  });

  it('keep the keywords within the 30 vsce allows, each once', () => {
    const lower = manifest.keywords.map((keyword) => keyword.toLowerCase());
    expect(lower.length).toBeLessThanOrEqual(30);
    expect(new Set(lower).size).toBe(lower.length);
    expect(lower).not.toContain('test');
  });

  it('name tests, coverage and mutation testing with Infection in the description', () => {
    expect(manifest.description).toMatch(/tests/);
    expect(manifest.description).toMatch(/coverage/);
    expect(manifest.description).toMatch(/mutation testing with Infection/);
  });

  it('list the extension under Testing and Debuggers, with the brand kept', () => {
    expect(manifest.categories).toEqual(expect.arrayContaining(['Testing', 'Debuggers']));
    expect(manifest.displayName).toMatch(/^Testo PHP\b/);
  });
});
