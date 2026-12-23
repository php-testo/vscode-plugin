import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkXdebug } from '../../src/testo/xdebugCheck';

describe('checkXdebug', () => {
  it('reads exit code 0 of `--ri xdebug` as loaded', async () => {
    // A stand-in interpreter that exits 0 whatever it is given, as PHP does when Xdebug is loaded.
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'testo-xdebug-'));
    const script = path.join(directory, 'php.cjs');
    fs.writeFileSync(script, 'process.exit(0);\n');
    expect(await checkXdebug(process.execPath, [script])).toBe('loaded');
  });

  it('reads a non-zero exit code as missing', async () => {
    // Node refuses the option `--ri` and exits non-zero, as PHP does for an extension that is not present.
    expect(await checkXdebug(process.execPath)).toBe('missing');
  });

  it('reads an interpreter that cannot be started as cannotStart', async () => {
    expect(await checkXdebug(path.join(os.tmpdir(), 'no-such-php', 'php'))).toBe('cannotStart');
  });
});
