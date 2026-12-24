/** What `testo.infection.scope` mutates: the covered code, the changed lines, or everything (spec S9, criterion 7). */
export type InfectionScope = 'covered' | 'git-lines' | 'all';

/** The `testo.infection.*` settings (spec S9, Q3). */
export interface InfectionSettings {
  readonly scope: InfectionScope;
  readonly gitDiffBase: string;
  readonly threads: string;
  readonly onlyCoveringTestCases: boolean;
  readonly withUncovered: boolean;
  readonly timeoutsAsEscaped: boolean;
  readonly mutators: string;
  readonly staticAnalysisTool: string;
  /** Infection options added last, one argument each. */
  readonly options: readonly string[];
}

export const DEFAULT_INFECTION_SETTINGS: InfectionSettings = {
  scope: 'covered',
  gitDiffBase: '',
  threads: '',
  onlyCoveringTestCases: false,
  withUncovered: false,
  timeoutsAsEscaped: false,
  mutators: '',
  staticAnalysisTool: '',
  options: [],
};

/** The scopes `testo.infection.scope` takes. */
export const INFECTION_SCOPES: readonly string[] = ['covered', 'git-lines', 'all'];

/** Whether [value] is a threads value: empty, max or a whole number from 1, spaces at its ends aside. */
export function isInfectionThreads(value: string): boolean {
  return /^(|max|[1-9][0-9]*)$/.test(value.trim());
}

function isScope(value: unknown): value is InfectionScope {
  return typeof value === 'string' && INFECTION_SCOPES.includes(value);
}

function isStringList(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((each) => typeof each === 'string');
}

/** The settings read through [get] by key under `testo.infection`; a value outside its type or choices gets the default (criterion 8). */
export function readInfectionSettings(get: (key: keyof InfectionSettings) => unknown): InfectionSettings {
  const text = (key: 'gitDiffBase' | 'threads' | 'mutators' | 'staticAnalysisTool'): string => {
    const value = get(key);
    return typeof value === 'string' ? value : DEFAULT_INFECTION_SETTINGS[key];
  };
  const flag = (key: 'onlyCoveringTestCases' | 'withUncovered' | 'timeoutsAsEscaped'): boolean => {
    const value = get(key);
    return typeof value === 'boolean' ? value : DEFAULT_INFECTION_SETTINGS[key];
  };
  const scope = get('scope');
  const options = get('options');
  return {
    scope: isScope(scope) ? scope : DEFAULT_INFECTION_SETTINGS.scope,
    gitDiffBase: text('gitDiffBase'),
    threads: isInfectionThreads(text('threads')) ? text('threads').trim() : DEFAULT_INFECTION_SETTINGS.threads,
    onlyCoveringTestCases: flag('onlyCoveringTestCases'),
    withUncovered: flag('withUncovered'),
    timeoutsAsEscaped: flag('timeoutsAsEscaped'),
    mutators: text('mutators'),
    staticAnalysisTool: text('staticAnalysisTool'),
    options: isStringList(options) ? options : DEFAULT_INFECTION_SETTINGS.options,
  };
}
