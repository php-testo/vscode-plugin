import { describe, expect, it } from 'vitest';
import {
  containerRefusal,
  mutationCoverageFormats,
  mutationCoverageSettings,
  manifestRefusal,
  mutationRunnerOptions,
  ONE_PROCESS_PER_FOLDER,
  planRefusal,
} from '../../../src/testo/infection/mutationProfile';

describe('planRefusal (spec S9, criterion 1, Q2)', () => {
  it('lets a run with one process in each folder through', () => {
    expect(planRefusal([1, 1])).toBeUndefined();
  });

  it('refuses a run when a folder would get two processes', () => {
    expect(planRefusal([1, 2])).toBe('Mutation testing needs a selection that runs as one Testo process per workspace folder.');
    expect(ONE_PROCESS_PER_FOLDER).toBe('Mutation testing needs a selection that runs as one Testo process per workspace folder.');
  });

  it('lets a folder with no process through: it has nothing to mutate', () => {
    expect(planRefusal([0, 1])).toBeUndefined();
  });
});

describe('mutationRunnerOptions (Q8)', () => {
  it('drops the user\'s --coverage-xml and --log-junit, in both forms, so the p<N> flags win', () => {
    expect(
      mutationRunnerOptions(['--stop-on-failure', '--coverage-xml=build/xml', '--log-junit', 'build/junit.xml', '--log-junit=x.xml', '--coverage-xml', 'y']),
    ).toEqual(['--stop-on-failure']);
  });

  it('keeps a bare flag followed by another option, and every other option', () => {
    expect(mutationRunnerOptions(['--log-junit', '--teamcity', '--coverage-xml-other'])).toEqual(['--teamcity', '--coverage-xml-other']);
  });
});

describe('mutationCoverageFormats (criterion 1)', () => {
  it('adds coverage-xml to the formats the settings ask for', () => {
    expect(mutationCoverageFormats(['cobertura'])).toEqual(['cobertura', 'coverage-xml']);
  });

  it('keeps the formats as they are when coverage-xml is one of them', () => {
    expect(mutationCoverageFormats(['coverage-xml', 'clover'])).toEqual(['coverage-xml', 'clover']);
  });
});

describe('manifestRefusal («Mutate» on a run, criterion 2)', () => {
  const process = (folder: string) => ({ folder, cwd: '/' + folder, command: [], exitCode: 0 });

  it('refuses a run whose folder had two processes', () => {
    expect(manifestRefusal({ processes: [process('a'), process('b'), process('a')] })).toBe(ONE_PROCESS_PER_FOLDER);
  });

  it('lets one process per folder through, and a run with no processes recorded (readiness tells why)', () => {
    expect(manifestRefusal({ processes: [process('a'), process('b')] })).toBeUndefined();
    expect(manifestRefusal({})).toBeUndefined();
  });
});

describe('containerRefusal («Mutate» on a run, criterion 2; spec S10, criterion 24)', () => {
  const container = { prefix: ['docker', 'compose', 'exec', 'php'], mappings: [{ host: 'D:/app', container: '/app' }], echo: 'php vendor/bin/testo', cwd: '/app' };
  const process = (launch?: typeof container) => ({ folder: 'app', cwd: 'D:/app', command: ['php'], exitCode: 0, ...(launch === undefined ? {} : { container: launch }) });

  it('refuses a run made under a command prefix when none is set now, and a run made without one when one is set', () => {
    expect(containerRefusal(process(container), [])).toBe(
      'Mutation testing: this run ran under testo.commandPrefix and Infection would run without it. Set testo.commandPrefix as for that run, or run the tests again.',
    );
    expect(containerRefusal(process(), ['docker', 'compose', 'exec', 'php'])).toBe(
      'Mutation testing: this run ran without testo.commandPrefix and Infection would run under it. Clear testo.commandPrefix as for that run, or run the tests again.',
    );
  });

  it('lets both run under a prefix or both without, and a run with mappings only', () => {
    expect(containerRefusal(process(container), ['docker', 'exec', 'php'])).toBeUndefined();
    expect(containerRefusal(process(), [])).toBeUndefined();
    expect(containerRefusal(process({ ...container, prefix: [] }), [])).toBeUndefined();
    expect(containerRefusal(undefined, [])).toBeUndefined();
  });
});

describe('mutationCoverageSettings (criterion 1: the forced reports win over the user\'s)', () => {
  it('adds coverage-xml and drops the report flags of testo.coverage.options, keeping the rest', () => {
    const settings = { formats: ['clover'] as const, level: 'line' as const, engine: 'xdebug' as const, options: ['--coverage-xml=build/xml', '--stop-on-failure'], turbocovPaths: ['src'] };
    expect(mutationCoverageSettings(settings)).toEqual({ formats: ['clover', 'coverage-xml'], level: 'line', engine: 'xdebug', options: ['--stop-on-failure'], turbocovPaths: ['src'] });
  });
});
