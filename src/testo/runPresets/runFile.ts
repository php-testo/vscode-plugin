import { readConfiguration, writeConfiguration } from './configuration';
import type { PresetContext } from './macros';
import type { PresetValues } from './values';
import { parseXml, writeXml, type XmlElement } from './xmlTree';

/** The configuration type of the IDEA plugin (`PS:tests/run/TestoRunConfigurationType.kt:23`). */
const TESTO_TYPE = 'TestoRunConfiguration';

/** What a `*.run.xml` file holds (spec S14, criteria 1, 2). */
export type RunFileRead =
  | { readonly kind: 'preset'; readonly name: string; readonly values: PresetValues; readonly document: XmlElement }
  | { readonly kind: 'other' }
  | { readonly kind: 'broken'; readonly reason: string };

/** The Testo preset of a `.run.xml` file's [text]; a file of another type is `other`, one not well formed `broken`. */
export function readRunFile(text: string, context: PresetContext): RunFileRead {
  let document: XmlElement;
  try {
    document = parseXml(text);
  } catch (error) {
    return { kind: 'broken', reason: error instanceof Error ? (error.message.split('\n')[0] ?? error.message) : String(error) };
  }
  const configuration = testoConfiguration(document);
  return configuration === undefined
    ? { kind: 'other' }
    : {
        kind: 'preset',
        name: configuration.attributes.find((each) => each.name === 'name')?.value ?? '',
        values: readConfiguration(configuration, context),
        document,
      };
}

/**
 * The text of a `.run.xml` file with preset [name] holding [values] (criterion 14): [document], the file as read, with
 * only its configuration's name and fields changed; without it, the envelope of the spec's appendix.
 */
export function writeRunFile(name: string, values: PresetValues, context: PresetContext, document?: XmlElement): string {
  const original = document === undefined ? undefined : testoConfiguration(document);
  if (document === undefined || original === undefined) {
    const body = writeConfiguration(values, context);
    const configuration: XmlElement = {
      name: 'configuration',
      attributes: [
        { name: 'default', value: 'false' },
        { name: 'name', value: name },
        { name: 'type', value: TESTO_TYPE },
      ],
      children: [...body.children, { name: 'method', attributes: [{ name: 'v', value: '2' }], children: [] }],
    };
    return `${writeXml({ name: 'component', attributes: [{ name: 'name', value: 'ProjectRunConfigurationManager' }], children: [configuration] })}\n`;
  }
  const written = writeConfiguration(values, context, original);
  const renamed: XmlElement = {
    ...written,
    attributes: written.attributes.map((each) => (each.name === 'name' ? { name: 'name', value: name } : each)),
  };
  return `${writeXml(replace(document, original, renamed))}\n`;
}

/**
 * What Save writes over a preset file whose [text] is as the disk holds it now (criteria 13, 14): [values] under the
 * file's own preset name; or why it writes nothing, so the file stays as it is (criterion 19).
 */
export function savedRunFile(text: string, values: PresetValues, context: PresetContext): { readonly text: string } | { readonly reason: string } {
  const read = readRunFile(text, context);
  switch (read.kind) {
    case 'preset':
      return { text: writeRunFile(read.name, values, context, read.document) };
    case 'broken':
      return { reason: `it is not a run configuration: ${read.reason}` };
    case 'other':
      return { reason: 'it no longer holds a Testo run configuration' };
  }
}

function testoConfiguration(document: XmlElement): XmlElement | undefined {
  const candidates = document.name === 'configuration' ? [document] : document.children;
  return candidates.find(
    (each): each is XmlElement =>
      typeof each !== 'string' && each.name === 'configuration' && each.attributes.some((a) => a.name === 'type' && a.value === TESTO_TYPE),
  );
}

function replace(element: XmlElement, old: XmlElement, next: XmlElement): XmlElement {
  return element === old
    ? next
    : { ...element, children: element.children.map((each) => (typeof each === 'string' ? each : replace(each, old, next))) };
}
