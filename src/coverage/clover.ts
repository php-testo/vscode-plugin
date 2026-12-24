import type { LineCoverage, ReportFile } from './model';
import { mergeLine } from './merge';
import { resolvePath } from './paths';
import { readXml } from './xml';

/**
 * The files of a Clover report (criterion 9): each `<file name>`, resolved against [cwd] when relative; each `<line
 * num>` executed when `count` ≥ 1; a `type="cond"` line has `truecount` covered branches of `truecount + falsecount`
 * and is executed when `truecount` ≥ 1. Two entries of one file are joined. Throws when the report is not well formed.
 */
export function parseClover(xml: string, cwd: string): ReportFile[] {
  const files = new Map<string, Map<number, LineCoverage>>();
  let current: Map<number, LineCoverage> | undefined;
  readXml(xml, {
    open({ name, attributes, parents }) {
      if (name === 'file' && attributes['name'] !== undefined) {
        const file = resolvePath(cwd, attributes['name']);
        current = files.get(file) ?? new Map<number, LineCoverage>();
        files.set(file, current);
      } else if (name === 'line' && parents.at(-1) === 'file' && current !== undefined) {
        const line = lineOf(attributes);
        if (line !== undefined) {
          current.set(line.number, mergeLine(current.get(line.number), line.coverage));
        }
      }
    },
  });
  return [...files].map(([file, lines]) => ({ path: file, lines }));
}

function lineOf(attributes: Readonly<Record<string, string>>): { number: number; coverage: LineCoverage } | undefined {
  const number = Number(attributes['num']);
  if (!Number.isInteger(number) || number < 1) {
    return undefined;
  }
  if (attributes['type'] !== 'cond') {
    return { number, coverage: { executed: Number(attributes['count'] ?? '0') >= 1 } };
  }
  const covered = Number(attributes['truecount'] ?? '0');
  const total = covered + Number(attributes['falsecount'] ?? '0');
  return { number, coverage: { executed: covered >= 1, branches: { covered, total } } };
}
