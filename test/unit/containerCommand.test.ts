import { describe, expect, it } from 'vitest';
import {
  containerCwdWarning,
  DEBUG_UNDER_PREFIX,
  debugRefusal,
  jobRefusal,
  hostProbe,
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

  it('gives the record of criterion 24 under a prefix: the prefix as set, the mappings, the echo and the container cwd', () => {
    const command = processCommand({ ...base, prefix: ['docker', 'exec', '-w', '${containerCwd}', 'c1'], cwd: 'd:/git/project/sub' });
    expect(command.container).toEqual({
      prefix: ['docker', 'exec', '-w', '${containerCwd}', 'c1'],
      mappings: [{ host: 'd:/git/project', container: '/app' }],
      echo: `docker exec -w /app/sub c1 sh -c 'echo $$ > "$1"; shift; exec "$@"' testo /app/.testo-staging/r1/p0.pid php /app/vendor/bin/testo run -q -n --teamcity --path tests/ATest.php`,
      cwd: '/app/sub',
    });
  });

  it('gives the record of criterion 24 with mappings only, and none without a prefix and mappings', () => {
    expect(processCommand({ ...base, prefix: [] }).container).toEqual({
      prefix: [],
      mappings: [{ host: 'd:/git/project', container: '/app' }],
      echo: `php /app/vendor/bin/testo run -q -n --teamcity --path tests/ATest.php`,
      cwd: '/app',
    });
    expect(processCommand({ ...base, prefix: [], mapper: new PathMapper([], true) }).container).toBeUndefined();
  });

  it('records a prefix without mappings with the host cwd as the container cwd', () => {
    const command = processCommand({ ...base, prefix: ['docker', 'exec', 'c1'], mapper: new PathMapper([], true) });
    expect(command.container?.mappings).toEqual([]);
    expect(command.container?.cwd).toBe('d:/git/project');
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

  it('gives the host PHP the settings\' env on top of the inherited one, and a container client no environment', () => {
    const settings = { commandPrefix: [] as string[], phpOptions: ['-n'], env: { APP_ENV: 'test' } };
    expect(hostProbe(settings, 'php', '/app', { PATH: '/bin' }, false)).toEqual({ file: 'php', leading: ['-n'], environment: { PATH: '/bin', APP_ENV: 'test' } });
    expect(hostProbe({ ...settings, env: {} }, 'php', '/app', { PATH: '/bin' }, false)).toEqual({ file: 'php', leading: ['-n'] });
    expect(hostProbe({ ...settings, commandPrefix: COMPOSE }, 'php8.4', '/app', { PATH: '/bin' }, false)).toEqual({
      file: 'docker',
      leading: ['compose', 'exec', '-T', '-w', '/app', 'app', 'env', 'APP_ENV=test', 'php8.4', '-n'],
    });
  });
});

// Spec S21, criterion 5: a job of any kind, a CodeLens scope rerun as well as a run of tests, is refused before any
// process by its preset, and a Debug job under a command prefix as a Debug run of tests is.
describe('jobRefusal (spec S21, criterion 5)', () => {
  const PREFIX = [['docker', 'exec', 'c1']];

  it('refuses a Debug job under a prefix', () => {
    expect(jobRefusal('debug', undefined, PREFIX)).toBe('Debugging through testo.commandPrefix is not supported yet.');
  });

  it('lets a Run, Coverage or Mutation job under a prefix start', () => {
    for (const kind of ['run', 'coverage', 'mutation'] as const) {
      expect(jobRefusal(kind, undefined, PREFIX)).toBeUndefined();
    }
  });

  it('gives the preset\'s refusal first, in every kind', () => {
    for (const kind of ['run', 'debug', 'coverage', 'mutation'] as const) {
      expect(jobRefusal(kind, 'The preset refuses.', PREFIX)).toBe('The preset refuses.');
    }
  });
});
