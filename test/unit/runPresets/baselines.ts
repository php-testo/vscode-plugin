import { readFileSync } from 'node:fs';
import * as path from 'node:path';

const FIXTURES = path.join(__dirname, '..', '..', 'fixtures', 'run-presets');

/** A file of `test/fixtures/run-presets/` as text. */
export function fixture(name: string): string {
  return readFileSync(path.join(FIXTURES, name), 'utf8');
}

/** The lines of section `== <title>` of a baseline file, up to the next section. */
export function section(file: string, title: string): string {
  const lines = fixture(file).split('\n');
  const start = lines.indexOf(`== ${title}`);
  if (start < 0) {
    throw new Error(`${file} has no section «${title}»`);
  }
  const end = lines.findIndex((line, index) => index > start && line.startsWith('== '));
  return lines.slice(start + 1, end < 0 ? undefined : end).join('\n');
}

/** The `<configuration>` element at the start of a section, without the dump lines after it. */
export function configurationOf(file: string, title: string): string {
  const text = section(file, title);
  if (text.startsWith('<configuration />')) {
    return '<configuration />';
  }
  const close = '</configuration>';
  return text.slice(0, text.indexOf(close) + close.length);
}
