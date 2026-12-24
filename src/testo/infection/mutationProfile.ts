import type { CoverageFormat, CoverageSettings } from '../../coverage/settings';
import type { ManifestProcess, RunManifest } from '../runManifest';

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

/** The coverage settings of a Mutation-profile run: coverage-xml forced, the user's report flags dropped from the options. */
export function mutationCoverageSettings(settings: CoverageSettings): CoverageSettings {
  return { ...settings, formats: mutationCoverageFormats(settings.formats), options: mutationRunnerOptions(settings.options) };
}

/** {@link ONE_PROCESS_PER_FOLDER} for «Mutate» on a run whose workspace folder had more than one process (criterion 2). */
export function manifestRefusal(manifest: Pick<RunManifest, 'processes'>): string | undefined {
  const counts = new Map<string, number>();
  for (const process of manifest.processes ?? []) {
    counts.set(process.folder, (counts.get(process.folder) ?? 0) + 1);
  }
  return planRefusal([...counts.values()]);
}

/**
 * Why «Mutate» does not start for [process] of a kept run (criterion 2; spec S10, criterion 24): its coverage holds
 * paths as the run saw them, in a container or on the host, so Infection must run where the run did.
 * [prefixNow] is the prefix under the run's recorded named profile, when it still exists.
 */
export function containerRefusal(process: ManifestProcess | undefined, prefixNow: readonly string[]): string | undefined {
  if (process === undefined) {
    return undefined;
  }
  const then = (process.container?.prefix.length ?? 0) > 0;
  const now = prefixNow.length > 0;
  if (then === now) {
    return undefined;
  }
  return then
    ? 'Mutation testing: this run ran under testo.commandPrefix and Infection would run without it. Set testo.commandPrefix as for that run, or run the tests again.'
    : 'Mutation testing: this run ran without testo.commandPrefix and Infection would run under it. Clear testo.commandPrefix as for that run, or run the tests again.';
}
