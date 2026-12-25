import type { CoverageFormat } from '../../coverage/settings';
import {
  COMMAND_LINE_FIELDS,
  COMMAND_LINE_ORDER,
  ENGINE_FIELD,
  LEGACY_LISTS,
  LIST_VALUES,
  RUNNER_CHILDREN,
  RUNNER_FIELDS,
  RUNNER_ORDER,
  sameValue,
  type AttributeField,
  type RunnerList,
} from './fields';
import type { PresetContext } from './macros';
import { DEFAULT_PRESET_VALUES, type PresetValues } from './values';
import type { XmlAttribute, XmlElement } from './xmlTree';

const RUNNER = 'TestoRunnerSettings';
const COMMAND_LINE = 'CommandLine';
const INTERPRETER = 'PhpTestInterpreterSettings';
const INTERPRETER_NAME = 'interpreterName';

/** The values of a `<configuration>` element (spec S14, criterion 3 and the appendix). */
export function readConfiguration(configuration: XmlElement, context: PresetContext): PresetValues {
  const runner = child(configuration, RUNNER);
  const commandLine = child(configuration, COMMAND_LINE);
  const r = <T>(name: keyof typeof RUNNER_FIELDS, field: AttributeField<T>): T =>
    field.read(attribute(runner, name), context);
  const formats: CoverageFormat[] = [];
  if (r('coverage_cobertura', RUNNER_FIELDS.coverage_cobertura)) formats.push('cobertura');
  if (r('coverage_clover', RUNNER_FIELDS.coverage_clover)) formats.push('clover');
  if (r('coverage_xml', RUNNER_FIELDS.coverage_xml)) formats.push('coverage-xml');
  const commaNames = (text: string | undefined): string[] | undefined =>
    text === undefined || text === '' ? undefined : text.split(',').map((name) => name.trim()).filter((name) => name !== '');
  const single = (text: string | undefined): string[] | undefined => (text === undefined || text === '' ? undefined : [text]);
  return {
    interpreterName: interpreterOption(commandLine)?.attributes.find((each) => each.name === 'value')?.value,
    phpOptions: COMMAND_LINE_FIELDS.parameters.read(attribute(commandLine, 'parameters'), context),
    cwd: COMMAND_LINE_FIELDS.workingDirectory.read(attribute(commandLine, 'workingDirectory'), context),
    env: readEnv(commandLine),
    config: r('use_alternative_configuration_file', RUNNER_FIELDS.use_alternative_configuration_file)
      ? r('configuration_file', RUNNER_FIELDS.configuration_file)
      : '',
    runnerOptions: runner === undefined ? DEFAULT_PRESET_VALUES.runnerOptions : r('options', RUNNER_FIELDS.options),
    executable: r('binary', RUNNER_FIELDS.binary),
    coverageEngine: ENGINE_FIELD.read(optionValue(runner, 'coverageEngine'), context),
    coverageFormats: formats,
    coverageLevel: r('coverage_level', RUNNER_FIELDS.coverage_level),
    coverageOptions: r('coverage_options', RUNNER_FIELDS.coverage_options),
    reportsHtml: r('log_html', RUNNER_FIELDS.log_html),
    reportsJunit: r('log_junit', RUNNER_FIELDS.log_junit),
    infection: {
      scope: r('infection_scope', RUNNER_FIELDS.infection_scope),
      gitDiffBase: r('infection_git_diff_base', RUNNER_FIELDS.infection_git_diff_base),
      threads: r('infection_threads', RUNNER_FIELDS.infection_threads),
      onlyCoveringTestCases: r('infection_only_covering_test_cases', RUNNER_FIELDS.infection_only_covering_test_cases),
      withUncovered: r('infection_with_uncovered', RUNNER_FIELDS.infection_with_uncovered),
      timeoutsAsEscaped: r('infection_timeouts_as_escaped', RUNNER_FIELDS.infection_timeouts_as_escaped),
      mutators: r('infection_mutators', RUNNER_FIELDS.infection_mutators),
      staticAnalysisTool: r('infection_static_analysis_tool', RUNNER_FIELDS.infection_static_analysis_tool),
      options: r('infection_options', RUNNER_FIELDS.infection_options),
    },
    // The legacy attributes win, as in `K:launch/TestoSavedConfiguration.kt` readSelection; only groups split at commas.
    types: single(attribute(runner, 'testo_type')) ?? listValues(runner, 'testo_types'),
    suites: single(attribute(runner, 'suite')) ?? listValues(runner, 'suites'),
    groups: commaNames(attribute(runner, 'group')) ?? listValues(runner, 'groups'),
    excludeGroups: commaNames(attribute(runner, 'exclude_group')) ?? listValues(runner, 'exclude_groups'),
  };
}

/**
 * [configuration] with [values] written into it (criterion 14): defaults left out, IDEA's order, and every attribute
 * and child the values have no field for kept as read. Without [configuration], a `<configuration>` of its own.
 */
export function writeConfiguration(values: PresetValues, context: PresetContext, configuration?: XmlElement): XmlElement {
  const original = configuration ?? { name: 'configuration', attributes: [], children: [] };
  const commandLine = writeCommandLine(values, context, child(original, COMMAND_LINE));
  const runner = writeRunner(values, context, child(original, RUNNER));
  const has = (name: string): boolean => child(original, name) !== undefined;
  const children: (XmlElement | string)[] = [];
  const add = (...elements: (XmlElement | undefined)[]): void => {
    children.push(...elements.filter((each): each is XmlElement => each !== undefined));
  };
  // Each keeps its place; a new CommandLine goes before TestoRunnerSettings and a new TestoRunnerSettings after it, as IDEA
  // writes them; with neither read, both go first.
  for (const each of original.children) {
    if (typeof each !== 'string' && each.name === COMMAND_LINE) {
      add(commandLine, has(RUNNER) ? undefined : runner);
    } else if (typeof each !== 'string' && each.name === RUNNER) {
      add(has(COMMAND_LINE) ? undefined : commandLine, runner);
    } else {
      children.push(each);
    }
  }
  if (!has(COMMAND_LINE) && !has(RUNNER)) {
    children.unshift(...[commandLine, runner].filter((each): each is XmlElement => each !== undefined));
  }
  return { name: original.name, attributes: original.attributes, children };
}

function writeRunner(values: PresetValues, context: PresetContext, original: XmlElement | undefined): XmlElement | undefined {
  const attributes: XmlAttribute[] = [];
  for (const name of RUNNER_ORDER) {
    const value = Object.hasOwn(RUNNER_FIELDS, name)
      ? RUNNER_FIELDS[name as keyof typeof RUNNER_FIELDS].text(values, context, attribute(original, name))
      : attribute(original, name);
    if (value !== undefined) {
      attributes.push({ name, value });
    }
  }
  const known = new Set<string>([...RUNNER_ORDER, ...LEGACY_LISTS]);
  attributes.push(...(original?.attributes ?? []).filter((each) => !known.has(each.name)));

  const children: (XmlElement | string)[] = [];
  for (const slot of RUNNER_CHILDREN) {
    const written = 'list' in slot ? writeList(slot.list, values, original) : writeOption(slot.option, values, context, original);
    if (written !== undefined) {
      children.push(written);
    }
  }
  children.push(...(original?.children ?? []).filter((each) => typeof each === 'string' || !isRunnerChild(each)));

  // Nothing but the default options: the element is left out (`BL:persistence.txt` «defaults»). An empty element stays:
  // it means no options, and leaving it out would read back as the default ones (`K:launch/TestoSavedConfiguration.kt:46-47`).
  const [only] = attributes;
  const onlyDefaultOptions =
    attributes.length === 1 && only?.name === 'options' && sameValue(RUNNER_FIELDS.options.read(only.value, context), DEFAULT_PRESET_VALUES.runnerOptions);
  return onlyDefaultOptions && children.length === 0 ? undefined : { name: RUNNER, attributes, children };
}

function writeOption(name: string, values: PresetValues, context: PresetContext, runner: XmlElement | undefined): XmlElement | undefined {
  const original = runner?.children.find((each): each is XmlElement => typeof each !== 'string' && isOption(each, name));
  if (name !== 'coverageEngine') {
    return original;
  }
  const text = ENGINE_FIELD.text(values, context, original === undefined ? undefined : attribute(original, 'value'));
  if (text === undefined) {
    return undefined;
  }
  return original !== undefined && attribute(original, 'value') === text
    ? original
    : { name: 'option', attributes: [{ name: 'name', value: name }, { name: 'value', value: text }], children: [] };
}

function writeList(name: RunnerList, values: PresetValues, runner: XmlElement | undefined): XmlElement | undefined {
  const wanted = LIST_VALUES[name](values);
  const original = child(runner, name);
  if (original !== undefined && sameValue(listValues(runner, name), wanted)) {
    return original;
  }
  return wanted.length === 0
    ? undefined
    : { name, attributes: [], children: wanted.map((value) => ({ name: 'option', attributes: [{ name: 'value', value }], children: [] })) };
}

function writeCommandLine(values: PresetValues, context: PresetContext, original: XmlElement | undefined): XmlElement | undefined {
  const attributes: XmlAttribute[] = [];
  for (const name of COMMAND_LINE_ORDER) {
    const value =
      name === 'pass_parent_envs'
        ? attribute(original, name)
        : COMMAND_LINE_FIELDS[name].text(values, context, attribute(original, name));
    if (value !== undefined) {
      attributes.push({ name, value });
    }
  }
  const known = new Set<string>(COMMAND_LINE_ORDER);
  attributes.push(...(original?.attributes ?? []).filter((each) => !known.has(each.name)));

  let children = [...(original?.children ?? [])];
  const interpreter = writeInterpreter(values.interpreterName, child(original, INTERPRETER));
  const interpreterAt = children.findIndex((each) => typeof each !== 'string' && each.name === INTERPRETER);
  if (interpreterAt >= 0) {
    children.splice(interpreterAt, 1, ...(interpreter === undefined ? [] : [interpreter]));
  } else if (interpreter !== undefined) {
    children.unshift(interpreter);
  }
  const envs = writeEnv(values.env, original);
  const envsAt = children.findIndex((each) => typeof each !== 'string' && each.name === 'envs');
  if (envsAt >= 0) {
    children.splice(envsAt, 1, ...(envs === undefined ? [] : [envs]));
  } else if (envs !== undefined) {
    children = [...children, envs];
  }
  return attributes.length === 0 && children.length === 0 ? undefined : { name: COMMAND_LINE, attributes, children };
}

/** Without a name in the values, the file keeps whichever name it holds, as IDEA does (`K:launch/TestoSavedConfiguration.kt:122`). */
function writeInterpreter(name: string | undefined, original: XmlElement | undefined): XmlElement | undefined {
  const others = (original?.children ?? []).filter((each) => typeof each === 'string' || !isOption(each, INTERPRETER_NAME));
  const old = original?.children.find((each): each is XmlElement => typeof each !== 'string' && isOption(each, INTERPRETER_NAME));
  const option =
    name === undefined || (old !== undefined && attribute(old, 'value') === name)
      ? old
      : { name: 'option', attributes: [{ name: 'name', value: INTERPRETER_NAME }, { name: 'value', value: name }], children: [] };
  const children = option === undefined ? others : [option, ...others];
  return children.length === 0 && (original?.attributes.length ?? 0) === 0
    ? undefined
    : { name: INTERPRETER, attributes: original?.attributes ?? [], children };
}

function writeEnv(env: Readonly<Record<string, string>>, commandLine: XmlElement | undefined): XmlElement | undefined {
  const original = child(commandLine, 'envs');
  if (original !== undefined && sameValue(readEnv(commandLine), env)) {
    return original;
  }
  const entries = Object.entries(env);
  return entries.length === 0
    ? undefined
    : {
        name: 'envs',
        attributes: [],
        children: entries.map(([name, value]) => ({ name: 'env', attributes: [{ name: 'name', value: name }, { name: 'value', value }], children: [] })),
      };
}

function readEnv(commandLine: XmlElement | undefined): Record<string, string> {
  const env: Record<string, string> = {};
  for (const each of child(commandLine, 'envs')?.children ?? []) {
    const name = typeof each === 'string' || each.name !== 'env' ? undefined : attribute(each, 'name');
    if (typeof each !== 'string' && name !== undefined) {
      env[name] = attribute(each, 'value') ?? '';
    }
  }
  return env;
}

function listValues(runner: XmlElement | undefined, name: string): string[] {
  return (child(runner, name)?.children ?? []).flatMap((each) => {
    const value = typeof each === 'string' ? undefined : attribute(each, 'value');
    return value === undefined ? [] : [value];
  });
}

function interpreterOption(commandLine: XmlElement | undefined): XmlElement | undefined {
  return child(commandLine, INTERPRETER)?.children.find((each): each is XmlElement => typeof each !== 'string' && isOption(each, INTERPRETER_NAME));
}

function optionValue(runner: XmlElement | undefined, name: string): string | undefined {
  const option = runner?.children.find((each): each is XmlElement => typeof each !== 'string' && isOption(each, name));
  return option === undefined ? undefined : attribute(option, 'value');
}

function isRunnerChild(element: XmlElement): boolean {
  return RUNNER_CHILDREN.some((slot) => ('list' in slot ? element.name === slot.list : isOption(element, slot.option)));
}

function isOption(element: XmlElement, name: string): boolean {
  return element.name === 'option' && attribute(element, 'name') === name;
}

function child(element: XmlElement | undefined, name: string): XmlElement | undefined {
  return element?.children.find((each): each is XmlElement => typeof each !== 'string' && each.name === name);
}

function attribute(element: XmlElement | undefined, name: string): string | undefined {
  return element?.attributes.find((each) => each.name === name)?.value;
}

