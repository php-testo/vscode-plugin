/** A line of output text, or a run of lines a folding hides behind its placeholder until a click unfolds it. */
export type OutputLine =
  | { readonly kind: 'line'; readonly text: string }
  | {
      readonly kind: 'fold';
      readonly placeholder: string;
      readonly lines: readonly string[];
      /** The placeholder ends the line before the fold instead of standing on a line of its own. */
      readonly attached: boolean;
    };

/** A file reference in a line of output: the text shown as a link and where it leads, [line] counted from 1. */
export interface FileLink {
  readonly text: string;
  readonly path: string;
  readonly line: number;
}

/** The text between file references, and the references themselves. */
export type LinePart = string | FileLink;

const STACK_FRAME = /^#\d+\s/;
const INTERNAL_FUNCTION = '[internal function]:';
const TEST_CALL = /\w+\\\w+.*\(/;
const FRAME_CALL = /^#\d+ (.*)$/;

// testo-plugin's pattern is `((?:[A-Za-z]:)?[/\\][^\s:()]+)` followed by one of these. A path ends only where its run of
// `[^\s:()]` ends, since every suffix starts outside that class; so each run is scanned once instead of backtracking.
const PATH_RUN = /[^\s:()]+/g;
const SLASH = /[/\\]/;
const DRIVE_LETTER = /^[A-Za-z]$/;
const LINE_SUFFIXES = [/\((\d+)\)/y, /:(\d+)/y, / on line (\d+)/y];

type Folding = 'internal' | 'repeated';

/**
 * The lines of [text] with testo-plugin's two stack trace foldings applied, in its order: the frames after the first
 * `[internal function]` frame of a test call (`TestoStackTraceConsoleFolding`), else identical consecutive frames
 * (`TestoRepeatedFrameFolding`). As in the IntelliJ console, a line goes to the first folding that takes it, and
 * consecutive lines of one folding make one fold.
 */
export function foldStackTraces(text: string): OutputLine[] {
  const internal = internalFolding();
  const repeated = repeatedFolding();
  const result: OutputLine[] = [];
  let run: { folding: Folding; lines: string[] } | undefined;
  const close = (): void => {
    if (run !== undefined) {
      result.push(fold(run.folding, run.lines));
      run = undefined;
    }
  };
  for (const line of text.split('\n')) {
    const folding: Folding | undefined = internal(line) ? 'internal' : repeated(line) ? 'repeated' : undefined;
    if (folding === undefined) {
      close();
      result.push({ kind: 'line', text: line });
    } else if (run?.folding === folding) {
      run.lines.push(line);
    } else {
      close();
      run = { folding, lines: [line] };
    }
  }
  close();
  return result;
}

/**
 * [line] cut at its `path(N)`, `path:N` and `path on line N` references (testo-plugin's `PhpBacktraceFileFilter`).
 * Whether the file exists is left to whoever opens it.
 */
export function fileLinks(line: string): LinePart[] {
  if (!line.includes('/') && !line.includes('\\')) {
    return [line];
  }
  const parts: LinePart[] = [];
  let end = 0;
  for (const run of line.matchAll(PATH_RUN)) {
    const found = referenceIn(line, run.index, run.index + run[0].length);
    if (found === undefined || found.start < end) {
      continue;
    }
    const { start, link } = found;
    if (start > end) {
      parts.push(line.slice(end, start));
    }
    parts.push(link);
    end = start + link.text.length;
  }
  if (end < line.length) {
    parts.push(line.slice(end));
  }
  return parts;
}

/** The reference whose path is the run of [line] from [runStart] to [runEnd], if it has a slash and a line suffix. */
function referenceIn(line: string, runStart: number, runEnd: number): { start: number; link: FileLink } | undefined {
  const slash = line.slice(runStart, runEnd).search(SLASH);
  if (slash === -1 || runStart + slash + 1 === runEnd) {
    return undefined;
  }
  const hasDrive = slash === 0 && line[runStart - 1] === ':' && DRIVE_LETTER.test(line[runStart - 2] ?? '');
  const start = hasDrive ? runStart - 2 : runStart + slash;
  for (const suffix of LINE_SUFFIXES) {
    suffix.lastIndex = runEnd;
    const match = suffix.exec(line);
    if (match !== null) {
      const path = line.slice(start, runEnd);
      return { start, link: { text: path + match[0], path, line: Number(match[1]) } };
    }
  }
  return undefined;
}

function fold(folding: Folding, lines: readonly string[]): OutputLine {
  return folding === 'internal'
    ? { kind: 'fold', placeholder: `[internal stacktrace ${String(lines.length)} lines]`, lines, attached: false }
    : { kind: 'fold', placeholder: `  (repeated ${String(lines.length + 1)} times)`, lines, attached: true };
}

/** Whether a line falls in the frames after a test call's `[internal function]` frame; any other line ends them. */
function internalFolding(): (line: string) => boolean {
  let pastTestFrame = false;
  return (line) => {
    if (!STACK_FRAME.test(line)) {
      pastTestFrame = false;
      return false;
    }
    if (pastTestFrame) {
      return true;
    }
    if (line.includes(INTERNAL_FUNCTION) && TEST_CALL.test(line)) {
      pastTestFrame = true;
    }
    return false;
  };
}

/** Whether a frame repeats the call of the frame this folding saw last. */
function repeatedFolding(): (line: string) => boolean {
  let previous: string | undefined;
  return (line) => {
    const call = FRAME_CALL.exec(line)?.[1];
    const isRepeat = call !== undefined && call === previous;
    previous = call;
    return isRepeat;
  };
}
