import type { CoverageFormat } from '../../coverage/settings';

/** Why a run of the Mutation profile, or «Mutate» on a run, does not start (spec S9, criterion 1; Q2). */
export const ONE_PROCESS_PER_FOLDER = 'Mutation testing needs a selection that runs as one Testo process per workspace folder.';

/** The flags whose reports Infection reads; under the Mutation profile the extension's own `p<N>` paths win (Q8). */
const REPORT_FLAGS = ['--coverage-xml', '--log-junit'];

/**
 * {@link ONE_PROCESS_PER_FOLDER} when a workspace folder of the plan would get more than one Testo process, given the
 * process count of each folder: Infection takes one coverage folder, so one mutation run belongs to one process.
 */
export function planRefusal(processCounts: readonly number[]): string | undefined {
  return processCounts.some((count) => count > 1) ? ONE_PROCESS_PER_FOLDER : undefined;
}

/** [options] without the user's `--coverage-xml` and `--log-junit`, as `flag=value` or as a flag and its value. */
export function mutationRunnerOptions(options: readonly string[]): string[] {
  const kept: string[] = [];
  for (let index = 0; index < options.length; index++) {
    const option = options[index] ?? '';
    if (REPORT_FLAGS.some((flag) => option.startsWith(`${flag}=`))) {
      continue;
    }
    if (REPORT_FLAGS.includes(option)) {
      if (!(options[index + 1] ?? '-').startsWith('-')) {
        index++;
      }
      continue;
    }
    kept.push(option);
  }
  return kept;
}

/** The coverage formats of a Mutation-profile run: the user's, with coverage-xml, which Infection reads. */
export function mutationCoverageFormats(formats: readonly CoverageFormat[]): CoverageFormat[] {
  return formats.includes('coverage-xml') ? [...formats] : [...formats, 'coverage-xml'];
}
