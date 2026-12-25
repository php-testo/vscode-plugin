import { describe, expect, it } from 'vitest';
import type { MutationRunInfo } from '../../../src/testo/infection/archive';
import { MutationRun, type MutantStatus } from '../../../src/testo/infection/model';
import { endNotice } from '../../../src/testo/infection/runEnd';

// Spec S9 criteria 9, 11, 12 with the texts of `TestoBundle.properties:182-185,189,300`: what the user hears when a
// mutation run ends, and what the view tells of a failed one.

function run(statuses: readonly MutantStatus[]): MutationRun {
  const result = new MutationRun();
  result.files.push({
    nodeId: 'f',
    name: 'A.php',
    path: '/app/A.php',
    mutants: statuses.map((status, index) => ({ nodeId: String(index), file: '/app/A.php', mutatorClass: 'Plus', mutator: 'Plus', hash: String(index), status, finished: true })),
  });
  return result;
}

function info(overrides: Partial<MutationRunInfo> = {}): MutationRunInfo {
  return { title: 'All tests', startedAt: 1, finishedAt: 2, exitCode: 0, stopped: false, rerunStopped: false, unconfirmedAt: 0, localPaths: new Map(), fingerprints: new Map(), ...overrides };
}

describe('the end of a mutation run (spec S9, criteria 9, 11, 12)', () => {
  it('tells the score of a finished run under its title, offering the view', () => {
    expect(endNotice({ run: run(['killed', 'escaped', 'killed']), info: info(), outcome: { kind: 'exited', exitCode: 0 }, fate: 'keep' }, 'All tests')).toEqual({
      severity: 'info',
      text: 'Mutation testing: All tests. MSI 66%, 1 escaped of 3 mutants',
    });
  });

  it('tells a stopped run as stopped', () => {
    expect(endNotice({ run: run(['killed']), info: info({ stopped: true }), outcome: { kind: 'stopped', exitCode: null }, fate: 'keep' }, 'All tests').text).toBe(
      'Mutation testing: All tests. Stopped',
    );
  });

  it('warns that a stop could not be confirmed', () => {
    const notice = endNotice({ run: run([]), info: info({ stopped: true, unconfirmedReason: 'taskkill exited with 1' }), outcome: { kind: 'unconfirmed', reason: 'taskkill exited with 1' }, fate: 'keep' }, 'All tests');
    expect(notice).toEqual({
      severity: 'warning',
      text: 'Could not confirm that Infection has stopped: taskkill exited with 1. Its temporary files are kept. Use Stop to try again.',
    });
  });

  it('gives a run that ended before its first mutant as an error, left out of the history', () => {
    expect(endNotice({ run: run([]), info: info({ exitCode: 1 }), outcome: { kind: 'exited', exitCode: 1 }, fate: 'discard' }, 'All tests')).toEqual({
      severity: 'error',
      text: 'Infection exited with code 1 before mutating anything.',
      failure: { detail: 'Infection exited with code 1 before mutating anything.', discarded: true },
      actions: ['showOutput', 'checkSetup'],
    });
  });

  it('names the missing Testo adapter when Infection does not know the test framework (spec S13, criterion 18)', () => {
    const failed = run([]);
    // Infection 0.35.12 without testo/bridge-infection (`src/TestFramework/Factory.php:195`).
    failed.appendLog('  Invalid name of test framework "testo". Available names are: phpunit, phpspec, codeception  ');
    const notice = endNotice({ run: failed, info: info({ exitCode: 1 }), outcome: { kind: 'exited', exitCode: 1 }, fate: 'discard' }, 'All tests');
    const text = 'Infection exited with code 1 before mutating anything. The Testo adapter testo/bridge-infection is missing.';
    expect(notice).toEqual({ severity: 'error', text, failure: { detail: text, discarded: true }, actions: ['showOutput', 'checkSetup'] });
  });

  it('gives a run that could not start its reason', () => {
    const reason = 'spawn php ENOENT';
    expect(endNotice({ run: run([]), info: info({ exitCode: null, failureReason: reason }), outcome: { kind: 'notStarted', reason }, fate: 'discard' }, 'All tests')).toEqual({
      severity: 'error',
      text: reason,
      failure: { detail: reason, discarded: true },
      actions: ['showOutput', 'checkSetup'],
    });
  });
});
