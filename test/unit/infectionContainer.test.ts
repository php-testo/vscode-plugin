import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { infectionContainer } from '../../src/testo/infection/container';
import { PathMapper } from '../../src/testo/pathMapping';

const COMPOSE = ['docker', 'compose', 'exec', '-T', '-w', '${containerCwd}', 'app'];
const mapper = new PathMapper([{ host: 'd:/git/project', container: '/app' }], true);
const base = {
  prefix: COMPOSE,
  php: 'php',
  phpOptions: ['-d', 'memory_limit=-1'],
  executable: 'd:/git/project/vendor/bin/infection',
  mapper,
  cwd: 'd:/git/project',
  runId: 'r1',
  processIndex: 0,
};

// Spec S10, criterion 21: Infection runs under the same prefix and wrapper, its executable mapped to the container.
describe('infectionContainer', () => {
  it('runs Infection through the prefix and the pid wrapper, with the executable mapped', () => {
    const command = infectionContainer(base).command(['--threads=max', '--coverage=/app/.testo-staging/r1/p0/infection/5/coverage'], 5);
    expect(command.file).toBe('docker');
    expect(command.args).toEqual([
      'compose', 'exec', '-T', '-w', '/app', 'app',
      'sh', '-c', 'echo $$ > "$1"; shift; exec "$@"', 'testo', '/app/.testo-staging/r1/p0/infection/5/infection.pid',
      'php', '-d', 'memory_limit=-1', '/app/vendor/bin/infection',
      '--threads=max', '--coverage=/app/.testo-staging/r1/p0/infection/5/coverage',
    ]);
    expect(command.container?.prefix).toEqual(COMPOSE);
  });

  it('passes the extension variables through env under the prefix', () => {
    const command = infectionContainer({ ...base, variables: { XDEBUG_MODE: 'off' } }).command([], 5);
    expect(command.args.slice(11, 13)).toEqual(['env', 'XDEBUG_MODE=off']);
  });

  it('maps host paths into the container and a mutant file back, and drops a file outside every mapping', () => {
    const container = infectionContainer(base);
    expect(container.toInterpreter('d:/git/project/runs/r1/p0/infection/5/index.html')).toBe('/app/runs/r1/p0/infection/5/index.html');
    expect(container.toHost('/app/src/Math.php')).toBe('d:/git/project/src/Math.php');
    expect(container.toHost('/usr/share/php/Vendor.php')).toBeUndefined();
  });

  // Spec S10, criteria 13, 21: a stop runs the kill script through the prefix with the pid the wrapper wrote.
  it('stops Infection in the container with the pid from its pid file', async () => {
    const spawned: { file: string; args: readonly string[] }[] = [];
    const read: string[] = [];
    const container = infectionContainer({
      ...base,
      readText: (file) => {
        read.push(file);
        return '4242\n';
      },
      spawnKill: (file, args) => {
        spawned.push({ file, args });
      },
    });
    const pid = await container.stop?.(new Promise(() => undefined), 5);
    expect(pid).toBe('4242');
    expect(read).toEqual(['d:/git/project/.testo-staging/r1/p0/infection/5/infection.pid']);
    expect(spawned).toEqual([
      { file: 'docker', args: ['compose', 'exec', '-T', '-w', '/app', 'app', 'sh', '-c', 'kill -TERM -"$1" 2>/dev/null || kill -TERM "$1"', 'testo', '4242'] },
    ]);
  });

  it('kills nothing when the process closed before its wrapper wrote a pid', async () => {
    const spawned: string[] = [];
    const container = infectionContainer({ ...base, readText: () => undefined, spawnKill: (file) => { spawned.push(file); } });
    expect(await container.stop?.(Promise.resolve(), 5)).toBeUndefined();
    expect(spawned).toEqual([]);
  });

  // Spec S10, criteria 18-19, 21: a run folder the container cannot reach is staged under .testo-staging and comes back.
  describe('staging', () => {
    const temp = (): string => fs.mkdtempSync(path.join(os.tmpdir(), 'testo-infection-')).replaceAll('\\', '/');

    const containerFor = (project: string): ReturnType<typeof infectionContainer> =>
      infectionContainer({ ...base, cwd: project, mapper: new PathMapper([{ host: project, container: '/app' }], true) });
    const pidFile = (project: string, startedAt = 5): string => `${project}/.testo-staging/r1/p0/infection/${String(startedAt)}/infection.pid`;

    it('writes into the run folder itself when the container reaches it, and leaves no staging folder behind', () => {
      const project = temp();
      const staging = containerFor(project).staging;
      const runDir = `${project}/runs/r1/p0/infection/5`;
      expect(staging?.outputDir(runDir, 5)).toBe(runDir);
      expect(fs.readFileSync(`${project}/.testo-staging/.gitignore`, 'utf8')).toBe('*\n');
      fs.writeFileSync(pidFile(project), '42\n');

      expect(staging?.collect(runDir, runDir, 5)).toEqual([]);
      expect(fs.existsSync(`${project}/.testo-staging`)).toBe(false);
    });

    it('stages Infection under .testo-staging, ignored by Git, when the run folder is under no mapping, then copies the report and log back', () => {
      const project = temp();
      const storage = temp();
      const staging = containerFor(project).staging;
      const runDir = `${storage}/runs/r1/p0/infection/5`;
      fs.mkdirSync(runDir, { recursive: true });

      const outputDir = staging?.outputDir(runDir, 5) ?? '';
      expect(outputDir.toLowerCase()).toBe(`${project}/.testo-staging/r1/p0/infection/5`.toLowerCase());
      expect(fs.readFileSync(`${project}/.testo-staging/.gitignore`, 'utf8')).toBe('*\n');
      fs.writeFileSync(pidFile(project), '42\n');
      fs.mkdirSync(`${outputDir}/coverage`, { recursive: true });
      fs.writeFileSync(`${outputDir}/coverage/junit.xml`, '<testsuites/>');
      fs.writeFileSync(`${outputDir}/report.html`, '<html/>');
      fs.writeFileSync(`${outputDir}/mutations.log`, 'Escaped mutants:');

      expect(staging?.collect(runDir, outputDir, 5)).toEqual([]);
      expect(fs.readFileSync(`${runDir}/report.html`, 'utf8')).toBe('<html/>');
      expect(fs.readFileSync(`${runDir}/mutations.log`, 'utf8')).toBe('Escaped mutants:');
      expect(fs.existsSync(`${runDir}/coverage`)).toBe(false);
      expect(fs.existsSync(`${project}/.testo-staging`)).toBe(false);
    });

    it('copies back only the outputs Infection wrote', () => {
      const project = temp();
      const staging = containerFor(project).staging;
      const runDir = `${temp()}/infection/5`;
      fs.mkdirSync(runDir, { recursive: true });
      const outputDir = staging?.outputDir(runDir, 5) ?? '';
      fs.writeFileSync(`${outputDir}/mutations.log`, '');

      expect(staging?.collect(runDir, outputDir, 5)).toEqual([]);
      expect(fs.existsSync(`${runDir}/report.html`)).toBe(false);
      expect(fs.existsSync(`${runDir}/mutations.log`)).toBe(true);
      expect(fs.existsSync(`${project}/.testo-staging`)).toBe(false);
    });

    // Criterion 20: a file that cannot be copied is named and stays, with the folders that hold it.
    it('names a staged output it cannot copy back and keeps it', () => {
      const project = temp();
      const staging = containerFor(project).staging;
      const runDir = `${temp()}/gone/infection/5`;
      const outputDir = staging?.outputDir(runDir, 5) ?? '';
      fs.writeFileSync(`${outputDir}/report.html`, '<html/>');

      const warnings = staging?.collect(runDir, outputDir, 5) ?? [];
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toMatch(/^Could not copy r1\/p0\/infection\/5\/report\.html from \.testo-staging: .+\.$/);
      expect(fs.existsSync(`${outputDir}/report.html`)).toBe(true);
    });

    // Criterion 21: the coverage copy is an input, deleted once Infection exited, even when a report stays.
    it('deletes the staged coverage copy when an output cannot be copied back', () => {
      const project = temp();
      const staging = containerFor(project).staging;
      const runDir = `${temp()}/gone/infection/5`;
      const outputDir = staging?.outputDir(runDir, 5) ?? '';
      fs.mkdirSync(`${outputDir}/coverage`, { recursive: true });
      fs.writeFileSync(`${outputDir}/coverage/junit.xml`, '<testsuites/>');
      fs.writeFileSync(`${outputDir}/report.html`, '<html/>');

      expect(staging?.collect(runDir, outputDir, 5)).toHaveLength(1);
      expect(fs.existsSync(`${outputDir}/coverage`)).toBe(false);
      expect(fs.existsSync(`${outputDir}/report.html`)).toBe(true);
    });

    // Criteria 13, 19, 21: each mutation run of one Testo process has its own pid file.
    it('gives each mutation run of a process its own pid file, and collects only its own', async () => {
      const project = temp();
      const read: string[] = [];
      const container = infectionContainer({
        ...base,
        cwd: project,
        mapper: new PathMapper([{ host: project, container: '/app' }], true),
        readText: (file) => {
          read.push(file);
          return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : undefined;
        },
        spawnKill: () => undefined,
      });
      const staging = container.staging;
      const runDir = `${project}/runs/r1/p0/infection`;
      staging?.outputDir(`${runDir}/5`, 5);
      staging?.outputDir(`${runDir}/6`, 6);
      expect(container.command([], 5).args).toContain('/app/.testo-staging/r1/p0/infection/5/infection.pid');
      expect(container.command([], 6).args).toContain('/app/.testo-staging/r1/p0/infection/6/infection.pid');
      fs.writeFileSync(pidFile(project, 5), '41\n');
      fs.writeFileSync(pidFile(project, 6), '42\n');

      expect(staging?.collect(`${runDir}/5`, `${runDir}/5`, 5)).toEqual([]);
      expect(fs.existsSync(pidFile(project, 5))).toBe(false);
      expect(await container.stop?.(new Promise(() => undefined), 6)).toBe('42');
      expect(read.map((file) => file.toLowerCase())).toEqual([pidFile(project, 6).toLowerCase()]);
    });

    it('leaves the staged files of another mutation run of the same process alone', () => {
      const project = temp();
      const staging = containerFor(project).staging;
      const runDir = `${temp()}/infection/5`;
      fs.mkdirSync(runDir, { recursive: true });
      const other = staging?.outputDir(`${temp()}/infection/6`, 6) ?? '';
      fs.writeFileSync(`${other}/mutations.log`, 'still running');
      const outputDir = staging?.outputDir(runDir, 5) ?? '';

      staging?.collect(runDir, outputDir, 5);
      expect(fs.readFileSync(`${other}/mutations.log`, 'utf8')).toBe('still running');
      expect(fs.existsSync(outputDir)).toBe(false);
    });
  });

  it('is the host command as it is without a prefix or mappings', () => {
    const container = infectionContainer({ ...base, prefix: [], mapper: new PathMapper([], true) });
    const command = container.command(['--threads=max'], 5);
    expect(command.file).toBe('php');
    expect(command.args).toEqual(['-d', 'memory_limit=-1', 'd:/git/project/vendor/bin/infection', '--threads=max']);
    expect(command.container).toBeUndefined();
    expect(container.toHost('/somewhere/File.php')).toBe('/somewhere/File.php');
    expect(container.stop).toBeUndefined();
    expect(container.staging).toBeUndefined();
  });
});
