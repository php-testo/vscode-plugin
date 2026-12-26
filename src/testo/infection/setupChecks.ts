import * as path from 'node:path';
import { engineName, probeVerdict, type ProbeResult } from '../../coverage/moduleProbe';
import type { CoverageEngine } from '../../coverage/settings';
import { readPsr4 } from '../newTest';
import type { ListedRun } from '../runFolders';
import { findInfection, missingHint, readiness, type Readiness } from './readiness';

/** One check of «Mutation testing setup» (spec S13, criterion 12), in the order the list shows them. */
export type SetupCheckId = 'driver' | 'infection' | 'adapter' | 'config' | 'run';

/** The fix a failed check offers (criterion 13). */
export type SetupFix = 'openSettings' | 'howToInstall' | 'installInfection' | 'createConfig' | 'runAllWithMutation';

export interface SetupCheck {
  readonly id: SetupCheckId;
  readonly passed: boolean;
  /** One line. */
  readonly text: string;
  /** Empty when the check passed. */
  readonly fixes: readonly SetupFix[];
}

/** What the checks look at, gathered for one workspace folder. */
export interface SetupProbe {
  /** The directory Testo runs in for the folder. */
  readonly cwd: string;
  /** The Testo script on the host; Infection is looked for next to it first. */
  readonly testoExecutable: string;
  /** The PHP of the folder, as named in texts. */
  readonly php: string;
  readonly engine: CoverageEngine;
  /** `php -m` of [php]; undefined when [engine] is `none` and nothing was probed. */
  readonly modules: ProbeResult | undefined;
  /** The newest complete Coverage or Mutation run of the folder; undefined when there is none. */
  readonly newestRun: { readonly label: string; readonly readiness: Readiness } | undefined;
  readonly isFile: (file: string) => boolean;
  /** The text of a file; undefined when it cannot be read. */
  readonly readText: (file: string) => string | undefined;
}

/**
 * The commands «Install Infection» runs, in order (criterion 13; `docs/bridge/infection.md:19`). Composer runs the
 * plugin that registers the adapter with Infection only once trusted, and a prompt answered during the install comes
 * too late for that install, so the trust goes first.
 */
export const INSTALL_COMMANDS = [
  'composer config --no-plugins allow-plugins.infection/extension-installer true',
  'composer require --dev infection/infection testo/bridge-infection',
] as const;

/** The Testo docs pages the fixes link to. */
export const DRIVER_DOCS = 'https://php-testo.github.io/docs/plugins/codecov#requirements';
export const INFECTION_DOCS = 'https://php-testo.github.io/docs/bridge/infection';

/** The config files Infection reads when none is given, in its order (Infection 0.35.12, `SchemaConfigurationLoader.php:45-50`). */
export const INFECTION_CONFIG_NAMES = ['infection.json5', 'infection.json', 'infection.json5.dist', 'infection.json.dist'] as const;

const ADAPTER = 'testo/bridge-infection';

/** The checks of criterion 12 for one folder. */
export function setupChecks(probe: SetupProbe): SetupCheck[] {
  const infection = findInfection(probe.testoExecutable, probe.cwd, probe.isFile);
  return [driverCheck(probe), infectionCheck(infection), adapterCheck(probe, infection), configCheck(probe), runCheck(probe)];
}

/** Whether mutation testing can be started from the list (criterion 15): Infection, its Testo adapter and a config are found. */
export function setupStartable(checks: readonly SetupCheck[]): boolean {
  const needed: readonly SetupCheckId[] = ['infection', 'adapter', 'config'];
  return needed.every((id) => checks.find((check) => check.id === id)?.passed === true);
}

/** The modal question before «Install Infection» runs composer in [cwd] (criterion 13). */
export function installQuestion(cwd: string): string {
  return `Run ${INSTALL_COMMANDS.map((command) => `\`${command}\``).join(' and then ')} in ${cwd}?`;
}

/**
 * The `infection.json5` «Create infection.json5» writes (criterion 13): the config of the Testo docs, its sources the
 * `autoload` PSR-4 folders of [composerJson], else `src`.
 */
export function infectionConfigText(composerJson: string | undefined): string {
  const folders = readPsr4(composerJson ?? '')
    .filter((mapping) => !mapping.dev)
    .map((mapping) => (mapping.folder === '' ? '.' : mapping.folder));
  const directories = folders.length === 0 ? ['src'] : [...new Set(folders)];
  const config = {
    $schema: 'vendor/infection/infection/resources/schema.json',
    source: { directories },
    testFramework: 'testo',
  };
  return `${JSON.stringify(config, null, 4)}\n`;
}

/** Whether Infection's output says it has no Testo adapter (criterion 18; Infection 0.35.12, `Factory.php:195`). */
export function adapterMissing(output: string): boolean {
  return output.includes('Invalid name of test framework "testo"');
}

function driverCheck(probe: SetupProbe): SetupCheck {
  if (probe.engine === 'none' || probe.modules === undefined) {
    return passed('driver', 'Coverage driver: not checked, testo.coverage.engine is none');
  }
  const verdict = probeVerdict(probe.modules, probe.engine, probe.php);
  if (verdict.kind === 'run') {
    return passed('driver', `Coverage driver: ${engineName(probe.engine)} is loaded in ${probe.php}`);
  }
  if (verdict.kind === 'warn' && probe.modules.kind === 'listed') {
    // The engine is loaded and only works badly, as turbocov next to Xdebug: nothing to install (S16 criterion 6).
    return passed('driver', verdict.message);
  }
  return failed('driver', verdict.message, ['openSettings', 'howToInstall']);
}

function infectionCheck(infection: string | undefined): SetupCheck {
  return infection === undefined ? failed('infection', 'Infection: not found', ['installInfection']) : passed('infection', `Infection: ${infection}`);
}

/**
 * The adapter is a Composer package beside Infection: in the vendor folder of a `vendor/bin/infection`, or of the
 * working directory, registered in the config infection/extension-installer writes there. A Phar bundles it
 * (`docs/bridge/infection.md:23-25`).
 */
function adapterCheck(probe: SetupProbe, infection: string | undefined): SetupCheck {
  const found = infection?.replace(/\\/g, '/');
  if (found?.endsWith('.phar') === true) {
    return passed('adapter', `Testo adapter: bundled in ${found.slice(found.lastIndexOf('/') + 1)}`);
  }
  const besideInfection = found !== undefined && found.endsWith('/vendor/bin/infection') ? [found.slice(0, -'/bin/infection'.length)] : [];
  const vendors = [...new Set([...besideInfection, `${trimmed(probe.cwd)}/vendor`])];
  const vendor = vendors.find((each) => probe.isFile(`${each}/${ADAPTER}/composer.json`));
  if (vendor === undefined) {
    return failed('adapter', `Testo adapter ${ADAPTER}: not installed`, ['installInfection']);
  }
  const registry = probe.readText(`${vendor}/infection/extension-installer/src/GeneratedExtensionsConfig.php`) ?? '';
  return registry.includes(`'${ADAPTER}' =>`)
    ? passed('adapter', `Testo adapter: ${vendor}/${ADAPTER}`)
    : failed('adapter', `Testo adapter ${ADAPTER}: installed, not registered with Infection`, ['installInfection']);
}

function configCheck(probe: SetupProbe): SetupCheck {
  const root = trimmed(probe.cwd);
  const name = INFECTION_CONFIG_NAMES.find((each) => probe.isFile(`${root}/${each}`));
  return name === undefined ? failed('config', `Infection config: none in ${probe.cwd}`, ['createConfig']) : passed('config', `Infection config: ${name}`);
}

function runCheck(probe: SetupProbe): SetupCheck {
  const run = probe.newestRun;
  if (run === undefined) {
    return failed('run', 'Ready run: none. Run the tests with Coverage or with Mutation', ['runAllWithMutation']);
  }
  return run.readiness.kind === 'ready'
    ? passed('run', `Ready run: ${run.label}`)
    : failed('run', `Ready run: ${run.label}. ${missingHint(run.readiness.missing)}`, ['runAllWithMutation']);
}

function trimmed(dir: string): string {
  return dir.replace(/\\/g, '/').replace(/\/+$/, '');
}

function passed(id: SetupCheckId, text: string): SetupCheck {
  return { id, passed: true, text, fixes: [] };
}

function failed(id: SetupCheckId, text: string, fixes: readonly SetupFix[]): SetupCheck {
  return { id, passed: false, text, fixes };
}

/** The text of each fix (criterion 13). */
export const FIX_LABELS: Readonly<Record<SetupFix, string>> = {
  openSettings: 'Open Settings',
  howToInstall: 'How to install',
  installInfection: 'Install Infection',
  createConfig: 'Create infection.json5',
  runAllWithMutation: 'Run All Tests with Mutation',
};

/** A row under «Mutation testing setup»: a check, or the start of criterion 15. */
export type SetupRow = { readonly kind: 'setupCheck'; readonly check: SetupCheck } | { readonly kind: 'setupStart'; readonly label: string };

/** The rows of the list (criteria 12, 15): the checks in order, then the start while {@link setupStartable}. */
export function setupRows(checks: readonly SetupCheck[]): SetupRow[] {
  const rows: SetupRow[] = checks.map((check) => ({ kind: 'setupCheck', check }));
  return setupStartable(checks) ? [...rows, { kind: 'setupStart', label: `Start: ${FIX_LABELS.runAllWithMutation}` }] : rows;
}

/**
 * The run check (e) looks at: the newest complete one of [runs] (newest first) that is a Coverage or Mutation run with
 * a process of the workspace folder named [folder], and the readiness of that process.
 */
export function newestRunOf(runs: readonly ListedRun[], folder: string, isFile?: (file: string) => boolean): SetupProbe['newestRun'] {
  for (const run of runs) {
    const index = run.manifest.processes?.findIndex((process) => process.folder === folder) ?? -1;
    const kind = run.manifest.profile;
    if (run.manifest.endedAt !== undefined && (kind === 'coverage' || kind === 'mutation') && index >= 0) {
      return { label: run.manifest.label, readiness: readiness(run.manifest, index, path.join(run.path, `p${String(index)}`), isFile) };
    }
  }
  return undefined;
}

/** The `contextValue` of a check's row, which the row menus of its fixes match (criterion 13). */
export function setupCheckContext(check: SetupCheck): string {
  return `testoSetupCheck-${check.id}-${check.passed ? 'passed' : 'failed'}`;
}
