import { describe, expect, it } from 'vitest';
import {
  containerCwdWarning,
  COVERAGE_UNDER_PREFIX,
  coverageRefusal,
  DEBUG_UNDER_PREFIX,
  debugRefusal,
  prefixStartError,
  probeCommand,
  processCommand,
  readCommandPrefix,
  WRAPPER_SCRIPT,
} from '../../src/testo/containerCommand';
import { PathMapper } from '../../src/testo/pathMapping';

const COMPOSE = ['docker', 'compose', 'exec', '-T', '-w', '${containerCwd}', 'app'];
const mapper = new PathMapper([{ host: 'd:/git/project', container: '/app' }], true);
const base = {
  php: 'php',
  phpOptions: [],
  script: 'd:/git/project/vendor/bin/testo',
  testoArguments: ['run', '-q', '-n', '--teamcity', '--path', 'tests/ATest.php'],
  mapper,
  cwd: 'd:/git/project',
  pidFile: 'd:/git/project/.testo-staging/r1/p0.pid',
};

describe('processCommand', () => {
  it('runs PHP through the prefix and the pid wrapper, with the container paths', () => {
    // The case of OT:TestoLaunchCommandTest.kt:89-100 with the extension's paths and the wrapper of criterion 9.
    const command = processCommand({ ...base, prefix: COMPOSE });
    expect(command.file).toBe('docker');
    expect(command.args).toEqual([
      'compose',
      'exec',
      '-T',
      '-w',
      '/app',
      'app',
      'sh',
      '-c',
      'echo $$ > "$1"; shift; exec "$@"',
      'testo',
      '/app/.testo-staging/r1/p0.pid',
      'php',
      '/app/vendor/bin/testo',
      'run',
      '-q',
      '-n',
      '--teamcity',
      '--path',
      'tests/ATest.php',
    ]);
    expect(WRAPPER_SCRIPT).toBe('echo $$ > "$1"; shift; exec "$@"');
  });

  it('echoes the whole command, prefix and wrapper included', () => {
    expect(processCommand({ ...base, prefix: ['docker', 'exec', 'c1'] }).echo).toBe(
      `docker exec c1 sh -c 'echo $$ > "$1"; shift; exec "$@"' testo /app/.testo-staging/r1/p0.pid php /app/vendor/bin/testo run -q -n --teamcity --path tests/ATest.php`,
    );
  });

  it('quotes each argument in the echo as a shell would read it', () => {
    const command = processCommand({
      ...base,
      prefix: ['ssh', 'host', ''],
      variables: { A: 'b c', B: "it's" },
      testoArguments: ['--filter', 'a|b', '--path', 'tests/x-y_z.php'],
    });
    expect(command.echo).toBe(
      `ssh host '' sh -c 'echo $$ > "$1"; shift; exec "$@"' testo /app/.testo-staging/r1/p0.pid env 'A=b c' 'B=it'\\''s' php /app/vendor/bin/testo --filter 'a|b' --path tests/x-y_z.php`,
    );
  });

  it('puts PHP options between testo.php and the script, and keeps testo.php as written', () => {
    const command = processCommand({ ...base, prefix: ['docker', 'exec', 'c1'], php: 'php8.4', phpOptions: ['-dpcov.enabled=1'] });
    expect(command.args.slice(7)).toEqual(['php8.4', '-dpcov.enabled=1', '/app/vendor/bin/testo', 'run', '-q', '-n', '--teamcity', '--path', 'tests/ATest.php']);
  });

  it('replaces ${containerCwd} with the mapped working directory of each folder', () => {
    const two = new PathMapper(
      [
        { host: '/w/api', container: '/srv/api' },
        { host: '/w/web', container: '/srv/web' },
      ],
      false,
    );
    const inFolder = (cwd: string): readonly string[] =>
      processCommand({ ...base, prefix: ['x', '--cd=${containerCwd}/sub', '${containerCwd}'], mapper: two, cwd, script: `${cwd}/t`, pidFile: `${cwd}/p.pid` }).args;
    expect(inFolder('/w/api').slice(0, 2)).toEqual(['--cd=/srv/api/sub', '/srv/api']);
    expect(inFolder('/w/web').slice(0, 2)).toEqual(['--cd=/srv/web/sub', '/srv/web']);
  });

  it('passes variables through env inside the wrapper', () => {
    const command = processCommand({ ...base, prefix: ['docker', 'exec', 'c1'], variables: { XDEBUG_MODE: 'coverage', A: 'b c' } });
    expect(command.args.slice(7, 11)).toEqual(['env', 'XDEBUG_MODE=coverage', 'A=b c', 'php']);
  });

  it('starts PHP as before without a prefix, with the script mapped when mappings are set', () => {
    const plain = processCommand({ ...base, prefix: [], mapper: new PathMapper([], true) });
    expect(plain.file).toBe('php');
    expect(plain.args).toEqual(['d:/git/project/vendor/bin/testo', ...base.testoArguments]);
    expect(plain.echo).toBe(`php d:/git/project/vendor/bin/testo ${base.testoArguments.join(' ')}`);
    const mapped = processCommand({ ...base, prefix: [], php: 'my-wrapper', phpOptions: ['-dx=1'] });
    expect(mapped.file).toBe('my-wrapper');
    expect(mapped.args).toEqual(['-dx=1', '/app/vendor/bin/testo', ...base.testoArguments]);
  });

  it('adds no env without a prefix: the variables stay in the process environment', () => {
    const plain = processCommand({ ...base, prefix: [], variables: { XDEBUG_MODE: 'coverage' } });
    expect(plain.args).not.toContain('env');
  });
});

describe('readCommandPrefix', () => {
  it('takes a string array and nothing else', () => {
    expect(readCommandPrefix(COMPOSE)).toEqual({ prefix: COMPOSE });
    expect(readCommandPrefix(undefined)).toEqual({ prefix: [] });
    expect(readCommandPrefix([])).toEqual({ prefix: [] });
  });

  it('ignores a value that is not a string array, with a warning', () => {
    const problem = 'testo.commandPrefix is ignored: it must be an array of strings, such as ["docker", "compose", "exec", "app"].';
    expect(readCommandPrefix('docker compose exec app')).toEqual({ prefix: [], problem });
    expect(readCommandPrefix(['docker', 3, 'exec'])).toEqual({ prefix: [], problem });
    expect(readCommandPrefix({ docker: true })).toEqual({ prefix: [], problem });
  });

  it('ignores a prefix whose first element is blank, with a warning', () => {
    expect(readCommandPrefix(['  ', 'exec'])).toEqual({
      prefix: [],
      problem: 'testo.commandPrefix is ignored: its first element must name a program.',
    });
  });
});

describe('containerCwdWarning', () => {
  it('warns when mappings are set and no element names ${containerCwd}', () => {
    expect(containerCwdWarning(['docker', 'exec', 'c1'], mapper)).toBe(
      'testo.commandPrefix has no ${containerCwd}: Testo runs in the container\'s default directory.',
    );
  });

  it('is quiet with ${containerCwd}, without mappings or without a prefix', () => {
    expect(containerCwdWarning(COMPOSE, mapper)).toBeUndefined();
    expect(containerCwdWarning(['docker', 'exec', 'c1'], new PathMapper([], false))).toBeUndefined();
    expect(containerCwdWarning([], mapper)).toBeUndefined();
  });
});

describe('prefixStartError', () => {
  it('names the client that could not start', () => {
    expect(prefixStartError(COMPOSE, 'spawn docker ENOENT')).toBe(
      'Could not start docker: spawn docker ENOENT. Check testo.commandPrefix.',
    );
  });
});

describe('debugRefusal', () => {
  it('refuses a debug run when any folder of it has a prefix', () => {
    expect(debugRefusal([[], ['docker', 'exec', 'c1']])).toBe(DEBUG_UNDER_PREFIX);
    expect(DEBUG_UNDER_PREFIX).toBe('Debugging through testo.commandPrefix is not supported yet.');
  });

  it('lets a debug run without prefixes start', () => {
    expect(debugRefusal([[], []])).toBeUndefined();
  });
});

describe('coverageRefusal (stopgap until S10.2 criteria 11, 12, 17)', () => {
  it('refuses a Coverage run when any folder of it has a prefix', () => {
    expect(coverageRefusal([[], ['docker', 'exec', 'c1']])).toBe(COVERAGE_UNDER_PREFIX);
    expect(COVERAGE_UNDER_PREFIX).toBe('Coverage through testo.commandPrefix is not supported yet.');
  });

  it('lets a Coverage run without prefixes start', () => {
    expect(coverageRefusal([[], []])).toBeUndefined();
  });
});

describe('probeCommand (criterion 12)', () => {
  it('runs <prefix> <testo.php> -m with ${containerCwd} replaced', () => {
    expect(probeCommand(COMPOSE, 'php8.4', '/app')).toEqual({
      file: 'docker',
      leading: ['compose', 'exec', '-T', '-w', '/app', 'app', 'php8.4'],
    });
  });

  it('runs testo.php itself without a prefix', () => {
    expect(probeCommand([], 'php', '/app')).toEqual({ file: 'php', leading: [] });
  });
});
