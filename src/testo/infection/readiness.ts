import { statSync } from 'node:fs';
import * as path from 'node:path';
import type { RunManifest } from '../runManifest';

/** Why a process of a run cannot be mutated (spec S9, criterion 3). */
export type MissingReports = 'notFinished' | 'notPassed' | 'reports';

/** Whether a process of a run carries what Infection needs to skip its own test run (`KI:TestoInfectionReports.kt:34-43`). */
export type Readiness =
  | { readonly kind: 'ready'; readonly coverageXml: string; readonly junit: string }
  | { readonly kind: 'missing'; readonly missing: MissingReports };

/**
 * The readiness of process [index] of a run, its reports in [processFolder] (`<run folder>/p<index>`): the run is
 * complete and holds the process, which exited with 0 in a run that was not cancelled, and wrote
 * `coverage-xml/index.xml` and `junit.xml` there. Infection trusts the reports blindly, so a failing test would pass for
 * a killed mutant.
 */
export function readiness(
  manifest: RunManifest | undefined,
  index: number,
  processFolder: string,
  isFile: (file: string) => boolean = fileExists,
): Readiness {
  const process = manifest?.endedAt === undefined ? undefined : manifest.processes?.[index];
  if (manifest === undefined || process === undefined) {
    return { kind: 'missing', missing: 'notFinished' };
  }
  if (manifest.cancelled === true || process.exitCode !== 0) {
    return { kind: 'missing', missing: 'notPassed' };
  }
  const coverageXml = path.join(processFolder, 'coverage-xml');
  const junit = path.join(processFolder, 'junit.xml');
  if (!isFile(path.join(coverageXml, 'index.xml')) || !isFile(junit)) {
    return { kind: 'missing', missing: 'reports' };
  }
  return { kind: 'ready', coverageXml, junit };
}

/** What the user has to do to get a run mutation testing can start from (`B:175-178`). */
export function missingHint(missing: MissingReports): string {
  switch (missing) {
    case 'notFinished':
      return 'Mutation testing starts from a finished run with Coverage and the coverage-xml and JUnit reports on';
    case 'notPassed':
      return 'Mutation testing needs a run whose tests all passed';
    case 'reports':
      return 'Mutation testing needs a run with Coverage and the coverage-xml and JUnit reports on: run the tests with Coverage, or with Mutation to mutate right after they pass';
  }
}

const PROJECT_CANDIDATES = ['vendor/bin/infection', 'tools/infection/vendor/bin/infection', 'infection.phar', 'tools/infection.phar'];

/** Where Infection is looked for (criterion 4): next to the Testo binary first, then the usual spots under [cwd]. */
export function infectionCandidates(testoExecutable: string, cwd: string): string[] {
  const executable = testoExecutable.replace(/\\/g, '/');
  const slash = executable.lastIndexOf('/');
  const sibling = slash <= 0 ? [] : [`${executable.slice(0, slash)}/infection`];
  const root = cwd.replace(/\\/g, '/').replace(/\/+$/, '');
  return [...new Set([...sibling, ...PROJECT_CANDIDATES.map((candidate) => `${root}/${candidate}`)])];
}

/** The first of {@link infectionCandidates} that is a file; undefined when none is. */
export function findInfection(testoExecutable: string, cwd: string, isFile: (file: string) => boolean = fileExists): string | undefined {
  return infectionCandidates(testoExecutable, cwd).find(isFile);
}

/** The error when Infection is not found, with the paths tried (`B:179`). */
export function notFoundMessage(tried: readonly string[]): string {
  return `Infection is not installed where Testo looks for it:\n${tried.join('\n')}\nInstall it with: composer require --dev infection/infection testo/bridge-infection`;
}

function fileExists(file: string): boolean {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
}
