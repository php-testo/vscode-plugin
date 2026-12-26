import { describe, expect, it } from 'vitest';
import { readConfiguration, writeConfiguration } from '../../../src/testo/runPresets/configuration';
import { readRunFile, savedRunFile, writeRunFile } from '../../../src/testo/runPresets/runFile';
import { DEFAULT_PRESET_VALUES, type PresetValues } from '../../../src/testo/runPresets/values';
import { parseXml, writeXml } from '../../../src/testo/runPresets/xmlTree';
import { configurationOf, fixture } from './baselines';

/** Not the baselines' `/work/app`, so nothing in them is written back as `$PROJECT_DIR$`. */
const CONTEXT = { folder: '/project', home: '/home/me' };

const EVERY_FIELD = configurationOf('persistence.txt', 'every field');

function read(xml: string): PresetValues {
  return readConfiguration(parseXml(xml), CONTEXT);
}

function rewrite(xml: string, change: (values: PresetValues) => PresetValues = (values) => values): string {
  const original = parseXml(xml);
  return writeXml(writeConfiguration(change(readConfiguration(original, CONTEXT)), CONTEXT, original));
}

describe('readConfiguration (S14 criterion 3, the appendix table)', () => {
  it('reads every field of BL:persistence.txt «every field»', () => {
    // The values of PersistenceBaselineTest.full(), in the extension's keys.
    expect(read(EVERY_FIELD)).toEqual({
      interpreterName: 'PHP 8.4 (Docker)',
      phpOptions: ['-d', 'memory_limit=1G'],
      cwd: '/work/app',
      env: { APP_ENV: 'test', XDEBUG_MODE: 'off' },
      config: '/work/app/testo.php',
      runnerOptions: ['-q', '--stop-on-failure'],
      executable: '/opt/testo/bin/testo',
      coverageEngine: 'pcov',
      coverageFormats: ['clover'],
      coverageLevel: 'path',
      coverageOptions: ['--type=test'],
      reportsHtml: false,
      reportsJunit: true,
      infection: {
        scope: 'git-lines',
        gitDiffBase: 'main',
        threads: '4',
        onlyCoveringTestCases: true,
        withUncovered: true,
        timeoutsAsEscaped: true,
        mutators: '@default',
        staticAnalysisTool: 'phpstan',
        options: ['--debug'],
      },
      types: ['bench'],
      suites: ['Unit', 'My, Suite'],
      groups: ['db', 'a,b'],
      excludeGroups: ['slow'],
    } satisfies PresetValues);
  });

  it('gives IDEA defaults for a configuration with nothing saved, not the folder values (Q2)', () => {
    expect(read(configurationOf('persistence.txt', 'defaults'))).toEqual(DEFAULT_PRESET_VALUES);
    expect(DEFAULT_PRESET_VALUES).toEqual({
      interpreterName: undefined,
      phpOptions: [],
      cwd: '',
      env: {},
      config: '',
      runnerOptions: ['-q', '-n', '--teamcity'],
      executable: 'vendor/bin/testo',
      coverageEngine: 'xdebug',
      coverageFormats: ['cobertura', 'coverage-xml'],
      coverageLevel: 'auto',
      coverageOptions: ['--type=!bench'],
      reportsHtml: true,
      reportsJunit: true,
      infection: {
        scope: 'covered',
        gitDiffBase: '',
        threads: '',
        onlyCoveringTestCases: false,
        withUncovered: false,
        timeoutsAsEscaped: false,
        mutators: '',
        staticAnalysisTool: '',
        options: [],
      },
      types: [],
      suites: [],
      groups: [],
      excludeGroups: [],
    } satisfies PresetValues);
  });

  it('reads the legacy single-value attributes as lists, as BL:persistence-legacy.txt «written back» has them', () => {
    const values = read(configurationOf('persistence-legacy.txt', 'legacy input'));

    expect([values.types, values.suites, values.groups, values.excludeGroups]).toEqual([
      ['bench'],
      ['Unit, slow'],
      ['db', 'slow', 'x'],
      ['flaky'],
    ]);
  });

  it('takes a configuration file only with use_alternative_configuration_file="true"', () => {
    // testo/.idea/workspace.xml, configuration «testo.php».
    const chosen = '<configuration><TestoRunnerSettings configuration_file="$PROJECT_DIR$/testo.php" scope="ConfigurationFile" options="-q -n --teamcity" use_alternative_configuration_file="true" /></configuration>';
    const notChosen = '<configuration><TestoRunnerSettings configuration_file="/project/testo.php" options="-q" /></configuration>';

    expect(read(chosen).config).toBe('/project/testo.php');
    expect(read(notChosen).config).toBe('');
  });

  it('reads a runner element without options as no options, and only a missing element as the default options', () => {
    // K:launch/TestoSavedConfiguration.kt:233 reads a missing `options` as null; :209 and :165 give `-q -n --teamcity`
    // only to a configuration without <TestoRunnerSettings>.
    expect(read('<configuration><TestoRunnerSettings coverage_clover="true" /></configuration>').runnerOptions).toEqual([]);
    expect(read('<configuration />').runnerOptions).toEqual(['-q', '-n', '--teamcity']);
  });

  it('reads coverage_xml="FALSE" as the default, since IDEA reads booleans strictly', () => {
    // K:launch/TestoSavedConfiguration.kt:218, `toBooleanStrictOrNull() ?: default`.
    expect(read('<configuration><TestoRunnerSettings coverage_xml="FALSE" /></configuration>').coverageFormats).toContain('coverage-xml');
  });

  it('reads PHPDBG and an unknown engine as unsupported, keeping the name (criterion 6)', () => {
    const engine = (value: string): PresetValues['coverageEngine'] =>
      read(`<configuration><TestoRunnerSettings><option name="coverageEngine" value="${value}" /></TestoRunnerSettings></configuration>`).coverageEngine;

    expect([engine('XDebug'), engine('PCov'), engine('PHPDBG'), engine('Blackfire')]).toEqual([
      'xdebug',
      'pcov',
      { unsupported: 'PHPDBG' },
      { unsupported: 'Blackfire' },
    ]);
  });

  it('reads Turbocov in any case and writes it as Turbocov (S16 criterion 8)', () => {
    const engine = (value: string): PresetValues['coverageEngine'] =>
      read(`<configuration><TestoRunnerSettings><option name="coverageEngine" value="${value}" /></TestoRunnerSettings></configuration>`).coverageEngine;
    expect([engine('Turbocov'), engine('TURBOCOV'), engine('turbocov')]).toEqual(['turbocov', 'turbocov', 'turbocov']);

    const xml = writeXml(writeConfiguration({ ...read('<configuration />'), coverageEngine: 'turbocov' }, CONTEXT));
    expect(xml).toContain('<option name="coverageEngine" value="Turbocov" />');
    expect(read(xml).coverageEngine).toBe('turbocov');
  });

  it('gives the default for a value outside its choices', () => {
    const values = read(
      '<configuration><TestoRunnerSettings coverage_level="deep" infection_scope="nearby" infection_threads="lots" log_html="yes" /></configuration>',
    );

    expect([values.coverageLevel, values.infection.scope, values.infection.threads, values.reportsHtml]).toEqual(['auto', 'covered', '', true]);
  });
});

describe('macros (S14 criteria 4, 14)', () => {
  it('replaces $PROJECT_DIR$ and $USER_HOME$ in a path when read', () => {
    const values = read(
      '<configuration><CommandLine workingDirectory="$PROJECT_DIR$/app" /><TestoRunnerSettings configuration_file="$PROJECT_DIR$/testo.php" use_alternative_configuration_file="true" binary="$USER_HOME$/bin/testo" /></configuration>',
    );

    expect([values.cwd, values.config, values.executable]).toEqual(['/project/app', '/project/testo.php', '/home/me/bin/testo']);
  });

  it('reads $PROJECT_DIR$ of a Windows folder with forward slashes', () => {
    const values = readConfiguration(
      parseXml('<configuration><CommandLine workingDirectory="$PROJECT_DIR$/app" /></configuration>'),
      { folder: 'D:\\git\\project', home: 'C:\\Users\\me' },
    );

    expect(values.cwd).toBe('d:/git/project/app');
  });

  it('writes a path under the folder, or relative to it, as $PROJECT_DIR$/…', () => {
    const written = writeXml(
      writeConfiguration(
        { ...DEFAULT_PRESET_VALUES, cwd: '/project/app', config: 'config/testo.php', executable: '/opt/testo' },
        CONTEXT,
      ),
    );

    expect(written).toBe(
      [
        '<configuration>',
        '  <CommandLine workingDirectory="$PROJECT_DIR$/app" />',
        '  <TestoRunnerSettings configuration_file="$PROJECT_DIR$/config/testo.php" options="-q -n --teamcity" use_alternative_configuration_file="true" binary="/opt/testo" />',
        '</configuration>',
      ].join('\n'),
    );
  });

  it('writes a path under a Windows folder as $PROJECT_DIR$/… whatever its slashes and drive case', () => {
    const element = writeConfiguration({ ...DEFAULT_PRESET_VALUES, cwd: 'd:/git/project/app' }, { folder: 'D:\\git\\project', home: '' });

    expect(writeXml(element)).toBe('<configuration>\n  <CommandLine workingDirectory="$PROJECT_DIR$/app" />\n</configuration>');
  });

  it('writes the folder itself as $PROJECT_DIR$', () => {
    const element = writeConfiguration({ ...DEFAULT_PRESET_VALUES, cwd: '/project' }, CONTEXT);

    expect(writeXml(element)).toBe('<configuration>\n  <CommandLine workingDirectory="$PROJECT_DIR$" />\n</configuration>');
  });
});

describe('writeConfiguration (S14 criterion 14)', () => {
  it('writes the values of nothing saved as <configuration />, BL:persistence.txt «defaults»', () => {
    expect(writeXml(writeConfiguration(DEFAULT_PRESET_VALUES, CONTEXT))).toBe(configurationOf('persistence.txt', 'defaults'));
  });

  it('writes «every field» read back unchanged byte for byte, BL:persistence.txt «every field, read back and written again»', () => {
    expect(rewrite(EVERY_FIELD)).toBe(configurationOf('persistence.txt', 'every field, read back and written again'));
  });

  it('writes the legacy shape back as lists, BL:persistence-legacy.txt «written back»', () => {
    expect(rewrite(configurationOf('persistence-legacy.txt', 'legacy input'))).toBe(configurationOf('persistence-legacy.txt', 'written back'));
  });

  it('writes every field of a new preset in the order of BL:persistence.txt, defaults left out', () => {
    const values = read(EVERY_FIELD);

    // «every field» without what a preset keeps only for the round trip: scope, directory, file, method, selected_type,
    // command, parallel, interpreter_id, pass_parent_envs and the three options of a single run.
    expect(writeXml(writeConfiguration(values, CONTEXT))).toBe(
      [
        '<configuration>',
        '  <CommandLine parameters="-d memory_limit=1G" workingDirectory="/work/app">',
        '    <PhpTestInterpreterSettings>',
        '      <option name="interpreterName" value="PHP 8.4 (Docker)" />',
        '    </PhpTestInterpreterSettings>',
        '    <envs>',
        '      <env name="APP_ENV" value="test" />',
        '      <env name="XDEBUG_MODE" value="off" />',
        '    </envs>',
        '  </CommandLine>',
        '  <TestoRunnerSettings configuration_file="/work/app/testo.php" options="-q --stop-on-failure" use_alternative_configuration_file="true" coverage_clover="true" coverage_cobertura="false" coverage_xml="false" coverage_level="path" coverage_options="--type=test" log_html="false" infection_scope="git-lines" infection_git_diff_base="main" infection_threads="4" infection_only_covering_test_cases="true" infection_with_uncovered="true" infection_timeouts_as_escaped="true" infection_mutators="@default" infection_static_analysis_tool="phpstan" infection_options="--debug" binary="/opt/testo/bin/testo">',
        '    <option name="coverageEngine" value="PCov" />',
        '    <exclude_groups>',
        '      <option value="slow" />',
        '    </exclude_groups>',
        '    <groups>',
        '      <option value="db" />',
        '      <option value="a,b" />',
        '    </groups>',
        '    <suites>',
        '      <option value="Unit" />',
        '      <option value="My, Suite" />',
        '    </suites>',
        '    <testo_types>',
        '      <option value="bench" />',
        '    </testo_types>',
        '  </TestoRunnerSettings>',
        '</configuration>',
      ].join('\n'),
    );
  });

  it('changes only the edited field of a configuration read', () => {
    const written = rewrite(EVERY_FIELD, (values) => ({ ...values, groups: ['db'], reportsHtml: true }));

    const expected = configurationOf('persistence.txt', 'every field, read back and written again')
      .replace(' log_html="false"', '')
      .replace('      <option value="a,b" />\n', '');
    expect(written).toBe(expected);
  });

  it('keeps unknown attributes and children, and an unsupported engine, through a write', () => {
    const xml = [
      '<configuration>',
      '  <CommandLine parameters="-d x=1" future="yes">',
      '    <extra />',
      '  </CommandLine>',
      '  <TestoRunnerSettings scope="Galaxy" options="-q" newer="1">',
      '    <option name="coverageEngine" value="PHPDBG" />',
      '    <later>',
      '      <option value="z" />',
      '    </later>',
      '  </TestoRunnerSettings>',
      '</configuration>',
    ].join('\n');

    expect(rewrite(xml, (values) => ({ ...values, phpOptions: ['-d', 'x=2'], runnerOptions: ['-q', '-n'] }))).toBe(
      xml.replace('-d x=1', '-d x=2').replace('options="-q"', 'options="-q -n"'),
    );
  });

  it('keeps the text of a value it reads the same, such as extra spaces or $PROJECT_DIR$', () => {
    const xml =
      '<configuration>\n  <TestoRunnerSettings configuration_file="$PROJECT_DIR$/testo.php" options="-q  --teamcity" use_alternative_configuration_file="true" coverage_xml="FALSE" />\n</configuration>';

    expect(rewrite(xml)).toBe(xml);
  });

  it('quotes an argument with a space when it writes a list of arguments', () => {
    const element = writeConfiguration({ ...DEFAULT_PRESET_VALUES, phpOptions: ['-d', 'include_path=a b', ''] }, CONTEXT);

    expect(writeXml(element)).toBe('<configuration>\n  <CommandLine parameters="-d &quot;include_path=a b&quot; &quot;&quot;" />\n</configuration>');
    expect(readConfiguration(element, CONTEXT).phpOptions).toEqual(['-d', 'include_path=a b', '']);
  });

  it('keeps the interpreter name when the values have none, and removes the environment', () => {
    // K:launch/TestoSavedConfiguration.kt:122-129 never removes the name: the file keeps whichever another build chose.
    // :131-144 drops <envs> when there is no variable.
    const written = rewrite(EVERY_FIELD, (values) => ({ ...values, interpreterName: undefined, env: {} }));

    expect(written).toContain('<option name="interpreterName" value="PHP 8.4 (Docker)" />');
    expect(written).not.toContain('<envs>');
  });

  it('writes a runner element without options back unchanged', () => {
    // K:launch/TestoSavedConfiguration.kt:69 writes `options` only when it is not null, which :233 reads it as here.
    const xml = '<configuration>\n  <TestoRunnerSettings coverage_clover="true" />\n</configuration>';

    expect(rewrite(xml)).toBe(xml);
  });

  it('keeps an empty runner element for no options, so it does not read back as the default options', () => {
    // K:launch/TestoSavedConfiguration.kt:46-47 leaves the element out only for the settings of :165, whose options are
    // `-q -n --teamcity`; null options are not those.
    const element = writeConfiguration({ ...DEFAULT_PRESET_VALUES, runnerOptions: [] }, CONTEXT);

    expect(writeXml(element)).toBe('<configuration>\n  <TestoRunnerSettings />\n</configuration>');
    expect(readConfiguration(element, CONTEXT).runnerOptions).toEqual([]);
  });

  it('keeps the text of an unknown child held as CDATA', () => {
    const xml = '<configuration>\n  <TestoRunnerSettings options="-q">\n    <later>a &lt; b</later>\n  </TestoRunnerSettings>\n</configuration>';

    expect(rewrite(xml.replace('a &lt; b', '<![CDATA[a < b]]>'))).toBe(xml);
  });
});

describe('readRunFile and writeRunFile (S14 criteria 1, 2, 14)', () => {
  const PRESET = [
    '<component name="ProjectRunConfigurationManager">',
    '  <configuration default="false" name="Unit" type="TestoRunConfiguration" folderName="Testo">',
    '    <TestoRunnerSettings options="-q" />',
    '    <method v="2" />',
    '  </configuration>',
    '</component>',
    '',
  ].join('\n');

  it('reads a preset: its name and values', () => {
    const read = readRunFile(PRESET, CONTEXT);

    expect(read.kind).toBe('preset');
    expect(read.kind === 'preset' && [read.name, read.values.runnerOptions]).toEqual(['Unit', ['-q']]);
  });

  it('tells a file of another configuration type apart', () => {
    expect(readRunFile(fixture('gradle.run.xml'), CONTEXT)).toEqual({ kind: 'other' });
  });

  it('tells a file that is not well-formed XML apart, with the reason', () => {
    const read = readRunFile('<component><configuration type="TestoRunConfiguration">', CONTEXT);

    expect(read.kind).toBe('broken');
    expect(read.kind === 'broken' && read.reason.length > 0).toBe(true);
  });

  it('writes a new preset in the envelope of the appendix', () => {
    expect(writeRunFile('My preset', { ...DEFAULT_PRESET_VALUES, groups: ['db'] }, CONTEXT)).toBe(
      [
        '<component name="ProjectRunConfigurationManager">',
        '  <configuration default="false" name="My preset" type="TestoRunConfiguration">',
        '    <TestoRunnerSettings options="-q -n --teamcity">',
        '      <groups>',
        '        <option value="db" />',
        '      </groups>',
        '    </TestoRunnerSettings>',
        '    <method v="2" />',
        '  </configuration>',
        '</component>',
        '',
      ].join('\n'),
    );
  });

  it('writes a file read unchanged back byte for byte, its own attributes and children kept', () => {
    const read = readRunFile(PRESET, CONTEXT);
    if (read.kind !== 'preset') {
      throw new Error('not a preset');
    }

    expect(writeRunFile(read.name, read.values, CONTEXT, read.document)).toBe(PRESET);
  });

  it('writes a new CommandLine of a file read before its TestoRunnerSettings', () => {
    const read = readRunFile(PRESET, CONTEXT);
    if (read.kind !== 'preset') {
      throw new Error('not a preset');
    }

    expect(writeRunFile('Renamed', { ...read.values, cwd: '/project/app' }, CONTEXT, read.document)).toBe(
      PRESET.replace('name="Unit"', 'name="Renamed"').replace(
        '    <TestoRunnerSettings',
        '    <CommandLine workingDirectory="$PROJECT_DIR$/app" />\n    <TestoRunnerSettings',
      ),
    );
  });
});

describe('savedRunFile (S14 criteria 13, 14, 19)', () => {
  const PRESET = [
    '<component name="ProjectRunConfigurationManager">',
    '  <configuration default="false" name="Unit" type="TestoRunConfiguration" folderName="Testo">',
    '    <TestoRunnerSettings options="-q" />',
    '    <method v="2" />',
    '  </configuration>',
    '</component>',
    '',
  ].join('\n');

  it('writes the edited values over the file as it is now, its name and the rest kept', () => {
    const saved = savedRunFile(PRESET, { ...DEFAULT_PRESET_VALUES, runnerOptions: ['-q'], groups: ['db'] }, CONTEXT);
    expect(saved).toEqual({
      text: PRESET.replace('    <TestoRunnerSettings options="-q" />', '    <TestoRunnerSettings options="-q">\n      <groups>\n        <option value="db" />\n      </groups>\n    </TestoRunnerSettings>'),
    });
  });

  it('refuses a file that is no longer a Testo preset, so it stays as it is', () => {
    expect(savedRunFile('<component><configuration', DEFAULT_PRESET_VALUES, CONTEXT)).toHaveProperty('reason');
    expect(savedRunFile(fixture('gradle.run.xml'), DEFAULT_PRESET_VALUES, CONTEXT)).toEqual({ reason: 'it no longer holds a Testo run configuration' });
  });
});
