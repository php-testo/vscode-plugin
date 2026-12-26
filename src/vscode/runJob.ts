import * as vscode from 'vscode';
import type { CopyOutcomes } from '../testo/abstractRuns';
import type { StartedTests } from '../testo/debugRun';
import { extensionVersion } from '../testo/extensionVersion';
import { installedTestoVersion } from '../testo/installedVersion';
import type { TestLocation } from '../testo/locationHint';
import type { TestoProfile } from '../testo/profiles';
import type { HistoryProfile } from '../testo/retention';
import { fanOut, type RunObserver } from '../testo/runObserver';
import type { RunScope } from '../testo/runScope';
import type { RunStaging } from '../testo/staging';
import type { CoverageJob } from './coverage';
import type { ReportRun } from './reports';
import { runPathsOf } from './runPaths';
import { readSettings, type ProfileValues } from './settings';

/** One run of a request: its targets by folder; `processes` numbers its processes across its folders. */
export interface RunJob {
  readonly request: vscode.TestRunRequest;
  readonly run: vscode.TestRun;
  readonly byFolder: Map<vscode.WorkspaceFolder, TestLocation[] | undefined>;
  readonly started: StartedTests<vscode.TestItem>;
  /** The outcomes of the copies of the abstract items the request holds. */
  readonly copies: CopyOutcomes;
  readonly processes: { next: number };
  /** The named profile, or the preset, every folder of the run uses (spec S11, criterion 7; spec S14, criterion 7). */
  readonly profile?: TestoProfile;
  /** A built-in run: the profile of each folder that has an active preset (spec S14, criteria 12, 12a). */
  readonly folderProfiles?: ReadonlyMap<vscode.WorkspaceFolder, TestoProfile>;
  /** The preset file of each folder in {@link folderProfiles}, which the run records (spec S14, criterion 12). */
  readonly presetFiles?: ReadonlyMap<vscode.WorkspaceFolder, string>;
  /** Folders without an active preset send their `testo.filter.*` (spec S20, criteria 2, 3). */
  readonly folderFilters?: true;
  /** Why the run must stop before any process: an active preset cannot run its kind (spec S14, criteria 5, 6). */
  readonly refusal?: string;
  /** Set when the run begins. */
  reports: ReportRun | undefined;
  /** Hears the run's events: gives them to each of {@link listeners}. */
  readonly observer: RunObserver;
  /** The runner's observer, and from the run's begin also its recording (S7 criterion 1). */
  readonly listeners: RunObserver[];
  began: boolean;
  /** The staging folders of processes under a prefix; named after the run folder once the run begins. */
  staging: RunStaging;
  /** The Xdebug port of a debug run; absent in a plain run. */
  readonly debugPort?: number;
  /** The coverage side of a run of the Coverage profile. */
  coverage?: CoverageJob;
  /** What a run from a CodeLens selects in place of targets. */
  readonly scope?: RunScope;
  /** A run of the Mutation profile: its processes write coverage-xml and JUnit into their own folders (spec S9, criterion 1). */
  readonly mutation?: boolean;
}

/** The observer of a new run that gives each event to [observer] and to whatever joins its listeners later. */
export function listening(observer: RunObserver): Pick<RunJob, 'observer' | 'listeners'> {
  const listeners = [observer];
  return { observer: fanOut(listeners), listeners };
}

/** The profile [folder] runs under in [job]; undefined: the folder settings. */
export function profileFor(job: RunJob, folder: vscode.WorkspaceFolder): TestoProfile | undefined {
  return job.profile ?? job.folderProfiles?.get(folder);
}

/**
 * The one profile of [job] as a whole, for its record and what follows the run: the named profile or preset, else the
 * active preset of its first folder.
 */
export function jobProfile(job: RunJob): TestoProfile | undefined {
  const [first] = job.byFolder.keys();
  return job.profile ?? (first === undefined ? undefined : job.folderProfiles?.get(first));
}

export function profileOf(job: RunJob): HistoryProfile {
  if (job.mutation === true) {
    return 'mutation';
  }
  if (job.coverage !== undefined) {
    return 'coverage';
  }
  return job.debugPort === undefined ? 'run' : 'debug';
}

/** This extension's version, for `run.json` (S7 criterion 2). */
export const EXTENSION_VERSION = extensionVersion(vscode.extensions.getExtension('Testo.testo-vscode')?.packageJSON);

/** The Testo version Composer installed for the run's first workspace folder, for `run.json` (S7 criterion 2). */
export function testoVersion(folders: readonly vscode.WorkspaceFolder[], values: ProfileValues | undefined): { testo?: string } {
  const [first] = folders;
  const version = first === undefined ? undefined : installedTestoVersion(runPathsOf(first, readSettings(first.uri, values)).executable);
  return version === undefined ? {} : { testo: version };
}
