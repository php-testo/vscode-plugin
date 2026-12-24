import { namesConfig } from './commandLine';
import { isRecord, isStringList } from './jsonShape';

/** A `testo` task of `tasks.json` once checked (spec S8, criterion 17). */
export interface TestoTaskDefinition {
  /** The Testo arguments after the executable. */
  readonly args: readonly string[];
  /** The name of the workspace folder to run in; else the task's scope. */
  readonly folder?: string;
}

/** The task the extension lists for each workspace folder. */
export const PROVIDED_TASK = { name: 'testo run', definition: { type: 'testo', args: ['run'] } } as const;

/** [value], a task definition as VS Code hands it over, as a {@link TestoTaskDefinition}; undefined when malformed. */
export function readTaskDefinition(value: unknown): TestoTaskDefinition | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const { args, folder } = value;
  if (!isStringList(args) || (folder !== undefined && typeof folder !== 'string')) {
    return undefined;
  }
  return folder === undefined ? { args } : { args, folder };
}

/** The PHP arguments of a task: [executable], [args], and `--config` [config] when set and [args] hold none. */
export function taskArguments(executable: string, args: readonly string[], config: string | undefined): string[] {
  return [executable, ...args, ...(config === undefined || namesConfig(args) ? [] : ['--config', config])];
}

/** What a run and a task say when the Testo executable is missing (spec S8, criterion 18). */
export function testoNotFound(executable: string): string {
  return `Testo is not found at ${executable}. Install testo/testo with Composer or set testo.executable.`;
}

/** [text] with CR LF line ends: a pseudoterminal moves to the line start only on CR. */
export function terminalText(text: string): string {
  return text.replace(/\r?\n/g, '\r\n');
}
