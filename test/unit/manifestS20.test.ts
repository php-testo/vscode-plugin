import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const manifest = JSON.parse(readFileSync(join(__dirname, '../../package.json'), 'utf8')) as {
  contributes: { configuration: { properties: Record<string, Record<string, unknown>> } };
};
const properties = manifest.contributes.configuration.properties;

describe('package.json for S20', () => {
  it('contributes the four folder filters as string lists per folder, empty by default (criterion 1)', () => {
    for (const key of ['types', 'suites', 'groups', 'excludeGroups']) {
      expect(properties[`testo.filter.${key}`], key).toMatchObject({ type: 'array', items: { type: 'string' }, default: [], scope: 'resource' });
      expect(properties[`testo.filter.${key}`]?.['markdownDescription'], key).toContain('whole folder');
    }
  });
});
