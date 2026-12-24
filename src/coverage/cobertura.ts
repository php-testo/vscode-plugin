import type { LineCoverage, ReportFile } from './model';
import { mergeLine } from './merge';
import { resolvePath } from './paths';
import { readXml } from './xml';

/**
 * The files of a Cobertura report (criterion 8): each `<class>`'s own `<lines><line>`, the file its `filename` when
 * absolute, else `<source>/<filename>`; a relative `<source>` is resolved against [cwd], the process's working
 * directory. Two classes of one file are joined. Throws when the report is not well formed XML.
 */
export function parseCobertura(xml: string, cwd: string): ReportFile[] {
  let source: string | undefined;
  const classes: { filename: string; lines: Map<number, LineCoverage> }[] = [];
  readXml(xml, {
    open({ name, attributes, parents }) {
      const parent = parents.at(-1);
      const current = classes.at(-1);
      if (name === 'class' && attributes['filename'] !== undefined) {
        classes.push({ filename: attributes['filename'], lines: new Map() });
      } else if (name === 'line' && parent === 'lines' && parents.at(-2) === 'class' && current !== undefined) {
        const line = lineOf(attributes);
        if (line !== undefined) {
          current.lines.set(line.number, mergeLine(current.lines.get(line.number), line.coverage));
        }
      }
    },
    text(text, parents) {
      if (parents.at(-1) === 'source' && source === undefined && text.trim() !== '') {
        source = text.trim();
      }
    },
  });
  const files = new Map<string, Map<number, LineCoverage>>();
  for (const { filename, lines } of classes) {
    const file = resolvePath(resolvePath(cwd, source ?? '.'), filename);
    const joined = files.get(file) ?? new Map<number, LineCoverage>();
    for (const [number, coverage] of lines) {
      joined.set(number, mergeLine(joined.get(number), coverage));
    }
    files.set(file, joined);
  }
  return [...files].map(([file, lines]) => ({ path: file, lines }));
}

const CONDITION = /\((\d+)\/(\d+)\)/;

function lineOf(attributes: Readonly<Record<string, string>>): { number: number; coverage: LineCoverage } | undefined {
  const number = Number(attributes['number']);
  if (!Number.isInteger(number) || number < 1) {
    return undefined;
  }
  const executed = Number(attributes['hits'] ?? '0') >= 1;
  const condition = attributes['branch'] === 'true' ? CONDITION.exec(attributes['condition-coverage'] ?? '') : null;
  if (condition === null) {
    return { number, coverage: { executed } };
  }
  return { number, coverage: { executed, branches: { covered: Number(condition[1]), total: Number(condition[2]) } } };
}
