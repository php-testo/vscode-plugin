import { SaxesParser } from 'saxes';

/** An element of an XML document as it opens: its name, attributes, and the names of the elements around it. */
export interface OpenElement {
  readonly name: string;
  readonly attributes: Readonly<Record<string, string>>;
  /** The names of the enclosing elements, outermost first. */
  readonly parents: readonly string[];
}

/** What a reader of an XML document hears: each element opening, and the text directly inside one. */
export interface XmlHandler {
  open(element: OpenElement): void;
  text?(text: string, parents: readonly string[]): void;
}

/**
 * Reads [xml] into [handler], throwing on a document that is not well formed. The parser is non-validating: a DOCTYPE
 * is read past, and no external DTD or entity is ever loaded (spec S6, risks).
 */
export function readXml(xml: string, handler: XmlHandler): void {
  const parser = new SaxesParser();
  const stack: string[] = [];
  let failure: Error | undefined;
  parser.on('error', (error) => {
    failure ??= error;
  });
  parser.on('opentag', (tag) => {
    handler.open({ name: tag.name, attributes: { ...tag.attributes }, parents: [...stack] });
    if (!tag.isSelfClosing) {
      stack.push(tag.name);
    }
  });
  parser.on('closetag', (tag) => {
    if (!tag.isSelfClosing) {
      stack.pop();
    }
  });
  parser.on('text', (text) => {
    handler.text?.(text, stack);
  });
  parser.write(xml).close();
  if (failure !== undefined) {
    throw failure;
  }
}
