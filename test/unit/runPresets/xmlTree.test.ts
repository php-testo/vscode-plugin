import { describe, expect, it } from 'vitest';
import { parseXml, writeXml } from '../../../src/testo/runPresets/xmlTree';
import { configurationOf, fixture } from './baselines';

describe('parseXml and writeXml (S14 criterion 14, the format)', () => {
  it.each([
    ['persistence.txt', 'defaults'],
    ['persistence.txt', 'every field'],
    ['persistence-legacy.txt', 'legacy input'],
    ['persistence-legacy.txt', 'written back'],
  ])('writes %s «%s» back byte for byte', (file, title) => {
    const xml = configurationOf(file, title);

    expect(writeXml(parseXml(xml))).toBe(xml);
  });

  it('writes a .run.xml PhpStorm wrote back byte for byte: text content, empty values and macros', () => {
    const file = fixture('gradle.run.xml');

    expect(`${writeXml(parseXml(file))}\n`).toBe(file);
  });

  it('escapes attribute values as IDEA does', () => {
    // testo/.idea/php.xml: `<skipped_function name="Composer\Autoload\ClassLoader-&gt;loadClass" />`;
    // testo/.idea/php-test-framework.xml: `<info id="Local\vendor/bin/testo" version="0.10.2&#10;" />`.
    const element = { name: 'option', attributes: [{ name: 'value', value: 'a->b & "c" \'d\' <e>\n' }], children: [] };

    expect(writeXml(element)).toBe('<option value="a-&gt;b &amp; &quot;c&quot; \'d\' &lt;e&gt;&#10;" />');
  });

  it('keeps a tab and a carriage return in a value through a write and a read', () => {
    const element = { name: 'env', attributes: [{ name: 'value', value: 'a\tb\r\nc' }], children: [] };

    expect(parseXml(writeXml(element))).toEqual(element);
  });

  it('keeps the order of attributes as read', () => {
    const element = parseXml('<a z="1" b="2" m="3" />');

    expect(element.attributes.map((attribute) => attribute.name)).toEqual(['z', 'b', 'm']);
  });

  it('throws on a document that is not well formed', () => {
    expect(() => parseXml('<configuration><CommandLine></configuration>')).toThrow();
    expect(() => parseXml('')).toThrow();
  });
});
