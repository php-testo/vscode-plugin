import { SaxesParser } from 'saxes';

/** An attribute of an element, kept in the order it was read. */
export interface XmlAttribute {
  readonly name: string;
  readonly value: string;
}

/** An element of an IDEA project file: whitespace between elements is not kept, comments are dropped. */
export interface XmlElement {
  readonly name: string;
  readonly attributes: readonly XmlAttribute[];
  /** Elements, or the text of an element that holds text, such as `<RunAsTest>true</RunAsTest>`. */
  readonly children: readonly (XmlElement | string)[];
}

/**
 * The root element of [xml], throwing on a document that is not well formed. As `readXml` of the coverage reader, the
 * parser is non-validating and loads no external DTD or entity.
 */
export function parseXml(xml: string): XmlElement {
  const parser = new SaxesParser();
  const stack: { name: string; attributes: XmlAttribute[]; children: (XmlElement | string)[] }[] = [];
  let root: XmlElement | undefined;
  let failure: Error | undefined;
  parser.on('error', (error) => {
    failure ??= error;
  });
  parser.on('opentag', (tag) => {
    const attributes = Object.entries(tag.attributes).map(([name, value]) => ({ name, value }));
    stack.push({ name: tag.name, attributes, children: [] });
  });
  parser.on('closetag', () => {
    const element = stack.pop();
    if (element === undefined) {
      return;
    }
    const parent = stack.at(-1);
    if (parent === undefined) {
      root = element;
    } else {
      parent.children.push(element);
    }
  });
  const addText = (text: string): void => {
    const parent = stack.at(-1);
    if (parent !== undefined && text.trim() !== '') {
      parent.children.push(text);
    }
  };
  parser.on('text', addText);
  // Kept as the text it holds, written back escaped: the same content for any reader.
  parser.on('cdata', addText);
  parser.write(xml).close();
  if (failure !== undefined) {
    throw failure;
  }
  if (root === undefined) {
    throw new Error('no root element');
  }
  return root;
}

/**
 * [element] as IntelliJ's `JDOMUtil.write` gives it: two spaces of indent per level, `\n` between lines, ` />` on an
 * empty element, and no line end after the last line.
 */
export function writeXml(element: XmlElement, indent = ''): string {
  const attributes = element.attributes.map((attribute) => ` ${attribute.name}="${escape(attribute.value, ATTRIBUTE)}"`).join('');
  const open = `${indent}<${element.name}${attributes}`;
  if (element.children.length === 0) {
    return `${open} />`;
  }
  const [only] = element.children;
  if (element.children.length === 1 && typeof only === 'string') {
    return `${open}>${escape(only, TEXT)}</${element.name}>`;
  }
  const inner = element.children.map((child) =>
    typeof child === 'string' ? `${indent}  ${escape(child, TEXT)}` : writeXml(child, `${indent}  `),
  );
  return [`${open}>`, ...inner, `${indent}</${element.name}>`].join('\n');
}

const TEXT: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };

/** A line end and a tab are escaped too, since a parser turns them into spaces in an attribute value. */
const ATTRIBUTE: Readonly<Record<string, string>> = { ...TEXT, '"': '&quot;', '\n': '&#10;', '\r': '&#13;', '\t': '&#9;' };

function escape(text: string, table: Readonly<Record<string, string>>): string {
  return text.replace(/[&<>"\n\r\t]/g, (char) => table[char] ?? char);
}
