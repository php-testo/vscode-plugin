import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const manifest = JSON.parse(readFileSync(join(__dirname, '../../package.json'), 'utf8')) as {
  extensionKind?: unknown;
  contributes: { configuration: { properties: Record<string, Record<string, unknown>> } };
};
const properties = manifest.contributes.configuration.properties;

describe('package.json for S10', () => {
  it('runs the extension where the workspace is (criterion 23)', () => {
    expect(manifest.extensionKind).toEqual(['workspace']);
  });

  it('contributes testo.commandPrefix as a string array per folder (criterion 1)', () => {
    expect(properties['testo.commandPrefix']).toMatchObject({ type: 'array', items: { type: 'string' }, default: [], scope: 'resource' });
  });

  it('says the prefix must pass its arguments on unchanged, as docker compose exec does and ssh does not (criterion 1)', () => {
    const description = String(properties['testo.commandPrefix']?.['markdownDescription']);
    expect(description).toContain('must pass its arguments on unchanged, as `docker compose exec` does');
    expect(description).toContain('`ssh` does not');
  });

  it('says that debugging through a prefix is not supported yet, and promises nothing about Coverage', () => {
    const description = String(properties['testo.commandPrefix']?.['markdownDescription']);
    expect(description).toContain('Debugging through a prefix is not supported yet.');
    expect(description).not.toContain('Coverage');
  });

  it('contributes testo.pathMappings as host and container pairs per folder (criterion 1)', () => {
    expect(properties['testo.pathMappings']).toMatchObject({
      type: 'array',
      items: {
        type: 'object',
        properties: { host: { type: 'string' }, container: { type: 'string' } },
        required: ['host', 'container'],
      },
      default: [],
      scope: 'resource',
    });
  });
});
