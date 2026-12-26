import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const manifest = JSON.parse(readFileSync(join(__dirname, '../../package.json'), 'utf8')) as {
  contributes: { configuration: { properties: Record<string, Record<string, unknown>> } };
};
const properties = manifest.contributes.configuration.properties;

describe('package.json for S16', () => {
  it('offers turbocov as a coverage engine, described, before none (criterion 1)', () => {
    const engine = properties['testo.coverage.engine'];
    expect(engine?.['enum']).toEqual(['xdebug', 'pcov', 'turbocov', 'none']);
    expect((engine?.['enumDescriptions'] as string[])[2]).toContain('testo/codecov 0.2.7 or later');
  });

  it('contributes testo.coverage.turbocovPaths as a string list per folder, empty by default (criteria 2, 9)', () => {
    expect(properties['testo.coverage.turbocovPaths']).toMatchObject({ type: 'array', items: { type: 'string' }, default: [], scope: 'resource' });
  });
});
