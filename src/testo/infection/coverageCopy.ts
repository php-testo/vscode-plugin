import { cpSync, copyFileSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { readXml } from '../../coverage/xml';

/** The reports of a ready process (spec S9, criterion 3). */
export interface ProcessReports {
  /** The coverage-xml folder, the one holding `index.xml`. */
  readonly coverageXml: string;
  readonly junit: string;
}

/** A `<file>` of coverage-xml's `index.xml`. */
interface IndexFile {
  readonly name: string;
  readonly href: string;
  executed: number;
}

/** Code run through eval(): PHP reports it as a file of its own, which is no source and, on Windows, no path either. */
const EVALUATED = /\(\d+\) : eval\(\)'d code$/;

/**
 * The sources the run's tests executed a line of, relative to the project root as coverage-xml names them, the same on
 * the host and in a container (`KI:TestoInfectionReports.kt:45-58`).
 */
export function coveredSourceFiles(coverageXml: string): string[] {
  return indexFiles(readFileSync(path.join(coverageXml, 'index.xml'), 'utf8'))
    .filter((file) => !EVALUATED.test(file.name) && file.executed > 0 && file.href !== '')
    .map((file) => file.href.replace(/\.xml$/, ''));
}

/** The project root the sources are relative to, as the interpreter named it; undefined when the index names none. */
export function coverageRoot(coverageXml: string): string | undefined {
  let root: string | undefined;
  readXml(readFileSync(path.join(coverageXml, 'index.xml'), 'utf8'), {
    open(element) {
      if (element.name === 'project' && root === undefined && (element.attributes['source'] ?? '') !== '') {
        root = element.attributes['source'];
      }
    },
  });
  return root;
}

/**
 * Copies the reports into [target], emptied first, as `coverage-xml/` and `junit.xml`: Infection finds `index.xml` and
 * `*junit.xml` anywhere under `--coverage` (criterion 6). The copied index leaves out each file Infection could not
 * read, since it stops at the first: eval()'d code, and an entry with no report beside the index.
 */
export function assembleCoverage(reports: ProcessReports, target: string): void {
  rmSync(target, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });
  const coverageXml = path.join(target, 'coverage-xml');
  cpSync(reports.coverageXml, coverageXml, { recursive: true });
  copyFileSync(reports.junit, path.join(target, 'junit.xml'));
  const index = path.join(coverageXml, 'index.xml');
  const text = readFileSync(index, 'utf8');
  const kept = withoutUnreadable(text, coverageXml);
  if (kept !== text) {
    writeFileSync(index, kept);
  }
}

/** A whole `<file>` element: self-closing, or up to its `</file>`; attribute values may hold `>`. */
const FILE_ELEMENT = /<file\b(?:[^>"']|"[^"]*"|'[^']*')*?(?:\/>|>[\s\S]*?<\/file>)/g;

function withoutUnreadable(index: string, coverageXml: string): string {
  return index.replace(FILE_ELEMENT, (element) => {
    const [file] = indexFiles(element);
    const unreadable = file === undefined || EVALUATED.test(file.name) || file.href === '' || !isFile(path.join(coverageXml, file.href));
    return unreadable ? '' : element;
  });
}

function indexFiles(xml: string): IndexFile[] {
  const files: IndexFile[] = [];
  readXml(xml, {
    open(element) {
      if (element.name === 'file') {
        files.push({ name: element.attributes['name'] ?? '', href: element.attributes['href'] ?? '', executed: 0 });
      } else if (element.name === 'lines' && element.parents.at(-1) === 'totals' && element.parents.at(-2) === 'file') {
        const file = files.at(-1);
        if (file !== undefined) {
          file.executed = Number.parseInt(element.attributes['executed'] ?? '', 10) || 0;
        }
      }
    },
  });
  return files;
}

/** Whether [file] is a file; false when it is missing or cannot be read. */
export function isFile(file: string): boolean {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
}
