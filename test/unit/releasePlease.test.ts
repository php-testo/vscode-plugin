import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '../..');
const read = (path: string): string => readFileSync(join(root, path), 'utf8');

/** The text of one job of a workflow, from its key to the next job's. */
const job = (workflow: string, name: string): string => {
  const start = workflow.indexOf(`\n  ${name}:\n`);
  expect(start).toBeGreaterThan(-1);
  const end = workflow.slice(start + 1).search(/\n {2}[\w-]+:\n/);
  return end === -1 ? workflow.slice(start) : workflow.slice(start, start + 1 + end);
};

// Every test here must also pass on the tree a release pull request produces (version, manifest and changelog
// written by release-please), since the release run checks that tree before it publishes.
describe('releases through release-please', () => {
  const config = JSON.parse(read('release-please-config.json')) as Record<string, unknown> & {
    packages: Record<string, Record<string, unknown>>;
  };
  const manifest = JSON.parse(read('.release-please-manifest.json')) as Record<string, string>;
  const released = manifest['.'] !== undefined;

  it('tags a release with its bare version, and proposes 0.1.0 while there is no release yet', () => {
    expect(config).toMatchObject({ 'include-v-in-tag': false, 'include-component-in-tag': false, 'initial-version': '0.1.0' });
    expect(config.packages['.']).toMatchObject({ 'release-type': 'node', 'package-name': 'testo-vscode', 'changelog-path': 'CHANGELOG.md' });
    expect(config).not.toHaveProperty('release-as');
    expect(config.packages['.']).not.toHaveProperty('release-as');
  });

  it('starts the first release after a full commit hash, as release-please compares it whole', () => {
    expect(config['bootstrap-sha']).toMatch(/^[0-9a-f]{40}$/);
  });

  it('keeps an empty manifest until the first release, then the version of package.json', () => {
    const version = (JSON.parse(read('package.json')) as { version: string }).version;
    expect(manifest).toEqual(released ? { '.': version } : {});
  });

  it('runs on 1.x and publishes only the release it created, from the released commit', () => {
    const workflow = read('.github/workflows/release.yml');
    expect(workflow).toContain('  push:\n    branches: [1.x]\n');
    expect(workflow).toContain('          target-branch: 1.x\n');
    expect(workflow).not.toMatch(/tags:/);
    expect(workflow).toContain('uses: googleapis/release-please-action@v5');
    expect(workflow.match(/if: needs\.release-please\.outputs\.release_created == 'true'/g)).toHaveLength(4);
    expect(workflow.match(/ref: \$\{\{ needs\.release-please\.outputs\.sha \}\}/g)).toHaveLength(2);
    expect(workflow).toContain('name: testo-vscode-${{ needs.release-please.outputs.sha }}');
    expect(workflow).not.toContain('github.sha');
  });

  // Both stores take the run's GitHub OIDC token instead of a stored access token (Trusted Publishing): Azure DevOps
  // retires the global tokens the Marketplace took on 2027-01-27.
  it('publishes the one VSIX to both stores through Trusted Publishing, a rerun passing over a published version', () => {
    const workflow = read('.github/workflows/release.yml');
    expect(workflow).not.toMatch(/_PAT\b|secrets\./);
    expect(job(workflow, 'publish')).not.toContain('id-token');
    const stores: [string, string][] = [
      ['open-vsx', 'npx --yes "ovsx@$OVSX_VERSION" publish --packagePath testo-vscode.vsix --skip-duplicate --trusted-publishing\n'],
      ['marketplace', 'npx --yes "@vscode/vsce@$VSCE_VERSION" publish --packagePath testo-vscode.vsix --skip-duplicate --oidc\n'],
    ];
    for (const [name, command] of stores) {
      const text = job(workflow, name);
      expect(text).toContain('    needs: [release-please, publish]\n');
      expect(text).toContain("    if: needs.release-please.outputs.release_created == 'true'\n");
      expect(text).toContain('    permissions:\n      contents: read\n      id-token: write\n');
      expect(text).toContain('name: testo-vscode-${{ needs.release-please.outputs.sha }}\n');
      expect(text).toContain(command);
    }
    expect(workflow).toMatch(/^ {2}OVSX_VERSION: '\d+\.\d+\.\d+'$/m);
    expect(workflow).toMatch(/^ {2}VSCE_VERSION: '\d+\.\d+\.\d+'$/m);
  });

  it('checks every push to 1.x, the branch release.yml releases from', () => {
    expect(read('.github/workflows/ci.yml')).toContain('  push:\n    branches: [1.x]\n');
  });

  it('checks and packages the commit release.yml names', () => {
    const ci = read('.github/workflows/ci.yml');
    expect(ci.match(/ref: \$\{\{ inputs\.ref \|\| github\.sha \}\}/g)).toHaveLength(2);
    expect(ci).toContain('name: testo-vscode-${{ inputs.ref || github.sha }}');
  });

  // 0.1.0 went out by hand (tag v0.1.0, Open VSX) before release-please: its notes need their own heading, or
  // release-please puts them under the next version's entry.
  it.runIf(released)('keeps the published 0.1.0 notes under their own heading below the changelog title', () => {
    const changelog = read('CHANGELOG.md');
    expect(changelog.startsWith('# Changelog\n')).toBe(true);
    expect(changelog).toMatch(/^## 0\.1\.0 \(2026-12-24\)\n\nThe first preview \(alpha\) release/m);
  });

  it.runIf(!released)('leaves the changelog title and the 0.1.0 heading to release-please until the first release', () => {
    const changelog = read('CHANGELOG.md');
    expect(changelog.startsWith('The first preview (alpha) release')).toBe(true);
    expect(changelog).not.toMatch(/^#{1,3} v?[0-9[]/m);
    expect(changelog).not.toMatch(/^# /m);
  });
});
