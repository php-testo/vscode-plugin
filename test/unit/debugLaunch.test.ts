import { describe, expect, it } from 'vitest';
import { buildInvocations } from '../../src/testo/commandLine';
import {
  debugEnvironment,
  debugPhpArguments,
  debugPort,
  debugSessionConfiguration,
} from '../../src/testo/debugLaunch';

// Criterion 2 of docs/specs/s3-debug.md, written out from the spec.
const XDEBUG_9003 = [
  '-dxdebug.mode=debug',
  '-dxdebug.start_with_request=yes',
  '-dxdebug.client_host=127.0.0.1',
  '-dxdebug.client_port=9003',
];

describe('debugPort', () => {
  it.each([
    [9003, 9003],
    [9100, 9100],
    [1, 1],
    [65535, 65535],
  ])('keeps the integer %s', (value, port) => {
    expect(debugPort(value)).toBe(port);
  });

  it.each([[0], [70000], [-1], [9003.5], ['x'], ['9100'], [''], [undefined], [null]])('falls back to 9003 for %s', (value) => {
    expect(debugPort(value)).toBe(9003);
  });
});

describe('debugPhpArguments', () => {
  it('puts the Xdebug settings between the interpreter and the script of a whole-file run', () => {
    const [testo] = buildInvocations([{ path: '/p/tests/ATest.php' }], '/p', { runnerOptions: ['-q', '-n', '--teamcity'] })
      .argumentLists;
    expect(debugPhpArguments(9003, 'vendor/bin/testo', testo ?? [])).toEqual([
      ...XDEBUG_9003,
      'vendor/bin/testo',
      'run',
      '-q',
      '-n',
      '--teamcity',
      '--path',
      'tests/ATest.php',
    ]);
  });

  it('keeps a filtered method run as the Run profile builds it', () => {
    const testo = ['run', '--teamcity', '--path', 'tests/ATest.php', '--filter', 'Tests\\ATest::adds'];
    expect(debugPhpArguments(9100, '/p/vendor/bin/testo', testo)).toEqual([
      '-dxdebug.mode=debug',
      '-dxdebug.start_with_request=yes',
      '-dxdebug.client_host=127.0.0.1',
      '-dxdebug.client_port=9100',
      '/p/vendor/bin/testo',
      'run',
      '--teamcity',
      '--path',
      'tests/ATest.php',
      '--filter',
      'Tests\\ATest::adds',
    ]);
  });

  it('gives each of the two processes of one folder the same settings', () => {
    const invocations = buildInvocations(
      [{ path: '/p/tests/ATest.php' }, { path: '/p/tests/BTest.php', symbol: '\\Tests\\BTest', member: 'adds' }],
      '/p',
      { runnerOptions: ['--teamcity'] },
    );
    const argv = invocations.argumentLists.map((testo) => debugPhpArguments(9003, 't', testo));
    expect(argv).toHaveLength(2);
    for (const [index, list] of argv.entries()) {
      expect(list.slice(0, 5)).toEqual([...XDEBUG_9003, 't']);
      expect(list.slice(5)).toEqual(invocations.argumentLists[index]);
    }
  });
});

describe('debugEnvironment', () => {
  it('sets XDEBUG_MODE and drops XDEBUG_CONFIG, keeping the rest', () => {
    const environment = debugEnvironment({ PATH: '/bin', XDEBUG_CONFIG: 'client_port=9000', XDEBUG_MODE: 'off' }, false);
    expect(environment).toEqual({ PATH: '/bin', XDEBUG_MODE: 'debug' });
  });

  it('does not change the environment it was given', () => {
    const inherited = { XDEBUG_CONFIG: 'client_port=9000' };
    debugEnvironment(inherited, false);
    expect(inherited).toEqual({ XDEBUG_CONFIG: 'client_port=9000' });
  });

  it('drops the variables in any case where names ignore case, as on Windows', () => {
    const environment = debugEnvironment({ Path: 'C:\\bin', Xdebug_Config: 'client_port=9000', xdebug_mode: 'off' }, true);
    expect(environment).toEqual({ Path: 'C:\\bin', XDEBUG_MODE: 'debug' });
  });

  it('keeps other-case names where names are case-sensitive', () => {
    const environment = debugEnvironment({ xdebug_config: 'x' }, false);
    expect(environment).toEqual({ xdebug_config: 'x', XDEBUG_MODE: 'debug' });
  });
});

describe('debugSessionConfiguration', () => {
  it('listens on 127.0.0.1 at the port with no program of its own', () => {
    expect(debugSessionConfiguration('run-7', 9100)).toEqual({
      type: 'php',
      request: 'launch',
      name: 'Testo debug',
      testoRunId: 'run-7',
      port: 9100,
      hostname: '127.0.0.1',
    });
  });
});
