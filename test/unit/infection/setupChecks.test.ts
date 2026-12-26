import { describe, expect, it } from 'vitest';
import type { Readiness } from '../../../src/testo/infection/readiness';
import type { ListedRun } from '../../../src/testo/runFolders';
import type { RunManifest } from '../../../src/testo/runManifest';
import {
  FIX_LABELS,
  INSTALL_COMMANDS,
  adapterMissing,
  infectionConfigText,
  installQuestion,
  newestRunOf,
  setupChecks,
  setupRows,
  setupStartable,
  type SetupProbe,
} from '../../../src/testo/infection/setupChecks';

// S13 criteria 12, 13, 15, 18. Texts of Infection's own output are from Infection 0.35.12
// (`src/TestFramework/Factory.php:195`, `src/Configuration/Schema/SchemaConfigurationLoader.php:45-50`); the config is
// the one of the Testo docs (`docs/bridge/infection.md:29-36`).

const CWD = 'D:/proj';

// What infection/extension-installer writes on a composer install or update (src/Plugin.php:137-139 of
// infection/extension-installer), copied from a vendor-bin install of testo/bridge-infection, and with no extension.
const REGISTERED = `<?php
declare(strict_types=1);

namespace Infection\\ExtensionInstaller;

final class GeneratedExtensionsConfig
{
    public const EXTENSIONS = array (
  'testo/bridge-infection' => 
  array (
    'install_path' => 'D:\\\\proj\\\\vendor/testo/bridge-infection',
    'extra' => 
    array (
      'class' => 'Testo\\\\Bridge\\\\Infection\\\\TestoAdapterFactory',
    ),
    'version' => '0.1.x-dev dfff723',
  ),
);
}
`;
const UNREGISTERED = `<?php
declare(strict_types=1);

namespace Infection\\ExtensionInstaller;

final class GeneratedExtensionsConfig
{
    public const EXTENSIONS = array (
);
}
`;
const generated = (vendor: string): string => `${vendor}/infection/extension-installer/src/GeneratedExtensionsConfig.php`;
const READY: Readiness = { kind: 'ready', coverageXml: 'x', junit: 'j' };

function probe(files: readonly string[], fields: Partial<SetupProbe> = {}): SetupProbe {
  const present = new Set(files);
  return {
    cwd: CWD,
    testoExecutable: `${CWD}/vendor/bin/testo`,
    php: 'php',
    engine: 'xdebug',
    modules: { kind: 'listed', output: '[PHP Modules]\nCore\nxdebug\n' },
    newestRun: { label: 'All tests', readiness: READY },
    isFile: (file) => present.has(file.replace(/\\/g, '/')),
    readText: (file) => (present.has(file.replace(/\\/g, '/')) && file.endsWith('GeneratedExtensionsConfig.php') ? REGISTERED : undefined),
    ...fields,
  };
}

const EVERYTHING = [`${CWD}/vendor/bin/infection`, `${CWD}/vendor/testo/bridge-infection/composer.json`, `${CWD}/infection.json5`, generated(`${CWD}/vendor`)];

describe('setupChecks (S13 criterion 12)', () => {
  it('lists the five checks in order, each passing, with one line of text', () => {
    const checks = setupChecks(probe(EVERYTHING));
    expect(checks.map((check) => [check.id, check.passed])).toEqual([
      ['driver', true],
      ['infection', true],
      ['adapter', true],
      ['config', true],
      ['run', true],
    ]);
    expect(checks.map((check) => check.text)).toEqual([
      'Coverage driver: Xdebug is loaded in php',
      `Infection: ${CWD}/vendor/bin/infection`,
      `Testo adapter: ${CWD}/vendor/testo/bridge-infection`,
      'Infection config: infection.json5',
      'Ready run: All tests',
    ]);
    expect(checks.every((check) => check.fixes.length === 0)).toBe(true);
    expect(checks.every((check) => !check.text.includes('\n'))).toBe(true);
  });

  it('fails each check with its own fix (criterion 13)', () => {
    const checks = setupChecks(probe([], { modules: { kind: 'listed', output: 'Core\n' }, newestRun: undefined }));
    expect(checks.map((check) => [check.id, check.passed, check.fixes])).toEqual([
      ['driver', false, ['openSettings', 'howToInstall']],
      ['infection', false, ['installInfection']],
      ['adapter', false, ['installInfection']],
      ['config', false, ['createConfig']],
      ['run', false, ['runAllWithMutation']],
    ]);
    expect(checks.map((check) => check.text)).toEqual([
      'Cannot collect coverage: Xdebug is not loaded in php.',
      'Infection: not found',
      'Testo adapter testo/bridge-infection: not installed',
      `Infection config: none in ${CWD}`,
      'Ready run: none. Run the tests with Coverage or with Mutation',
    ]);
  });

  it('checks the PHP of the folder for the engine it names, and fails when PHP does not start', () => {
    const pcov = setupChecks(probe(EVERYTHING, { engine: 'pcov', php: 'C:/php/php.exe', modules: { kind: 'listed', output: 'pcov\n' } }));
    expect(pcov[0]).toMatchObject({ passed: true, text: 'Coverage driver: PCOV is loaded in C:/php/php.exe' });
    const broken = setupChecks(probe(EVERYTHING, { modules: { kind: 'cannotStart', reason: 'ENOENT' } }));
    expect(broken[0]).toMatchObject({ passed: false, text: 'Could not start php: ENOENT. Set testo.php to the PHP interpreter.' });
    const unlisted = setupChecks(probe(EVERYTHING, { modules: { kind: 'failed', reason: 'timeout' } }));
    expect(unlisted[0]?.passed).toBe(false);
  });

  it('names turbocov when it is loaded (S16 criterion 6)', () => {
    const checks = setupChecks(probe(EVERYTHING, { engine: 'turbocov', php: '/usr/bin/php', modules: { kind: 'listed', output: 'turbocov\n' } }));
    expect(checks[0]).toMatchObject({ passed: true, text: 'Coverage driver: turbocov is loaded in /usr/bin/php' });
  });

  it('passes the driver row with the warning, and offers no install, when Xdebug is loaded next to turbocov (S16 criterion 6)', () => {
    const modules = { kind: 'listed', output: '[PHP Modules]\nturbocov\nxdebug\n' } as const;
    const checks = setupChecks(probe(EVERYTHING, { engine: 'turbocov', php: '/usr/bin/php', modules }));
    expect(checks[0]).toEqual({
      id: 'driver',
      passed: true,
      text: 'turbocov cannot collect while Xdebug is loaded in /usr/bin/php; Testo falls back to PCOV or Xdebug.',
      fixes: [],
    });
  });

  it('does not check a driver when testo.coverage.engine is none', () => {
    const checks = setupChecks(probe(EVERYTHING, { engine: 'none', modules: undefined }));
    expect(checks[0]).toMatchObject({ passed: true, text: 'Coverage driver: not checked, testo.coverage.engine is none' });
  });

  it('finds Infection where a mutation run looks for it: next to Testo, then under the working directory', () => {
    const tools = `${CWD}/tools/infection/vendor/bin/infection`;
    const checks = setupChecks(probe([tools, `${CWD}/tools/infection/vendor/testo/bridge-infection/composer.json`, generated(`${CWD}/tools/infection/vendor`)]));
    expect(checks[1]).toMatchObject({ passed: true, text: `Infection: ${tools}` });
    expect(checks[2]).toMatchObject({ passed: true, text: `Testo adapter: ${CWD}/tools/infection/vendor/testo/bridge-infection` });
  });

  it('finds the adapter in the vendor folder of the working directory too', () => {
    const tools = `${CWD}/tools/infection/vendor/bin/infection`;
    const checks = setupChecks(probe([tools, `${CWD}/vendor/testo/bridge-infection/composer.json`, generated(`${CWD}/vendor`)]));
    expect(checks[2]).toMatchObject({ passed: true, text: `Testo adapter: ${CWD}/vendor/testo/bridge-infection` });
  });

  it('fails an adapter Infection does not know: installed while Composer did not trust infection/extension-installer', () => {
    const unregistered = setupChecks(probe(EVERYTHING, { readText: () => UNREGISTERED }));
    expect(unregistered[2]).toEqual({ id: 'adapter', passed: false, text: 'Testo adapter testo/bridge-infection: installed, not registered with Infection', fixes: ['installInfection'] });
    const noInstaller = setupChecks(probe(EVERYTHING.slice(0, 3)));
    expect(noInstaller[2]?.text).toBe('Testo adapter testo/bridge-infection: installed, not registered with Infection');
  });

  it('passes the adapter of an Infection Phar, which bundles it (docs/bridge/infection.md:23-25)', () => {
    const checks = setupChecks(probe([`${CWD}/infection.phar`]));
    expect(checks[2]).toMatchObject({ passed: true, text: 'Testo adapter: bundled in infection.phar' });
  });

  it('takes the config file names Infection looks for, in its order', () => {
    for (const name of ['infection.json5', 'infection.json', 'infection.json5.dist', 'infection.json.dist']) {
      expect(setupChecks(probe([`${CWD}/${name}`]))[3]).toMatchObject({ passed: true, text: `Infection config: ${name}` });
    }
    expect(setupChecks(probe([`${CWD}/infection.json.dist`, `${CWD}/infection.json`]))[3]?.text).toBe('Infection config: infection.json');
  });

  it('fails the run check with the readiness hint of the newest run', () => {
    const failed = setupChecks(probe(EVERYTHING, { newestRun: { label: 'Unit', readiness: { kind: 'missing', missing: 'notPassed' } } }));
    expect(failed[4]).toMatchObject({ passed: false, text: 'Ready run: Unit. Mutation testing needs a run whose tests all passed', fixes: ['runAllWithMutation'] });
  });
});

describe('setupStartable (S13 criterion 15)', () => {
  it('is true while Infection, the adapter and a config are found, whatever the driver and the run', () => {
    expect(setupStartable(setupChecks(probe(EVERYTHING, { newestRun: undefined, modules: { kind: 'listed', output: '' } })))).toBe(true);
    expect(setupStartable(setupChecks(probe(EVERYTHING.slice(0, 2))))).toBe(false);
    expect(setupStartable(setupChecks(probe(EVERYTHING.slice(1))))).toBe(false);
  });
});

describe('installQuestion (S13 criterion 13)', () => {
  it('names the exact commands, the plugin trust first, and the directory they run in', () => {
    expect(INSTALL_COMMANDS).toEqual(['composer config --no-plugins allow-plugins.infection/extension-installer true', 'composer require --dev infection/infection testo/bridge-infection']);
    expect(installQuestion('D:\\proj')).toBe(
      'Run `composer config --no-plugins allow-plugins.infection/extension-installer true` and then `composer require --dev infection/infection testo/bridge-infection` in D:\\proj?',
    );
  });
});

describe('infectionConfigText (S13 criterion 13)', () => {
  it('writes the docs config with the autoload PSR-4 folders as its sources', () => {
    const composer = JSON.stringify({
      autoload: { 'psr-4': { 'App\\': 'src/', 'Lib\\': ['lib', 'more'], 'Same\\': './src' } },
      'autoload-dev': { 'psr-4': { 'Tests\\': 'tests/' } },
    });
    expect(infectionConfigText(composer)).toBe(
      [
        '{',
        '    "$schema": "vendor/infection/infection/resources/schema.json",',
        '    "source": {',
        '        "directories": [',
        '            "src",',
        '            "lib"',
        '        ]',
        '    },',
        '    "testFramework": "testo"',
        '}',
        '',
      ].join('\n'),
    );
  });

  it('falls back to src without a composer.json, without autoload PSR-4 or with a broken one', () => {
    for (const composer of [undefined, '{', JSON.stringify({ 'autoload-dev': { 'psr-4': { 'Tests\\': 'tests/' } } })]) {
      expect(JSON.parse(infectionConfigText(composer))).toEqual({
        $schema: 'vendor/infection/infection/resources/schema.json',
        source: { directories: ['src'] },
        testFramework: 'testo',
      });
    }
  });

  it('names the root folder as . when the root namespace maps to it', () => {
    const config = JSON.parse(infectionConfigText(JSON.stringify({ autoload: { 'psr-4': { '': '' } } }))) as { source: { directories: string[] } };
    expect(config.source.directories).toEqual(['.']);
  });
});

describe('adapterMissing (S13 criterion 18)', () => {
  it('spots the error of an Infection that has no Testo adapter', () => {
    expect(adapterMissing('\n  Invalid name of test framework "testo". Available names are: phpunit, phpspec, codeception  \n')).toBe(true);
    expect(adapterMissing('Infection config generator requires an interactive mode.')).toBe(false);
  });
});

describe('setupRows (S13 criteria 12, 15)', () => {
  it('lists the checks, then the start once Infection, the adapter and a config are found', () => {
    const checks = setupChecks(probe(EVERYTHING, { newestRun: undefined }));
    const rows = setupRows(checks);
    expect(rows.map((row) => row.kind)).toEqual(['setupCheck', 'setupCheck', 'setupCheck', 'setupCheck', 'setupCheck', 'setupStart']);
    expect(rows.at(-1)).toEqual({ kind: 'setupStart', label: 'Start: Run All Tests with Mutation' });
    expect(setupRows(setupChecks(probe([]))).some((row) => row.kind === 'setupStart')).toBe(false);
  });

  it('names each fix as the spec does (criterion 13)', () => {
    expect(FIX_LABELS).toEqual({
      openSettings: 'Open Settings',
      howToInstall: 'How to install',
      installInfection: 'Install Infection',
      createConfig: 'Create infection.json5',
      runAllWithMutation: 'Run All Tests with Mutation',
    });
  });
});

describe('newestRunOf (S13 criterion 12e)', () => {
  const run = (id: string, profile: RunManifest['profile'], startedAt: number, folder: string, exitCode: number): ListedRun => ({
    id,
    path: `/runs/${id}`,
    manifest: {
      format: 1,
      profile,
      folders: [],
      label: id,
      startedAt,
      request: 'all',
      versions: { extension: '1' },
      retention: 'auto',
      processes: [{ folder: 'other', cwd: '/o', command: [], exitCode: 0 }, { folder, cwd: '/w', command: [], exitCode }],
      counts: {},
      reports: [],
      cancelled: false,
      endedAt: startedAt + 1,
    },
  });
  const reports = (dir: string): string[] => [`${dir}/coverage-xml/index.xml`, `${dir}/junit.xml`];

  it('takes the newest Coverage or Mutation run of the folder, its process of that folder', () => {
    const runs = [run('plain', 'run', 30, 'app', 0), run('mutated', 'mutation', 20, 'app', 0), run('covered', 'coverage', 10, 'app', 0)];
    const present = new Set(reports('/runs/mutated/p1'));
    const newest = newestRunOf(runs, 'app', (file) => present.has(file.replace(/\\/g, '/')));
    expect(newest?.label).toBe('mutated');
    expect(newest?.readiness.kind).toBe('ready');
  });

  it('gives the newest run even when it is not ready, and none for a folder without such a run', () => {
    const runs = [run('failed', 'coverage', 20, 'app', 1), run('covered', 'coverage', 10, 'app', 0)];
    expect(newestRunOf(runs, 'app', () => true)).toEqual({ label: 'failed', readiness: { kind: 'missing', missing: 'notPassed' } });
    expect(newestRunOf(runs, 'lib', () => true)).toBeUndefined();
  });

  it('skips a run still in progress: check (e) looks at the newest complete one', () => {
    const going = run('going', 'coverage', 30, 'app', 0);
    const started: { -readonly [K in keyof RunManifest]: RunManifest[K] } = { ...going.manifest };
    delete started.endedAt;
    const runs = [{ ...going, manifest: started }, run('covered', 'coverage', 10, 'app', 0)];
    expect(newestRunOf(runs, 'app', () => true)?.label).toBe('covered');
  });
});
