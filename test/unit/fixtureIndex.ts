import { readdirSync, readFileSync } from 'node:fs';
import { loadPhpParser } from '../../src/discovery/phpParser';
import { WorkspaceIndex } from '../../src/discovery/workspaceIndex';

/** An index of every PHP file under [root], at any depth, keyed by [prefix] and the path relative to [root]. */
export async function fixtureIndex(root: string, prefix = ''): Promise<WorkspaceIndex> {
  const parser = await loadPhpParser({
    runtimeDirectory: 'node_modules/web-tree-sitter',
    grammar: 'node_modules/tree-sitter-php/tree-sitter-php.wasm',
  });
  const index = new WorkspaceIndex(parser);
  for (const path of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
    if (path.endsWith('.php')) {
      index.set(prefix + path.replaceAll('\\', '/'), readFileSync(`${root}/${path}`, 'utf8'));
    }
  }
  return index;
}
