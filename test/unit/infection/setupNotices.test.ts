import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TOOLBAR_COMMANDS } from '../../../src/panel/protocol';
import { NO_PROCESS_NOTICE, NOTICE_ACTION_LABELS, readinessNotice, RERUN_WITH_MUTATION_COMMAND } from '../../../src/testo/infection/setupNotices';

// Spec S13, criteria 16-18: the notices that send the user to the mutation setup, with the texts of the spec.

describe('mutation setup notices (spec S13, criteria 16-18)', () => {
  it('shows a readiness hint as a warning with Rerun with Mutation and Check Setup (criterion 16)', () => {
    expect(readinessNotice('Mutation testing: Unit. Mutation testing needs a run whose tests all passed.')).toEqual({
      severity: 'warning',
      text: 'Mutation testing: Unit. Mutation testing needs a run whose tests all passed.',
      actions: ['rerunWithMutation', 'checkSetup'],
    });
  });

  it('tells a Mutation profile run whose coverage run started no process why nothing happened (criterion 17)', () => {
    expect(NO_PROCESS_NOTICE).toEqual({
      severity: 'warning',
      text: 'Mutation testing did not start: the coverage run started no Testo process. Test Results says why.',
      actions: ['checkSetup'],
    });
  });

  it('labels the buttons as the spec names them', () => {
    expect(NOTICE_ACTION_LABELS).toEqual({ rerunWithMutation: 'Rerun with Mutation', checkSetup: 'Check Setup', showOutput: 'Show Output' });
  });
});

describe('«Rerun with Mutation» (spec S13, criteria 8, 16)', () => {
  it('runs the Rerun command of the Mutation kind that the extension contributes', () => {
    const manifest = JSON.parse(readFileSync('package.json', 'utf8')) as { contributes: { commands: { command: string }[] } };
    expect(manifest.contributes.commands.map((each) => each.command)).toContain(RERUN_WITH_MUTATION_COMMAND);
    expect(TOOLBAR_COMMANDS).toContain(RERUN_WITH_MUTATION_COMMAND);
  });
});
