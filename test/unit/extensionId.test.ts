import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '../..');
const read = (path: string): string => readFileSync(join(root, path), 'utf8');
const manifest = JSON.parse(read('package.json')) as { publisher: string; name: string; version: string };

describe('the extension id in the stores', () => {
  it('is published by Testo as a stable extension, with no Preview badge', () => {
    expect(manifest).toMatchObject({ publisher: 'Testo', name: 'testo-vscode' });
    expect(Object.hasOwn(manifest, 'preview')).toBe(false);
    expect(read('README.md')).not.toMatch(/\bis a preview\b/);
  });

  it('is the id the README installs and links to', () => {
    const readme = read('README.md');
    expect(readme).toContain('code --install-extension Testo.testo-vscode');
    expect(readme).toContain('https://marketplace.visualstudio.com/items?itemName=Testo.testo-vscode');
    expect(readme).not.toMatch(/testo\.testo-vscode|publishers\/testo\b|extension\/testo\//);
  });

  it('is the publisher the release guide sets up', () => {
    const guide = read('CONTRIBUTING.md');
    expect(guide).toContain('https://marketplace.visualstudio.com/manage/publishers/Testo');
    expect(guide).not.toMatch(/testo\.testo-vscode|publishers\/testo\b|extension\/testo\//);
  });

  it('is the id the extension looks itself up by', () => {
    expect(read('src/vscode/runJob.ts')).toContain("getExtension('Testo.testo-vscode')");
  });
});
