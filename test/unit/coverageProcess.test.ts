import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { coverageProcess, type CoverageProcessInput } from '../../src/coverage/coverageProcess';
import { coverageSettings } from '../../src/coverage/settings';
import type { TestLocation } from '../../src/testo/locationHint';

const P = path.join('/storage', 'runs', '1', 'p0');
const DEFAULTS = coverageSettings({ formats: undefined, level: undefined, engine: undefined, options: undefined, turbocovPaths: undefined });
const TEST: TestLocation = { path: '/app/tests/CalcTest.php', symbol: '\\App\\CalcTest', member: 'adds' };
const BENCH: TestLocation = { path: '/app/tests/CalcTest.php', symbol: '\\App\\CalcTest', member: 'sumBench' };
const KINDS: Record<string, readonly string[]> = { adds: ['test'], sumBench: ['bench'] };

function input(overrides: Partial<CoverageProcessInput> = {}): CoverageProcessInput {
  return {
    folder: '/app',
    cwd: '/app',
    settings: DEFAULTS,
    targets: [TEST],
    kindsOf: (location) => (location.member === undefined ? undefined : KINDS[location.member]),
    processFolder: P,
    testoVersion: '0.10.41',
    environment: { PATH: '/bin' },
    platform: 'linux',
    ...overrides,
  };
}

describe('coverageProcess', () => {
  it('gives the arguments, the engine environment and the reports of a process with a run folder', () => {
    const started = coverageProcess(input());
    expect(started.testoArguments).toEqual([
      `--coverage-cobertura=${path.join(P, 'cobertura.xml')}`,
      `--coverage-xml=${path.join(P, 'coverage-xml')}`,
      '--coverage-level=branch',
      '--type=!bench',
    ]);
    expect(started.phpArguments).toEqual([]);
    expect(started.environment).toEqual({ PATH: '/bin', XDEBUG_MODE: 'coverage' });
    // Under testo.commandPrefix these go through env inside the wrapper (S10 criterion 11).
    expect(started.variables).toEqual({ XDEBUG_MODE: 'coverage' });
    expect(started.notes).toEqual([]);
    expect(started.exited(true)).toEqual({
      folder: '/app',
      cwd: '/app',
      reports: [
        { format: 'cobertura', path: path.join(P, 'cobertura.xml') },
        { format: 'coverage-xml', path: path.join(P, 'coverage-xml', 'index.xml') },
      ],
      ran: true,
      engine: 'xdebug',
      benchOnly: false,
      announced: [],
    });
  });

  it('falls back to a bare --coverage with no report, and says so, when the run has no folder (finding 5)', () => {
    const started = coverageProcess(input({ processFolder: undefined }));
    expect(started.testoArguments).toEqual(['--coverage', '--type=!bench']);
    expect(started.notes).toEqual([
      'The run folder could not be made, so Testo writes no coverage report for /app and no coverage is shown.',
    ]);
    expect(started.exited(true).reports).toEqual([]);
  });

  it('names no output path under a prefix either when the run has no folder', () => {
    const started = coverageProcess(input({ processFolder: undefined, container: { cwd: '/srv', toHost: (file) => file } }));
    expect(started.testoArguments).toEqual(['--coverage', '--type=!bench']);
  });

  it('leaves out --type=!bench when any target is a bench, and counts the process bench-only when all are', () => {
    const mixed = coverageProcess(input({ targets: [TEST, BENCH] }));
    expect(mixed.testoArguments).not.toContain('--type=!bench');
    expect(mixed.exited(true).benchOnly).toBe(false);

    const benches = coverageProcess(input({ targets: [BENCH] }));
    expect(benches.exited(true).benchOnly).toBe(true);
  });

  it('leaves out --type=!bench when the process gets --type bench from a profile (S11 criterion 9)', () => {
    expect(coverageProcess(input({ targets: [TEST], profileTypes: ['bench'] })).testoArguments).not.toContain('--type=!bench');
    expect(coverageProcess(input({ targets: [TEST], profileTypes: ['!bench'] })).testoArguments).toContain('--type=!bench');
  });

  it('counts a process with no target as not bench-only', () => {
    expect(coverageProcess(input({ targets: [] })).exited(false)).toMatchObject({ ran: false, benchOnly: false });
  });

  it('names the outputs as the container sees them under a prefix, and reads them back from the run folder (S10 criterion 18)', () => {
    const started = coverageProcess(input({ containerFolder: '/app/.testo-staging/r1/p0' }));
    expect(started.testoArguments.slice(0, 2)).toEqual([
      '--coverage-cobertura=/app/.testo-staging/r1/p0/cobertura.xml',
      '--coverage-xml=/app/.testo-staging/r1/p0/coverage-xml',
    ]);
    expect(started.exited(true).reports).toEqual([
      { format: 'cobertura', path: path.join(P, 'cobertura.xml') },
      { format: 'coverage-xml', path: path.join(P, 'coverage-xml', 'index.xml') },
    ]);
  });

  it('adds the PCOV switch before the script and keeps the inherited environment for PCOV and none', () => {
    const pcov = coverageProcess(input({ settings: { ...DEFAULTS, engine: 'pcov' } }));
    expect(pcov.phpArguments).toEqual(['-dpcov.enabled=1']);
    expect(pcov.environment).toBeUndefined();
    expect(pcov.variables).toEqual({});
    expect(coverageProcess(input({ settings: { ...DEFAULTS, engine: 'none' } })).environment).toBeUndefined();
  });

  it('passes turbocov its paths, and its branch mode at the level sent, with no Xdebug variable (S16 criteria 2, 3)', () => {
    const settings = { ...DEFAULTS, engine: 'turbocov', turbocovPaths: ['src', 'lib'], level: 'path' } as const;
    const turbocov = coverageProcess(input({ settings }));
    expect(turbocov.phpArguments).toEqual(['-dturbocov.collect_paths=src:lib', '-dturbocov.branches=1']);
    expect(turbocov.environment).toBeUndefined();
    expect(turbocov.variables).toEqual({});
    expect(coverageProcess(input({ settings, testoVersion: '0.10.40' })).phpArguments).toEqual(['-dturbocov.collect_paths=src:lib']);
  });

  it('records the reports the process announced, with the path relative to its working directory as a second choice', () => {
    const started = coverageProcess(input());
    started.announce({ format: 'clover', path: '/tmp/build/clover.xml', relativePath: 'build/clover.xml' });
    started.announce({ format: 'cobertura', path: '/app/build/cobertura.xml' });
    expect(started.exited(true).announced).toEqual([
      { format: 'clover', candidates: ['/tmp/build/clover.xml', path.join('/app', 'build/clover.xml')] },
      { format: 'cobertura', candidates: ['/app/build/cobertura.xml'] },
    ]);
  });

  it('looks for a report announced in a container where the host can read it (S10 criterion 16)', () => {
    const started = coverageProcess(input());
    const container = {
      stagingFolder: '/srv/.testo-staging/r1/p0',
      processFolder: '/storage/runs/r1/p0',
      toHost: (name: string): string => name.replace(/^\/srv(?=\/|$)/, '/app'),
    };
    started.announce({ format: 'clover', path: '/srv/.testo-staging/r1/p0/clover.xml', relativePath: 'clover.xml' }, container);
    expect(started.exited(true).announced).toEqual([
      {
        format: 'clover',
        candidates: ['/storage/runs/r1/p0/clover.xml', '/app/.testo-staging/r1/p0/clover.xml', '/srv/.testo-staging/r1/p0/clover.xml', path.join('/app', 'clover.xml')],
      },
    ]);
  });

  // A real Testo 0.10 coverage-xml run of the fixture workspace from d:/… names every file by a slug such as
  // D__git_…_src_math.php.xml, because Xdebug reports D:\… and Testo's root test is case-sensitive; from D:/… it
  // writes src/math.php.xml (spec S6, risks: drive-letter case).
  it('starts Testo on Windows from the working directory with an upper-case drive letter, and keeps it elsewhere', () => {
    expect(coverageProcess(input({ cwd: 'd:/work/app', platform: 'win32' })).cwd).toBe('D:/work/app');
    expect(coverageProcess(input({ cwd: '/work/app', platform: 'win32' })).cwd).toBe('/work/app');
    expect(coverageProcess(input({ cwd: 'd:/work/app', platform: 'linux' })).cwd).toBe('d:/work/app');
  });
});
