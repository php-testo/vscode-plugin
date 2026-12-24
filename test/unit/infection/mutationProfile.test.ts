import { describe, expect, it } from 'vitest';
import {
  mutationCoverageFormats,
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
