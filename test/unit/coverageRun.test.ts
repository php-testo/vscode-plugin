import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { collectCoverage, type CoverageFiles, type CoverageProcess } from '../../src/coverage/coverageRun';
import { listedModules, listPhpModules, probeVerdict } from '../../src/coverage/moduleProbe';
import { StopSource } from '../../src/testo/debugRun';

const STARTED = 1_700_000_000_500;
/** The run start floored to the whole second: the oldest modification time that counts (criterion 7). */
const SECOND = 1_700_000_000_000;

const NO_COVERAGE = (folder: string): string =>
  `No coverage was collected for ${folder}. Testo needs Xdebug with XDEBUG_MODE=coverage, PCOV, or turbocov.`;
const NO_LINES = "Testo's coverage reports have no executed lines. If PCOV is loaded, Testo uses it even when pcov.enabled is off.";

function cobertura(lines: string): string {
  return `<coverage><sources><source>/w</source></sources><packages><package name="p"><classes><class name="m" filename="src/m.php"><lines>${lines}</lines></class></classes></package></packages></coverage>`;
}

/** Fake report files: each with its text and modification time. */
function files(entries: Record<string, { text: string; at?: number }>): CoverageFiles & { reads: string[] } {
  const reads: string[] = [];
  return {
    reads,
    modifiedAt: (path) => Promise.resolve(entries[path] === undefined ? undefined : (entries[path].at ?? STARTED)),
    read: (path) => {
      reads.push(path);
      const entry = entries[path];
      return entry === undefined ? Promise.reject(new Error(`ENOENT ${path}`)) : Promise.resolve(entry.text);
    },
  };
}

function testo(index: number, extra: Partial<CoverageProcess> = {}): CoverageProcess {
  return {
    folder: '/w',
    cwd: '/w',
    reports: [{ format: 'cobertura', path: `/runs/1/p${String(index)}/cobertura.xml` }],
    ran: true,
    engine: 'xdebug',
    benchOnly: false,
    ...extra,
  };
}

const notCancelled = (): boolean => false;

describe('collectCoverage (criteria 7, 13, 21-24)', () => {
  it('names turbocov.collect_paths when a turbocov run wrote no coverage (S16 criterion 7)', async () => {
    const collected = await collectCoverage({ startedAt: STARTED, processes: [testo(0, { engine: 'turbocov' })], cancelled: notCancelled }, files({}));
    expect(collected?.warnings).toEqual([
      'No coverage was collected for /w. turbocov needs turbocov.collect_paths: set testo.coverage.turbocovPaths or php.ini.',
    ]);
  });

  it('maps the files of a report written in a container to the host (S10 criterion 17)', async () => {
    const container = { cwd: '/app', toHost: (file: string): string => file.replace(/^\/app(?=\/|$)/, 'd:/git/proj') };
    const absolute = '<coverage><sources><source>/app/src</source></sources><packages><package name="p"><classes><class name="m" filename="m.php"><lines><line number="1" hits="1"/></lines></class><class name="n" filename="/app/lib/n.php"><lines><line number="2" hits="1"/></lines></class></classes></package></packages></coverage>';
    const relative = '<coverage><sources><source>src</source></sources><packages><package name="p"><classes><class name="k" filename="k.php"><lines><line number="3" hits="1"/></lines></class></classes></package></packages></coverage>';
    const fake = files({ '/runs/1/p0/cobertura.xml': { text: absolute }, '/runs/1/p1/cobertura.xml': { text: relative } });
    const process = (index: number): CoverageProcess => testo(index, { folder: 'd:/git/proj', cwd: 'd:/git/proj', container });
    const collected = await collectCoverage({ startedAt: STARTED, processes: [process(0), process(1)], cancelled: notCancelled }, fake);
    expect(collected?.files.map((file) => file.path).sort()).toEqual(['d:/git/proj/lib/n.php', 'd:/git/proj/src/k.php', 'd:/git/proj/src/m.php']);
  });

  it('maps the sources of a coverage-xml report written in a container to the host before it checks them (S10 criterion 17)', async () => {
    const container = { cwd: '/app', toHost: (file: string): string => file.replace(/^\/app(?=\/|$)/, 'd:/git/proj') };
    const fake = files({
      '/runs/1/p0/coverage-xml/index.xml': {
        text: '<phpunit><project source="/app"><directory name="/app"><file name="m.php" href="src/m.php.xml"/></directory></project></phpunit>',
      },
      [path.join('/runs/1/p0/coverage-xml', 'src/m.php.xml')]: { text: '<phpunit><file name="m.php"><coverage><line nr="2"><covered by="T::t"/></line></coverage></file></phpunit>' },
      'd:/git/proj/src/m.php': { text: '<?php' },
    });
    const process = testo(0, {
      folder: 'd:/git/proj',
      cwd: 'd:/git/proj',
      container,
      reports: [{ format: 'coverage-xml', path: '/runs/1/p0/coverage-xml/index.xml' }],
    });
    const collected = await collectCoverage({ startedAt: STARTED, processes: [process], cancelled: notCancelled }, fake);
    expect(collected?.files.map((file) => file.path)).toEqual(['d:/git/proj/src/m.php']);
  });

  it('reads a report written in a container whatever its time, since the container clock wrote it (S10 criterion 16)', async () => {
    const container = { cwd: '/w', toHost: (file: string): string => file };
    const fake = files({ '/runs/1/p0/cobertura.xml': { text: cobertura('<line number="1" hits="1"/>'), at: SECOND - 60_000 } });
    const collected = await collectCoverage({ startedAt: STARTED, processes: [testo(0, { container })], cancelled: notCancelled }, fake);
    expect(collected?.files.map((file) => file.path)).toEqual(['/w/src/m.php']);
  });

  it('reads the fresh flag report of each process and merges them', async () => {
    const fake = files({
      '/runs/1/p0/cobertura.xml': { text: cobertura('<line number="1" hits="1"/><line number="2" hits="0"/>') },
      '/runs/1/p1/cobertura.xml': { text: cobertura('<line number="2" hits="1"/>'), at: SECOND },
    });
    const collected = await collectCoverage({ startedAt: STARTED, processes: [testo(0), testo(1)], cancelled: notCancelled }, fake);
    expect(collected?.files.map((file) => [file.path, [...file.lines]])).toEqual([
      ['/w/src/m.php', [[1, { executed: true }], [2, { executed: true }]]],
    ]);
    expect(collected?.warnings).toEqual([]);
    expect(collected?.output).toEqual([]);
  });

  it('skips a report older than the run start floored to the second', async () => {
    const fake = files({ '/runs/1/p0/cobertura.xml': { text: cobertura('<line number="1" hits="1"/>'), at: SECOND - 1 } });
    const collected = await collectCoverage({ startedAt: STARTED, processes: [testo(0)], cancelled: notCancelled }, fake);
    expect(fake.reads).toEqual([]);
    expect(collected?.files).toEqual([]);
    expect(collected?.warnings).toEqual([NO_COVERAGE('/w')]);
  });

  it('drops files outside the folder of the process or under its vendor/', async () => {
    const report = `<coverage><sources><source>.</source></sources><packages><package name="p"><classes>
      <class name="a" filename="src/a.php"><lines><line number="1" hits="1"/></lines></class>
      <class name="v" filename="vendor/x/v.php"><lines><line number="1" hits="1"/></lines></class>
      <class name="o" filename="/elsewhere/o.php"><lines><line number="1" hits="1"/></lines></class>
    </classes></package></packages></coverage>`;
    const fake = files({ '/runs/1/p0/cobertura.xml': { text: report } });
    const collected = await collectCoverage({ startedAt: STARTED, processes: [testo(0)], cancelled: notCancelled }, fake);
    expect(collected?.files.map((file) => file.path)).toEqual(['/w/src/a.php']);
  });

  it('warns for the folder whose processes ran and wrote no report, and not for the other', async () => {
    const fake = files({ '/runs/1/p0/cobertura.xml': { text: cobertura('<line number="1" hits="1"/>') } });
    const processes = [testo(0), testo(1, { folder: '/v', cwd: '/v' }), testo(2, { folder: '/v', cwd: '/v' })];
    const collected = await collectCoverage({ startedAt: STARTED, processes, cancelled: notCancelled }, fake);
    expect(collected?.warnings).toEqual([NO_COVERAGE('/v')]);
  });

  it('gives no missing-report warning for a folder with a process that did not run Testo, or with no report flag', async () => {
    const fake = files({});
    const processes = [
      testo(0, { ran: false }),
      testo(1),
      testo(2, { folder: '/v', cwd: '/v', reports: [] }),
    ];
    const collected = await collectCoverage({ startedAt: STARTED, processes, cancelled: notCancelled }, fake);
    expect(collected?.warnings).toEqual([]);
  });

  it('reads a Clover report and a coverage-xml report through its index.xml, and merges them with Cobertura', async () => {
    const fake = files({
      '/runs/1/p0/cobertura.xml': { text: cobertura('<line number="1" hits="0"/><line number="2" hits="0"/>') },
      '/runs/1/p0/clover.xml': { text: '<coverage><project><file name="/w/src/m.php"><line num="3" type="stmt" count="0"/></file></project></coverage>' },
      '/runs/1/p0/coverage-xml/index.xml': {
        text: '<phpunit><project source="/w"><directory name="/w"><file name="m.php" href="src/m.php.xml"><totals><lines total="3"/></totals></file></directory></project></phpunit>',
      },
      [path.join('/runs/1/p0/coverage-xml', 'src/m.php.xml')]: { text: '<phpunit><file name="m.php"><coverage><line nr="2"><covered by="T::t"/></line></coverage></file></phpunit>' },
      '/w/src/m.php': { text: '<?php' },
    });
    const reports = [
      { format: 'cobertura' as const, path: '/runs/1/p0/cobertura.xml' },
      { format: 'clover' as const, path: '/runs/1/p0/clover.xml' },
      { format: 'coverage-xml' as const, path: '/runs/1/p0/coverage-xml/index.xml' },
    ];
    const collected = await collectCoverage({ startedAt: STARTED, processes: [testo(0, { reports })], cancelled: notCancelled }, fake);
    const [file] = collected?.files ?? [];
    expect(file?.path).toBe('/w/src/m.php');
    expect([...(file?.lines ?? [])]).toEqual([
      [1, { executed: false }],
      [2, { executed: true }],
      [3, { executed: false }],
    ]);
    expect(file?.totals).toBe(3);
    expect([...(file?.tests.get(2) ?? [])]).toEqual(['T::t']);
    expect(collected?.warnings).toEqual([]);
  });

  it('reads a report announced by testo.php for a format with no flag report, and not one the flags already write (18)', async () => {
    const fake = files({
      '/runs/1/p0/cobertura.xml': { text: cobertura('<line number="1" hits="1"/>') },
      '/w/build/cobertura.xml': { text: cobertura('<line number="9" hits="1"/>') },
      '/w/build/clover.xml': { text: '<coverage><project><file name="/w/src/m.php"><line num="5" type="stmt" count="1"/></file></project></coverage>' },
    });
    const announced = [
      { format: 'cobertura', candidates: ['/w/build/cobertura.xml'] },
      { format: 'clover', candidates: ['/elsewhere/clover.xml', '/w/build/clover.xml'] },
      { format: 'html', candidates: ['/w/build/html/index.html'] },
    ];
    const collected = await collectCoverage({ startedAt: STARTED, processes: [testo(0, { announced })], cancelled: notCancelled }, fake);
    expect([...(collected?.files[0]?.lines.keys() ?? [])]).toEqual([1, 5]);
    expect(fake.reads).toEqual(['/runs/1/p0/cobertura.xml', '/w/build/clover.xml']);
  });

  it('counts an announced report as written for a folder without report flags', async () => {
    const fake = files({ '/w/build/cobertura.xml': { text: cobertura('<line number="2" hits="1"/>') } });
    const announced = [{ format: 'cobertura', candidates: ['/w/build/cobertura.xml'] }];
    const process = testo(0, { reports: [], announced });
    const collected = await collectCoverage({ startedAt: STARTED, processes: [process], cancelled: notCancelled }, fake);
    expect([...(collected?.files[0]?.lines.keys() ?? [])]).toEqual([2]);
    expect(collected?.warnings).toEqual([]);
  });

  it('warns once when every report has no executed line, with xdebug and a target that is no bench', async () => {
    const empty = cobertura('<line number="1" hits="0"/>');
    const fake = files({ '/runs/1/p0/cobertura.xml': { text: empty }, '/runs/1/p1/cobertura.xml': { text: empty } });
    const collected = await collectCoverage({ startedAt: STARTED, processes: [testo(0), testo(1)], cancelled: notCancelled }, fake);
    expect(collected?.warnings).toEqual([NO_LINES]);
  });

  it('counts executed lines of files it does not show, such as vendor/', async () => {
    const report = `<coverage><sources><source>/w</source></sources><packages><package name="p"><classes>
      <class name="a" filename="src/a.php"><lines><line number="1" hits="0"/></lines></class>
      <class name="v" filename="vendor/x/v.php"><lines><line number="1" hits="1"/></lines></class>
    </classes></package></packages></coverage>`;
    const collected = await collectCoverage(
      { startedAt: STARTED, processes: [testo(0)], cancelled: notCancelled },
      files({ '/runs/1/p0/cobertura.xml': { text: report } }),
    );
    expect(collected?.warnings).toEqual([]);
  });

  it('gives no executed-lines warning for PCOV, for a run of benches only, or with one executed line', async () => {
    const empty = cobertura('<line number="1" hits="0"/>');
    const run = async (processes: CoverageProcess[], extra: Record<string, { text: string }> = {}): Promise<readonly string[] | undefined> =>
      (await collectCoverage({ startedAt: STARTED, processes, cancelled: notCancelled }, files({ '/runs/1/p0/cobertura.xml': { text: empty }, ...extra })))
        ?.warnings;
    expect(await run([testo(0, { engine: 'pcov' })])).toEqual([]);
    expect(await run([testo(0, { benchOnly: true })])).toEqual([]);
    expect(await run([testo(0), testo(1)], { '/runs/1/p1/cobertura.xml': { text: cobertura('<line number="1" hits="1"/>') } })).toEqual([]);
  });

  it('writes the path and error of a broken report to the output, and uses the others', async () => {
    const fake = files({
      '/runs/1/p0/cobertura.xml': { text: '<coverage><packages>' },
      '/runs/1/p1/cobertura.xml': { text: cobertura('<line number="3" hits="1"/>') },
    });
    const collected = await collectCoverage({ startedAt: STARTED, processes: [testo(0), testo(1)], cancelled: notCancelled }, fake);
    expect(collected?.output).toHaveLength(1);
    expect(collected?.output[0]).toMatch(/^Cannot read the coverage report \/runs\/1\/p0\/cobertura\.xml: .+/);
    expect(collected?.files.map((file) => file.path)).toEqual(['/w/src/m.php']);
    expect(collected?.warnings).toEqual([]);
  });

  it('writes a report that cannot be read to the output', async () => {
    const fake = files({ '/runs/1/p0/cobertura.xml': { text: '' } });
    fake.read = () => Promise.reject(new Error('EACCES'));
    const collected = await collectCoverage({ startedAt: STARTED, processes: [testo(0)], cancelled: notCancelled }, fake);
    expect(collected?.output).toEqual(['Cannot read the coverage report /runs/1/p0/cobertura.xml: EACCES']);
  });

  it('gives nothing when the run is cancelled, also while its reports are parsed', async () => {
    const fake = files({
      '/runs/1/p0/cobertura.xml': { text: cobertura('<line number="1" hits="1"/>') },
      '/runs/1/p1/cobertura.xml': { text: cobertura('<line number="1" hits="1"/>') },
    });
    let cancel = false;
    const reading = fake.read.bind(fake);
    fake.read = (path) => {
      cancel = true;
      return reading(path);
    };
    expect(await collectCoverage({ startedAt: STARTED, processes: [testo(0), testo(1)], cancelled: () => cancel }, fake)).toBeUndefined();
    expect(fake.reads).toEqual(['/runs/1/p0/cobertura.xml']);
    expect(await collectCoverage({ startedAt: STARTED, processes: [testo(0)], cancelled: () => true }, files({}))).toBeUndefined();
  });
});

describe('the module probe (criterion 27)', () => {
  // `php -m` of PHP 8.4 with Xdebug on Windows (abridged).
  const XDEBUG = '[PHP Modules]\r\nCore\r\nctype\r\nxdebug\r\nzlib\r\n\r\n[Zend Modules]\r\nXdebug\r\n';

  it('reads the module names', () => {
    expect(listedModules(XDEBUG)).toEqual(new Set(['core', 'ctype', 'xdebug', 'zlib']));
  });

  it('lets the folder run when the engine is loaded', () => {
    expect(probeVerdict({ kind: 'listed', output: XDEBUG }, 'xdebug', 'php')).toEqual({ kind: 'run' });
    expect(probeVerdict({ kind: 'listed', output: '[PHP Modules]\npcov\n' }, 'pcov', 'php')).toEqual({ kind: 'run' });
  });

  it('refuses the folder when the engine is not loaded', () => {
    expect(probeVerdict({ kind: 'listed', output: XDEBUG }, 'pcov', 'C:\\php\\php.exe')).toEqual({
      kind: 'refuse',
      message: 'Cannot collect coverage: PCOV is not loaded in C:\\php\\php.exe.',
    });
    expect(probeVerdict({ kind: 'listed', output: '[PHP Modules]\nCore\n' }, 'xdebug', 'php')).toEqual({
      kind: 'refuse',
      message: 'Cannot collect coverage: Xdebug is not loaded in php.',
    });
  });

  it('refuses the folder with the start error when PHP does not start', () => {
    expect(probeVerdict({ kind: 'cannotStart', reason: 'spawn php8 ENOENT' }, 'xdebug', 'php8')).toEqual({
      kind: 'refuse',
      message: 'Could not start php8: spawn php8 ENOENT. Set testo.php to the PHP interpreter.',
    });
  });

  it('only warns on any other failure of the probe', () => {
    expect(probeVerdict({ kind: 'failed', reason: 'exit code 255' }, 'xdebug', 'php')).toEqual({
      kind: 'warn',
      message: 'Cannot list the PHP modules of php (exit code 255), so the coverage run goes on unchecked.',
    });
  });
});

// Spec S16, criteria 4 and 5.
describe('the module probe for turbocov', () => {
  it('lets the folder run when turbocov is loaded', () => {
    expect(probeVerdict({ kind: 'listed', output: '[PHP Modules]\nCore\nturbocov\n' }, 'turbocov', 'php')).toEqual({ kind: 'run' });
  });

  it('refuses the folder when turbocov is not loaded', () => {
    expect(probeVerdict({ kind: 'listed', output: '[PHP Modules]\nCore\npcov\n' }, 'turbocov', '/usr/bin/php')).toEqual({
      kind: 'refuse',
      message: 'Cannot collect coverage: turbocov is not loaded in /usr/bin/php.',
    });
  });

  it('warns and runs when Xdebug is loaded next to turbocov', () => {
    const output = '[PHP Modules]\nCore\nturbocov\nxdebug\n\n[Zend Modules]\nXdebug\n';
    expect(probeVerdict({ kind: 'listed', output }, 'turbocov', '/usr/bin/php')).toEqual({
      kind: 'warn',
      message: 'turbocov cannot collect while Xdebug is loaded in /usr/bin/php; Testo falls back to PCOV or Xdebug.',
    });
  });
});

describe('listPhpModules', () => {
  it('gives the output of a probe that exits 0', async () => {
    // A stand-in interpreter that prints a module list whatever it is given.
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'testo-modules-'));
    const script = path.join(directory, 'php.cjs');
    fs.writeFileSync(script, "process.stdout.write('[PHP Modules]\\nxdebug\\n');\n");
    expect(await listPhpModules(process.execPath, directory, [script])).toEqual({ kind: 'listed', output: '[PHP Modules]\nxdebug\n' });
  });

  it('reads a non-zero exit code as another failure', async () => {
    // Node refuses the option `-m` and exits non-zero.
    expect((await listPhpModules(process.execPath, os.tmpdir()))?.kind).toBe('failed');
  });

  it('stops the probe and gives undefined when the run is cancelled, without waiting for its timeout', async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'testo-modules-'));
    const script = path.join(directory, 'php.cjs');
    fs.writeFileSync(script, 'setTimeout(() => {}, 60000);\n');
    const stop = new StopSource();
    const started = Date.now();
    const probe = listPhpModules(process.execPath, directory, [script], stop.token);
    setTimeout(() => {
      stop.stop();
    }, 200);
    expect(await probe).toBeUndefined();
    expect(Date.now() - started).toBeLessThan(10_000);
  });

  it('gives undefined at once for a run cancelled before the probe', async () => {
    const stop = new StopSource();
    stop.stop();
    expect(await listPhpModules(process.execPath, os.tmpdir(), [], stop.token)).toBeUndefined();
  });

  it('reads an interpreter that cannot be started as cannotStart', async () => {
    expect((await listPhpModules(path.join(os.tmpdir(), 'no-such-php', 'php'), os.tmpdir()))?.kind).toBe('cannotStart');
  });
});
