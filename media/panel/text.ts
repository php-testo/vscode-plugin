import { fileLinks, foldStackTraces } from '../../src/panel/model/outputText';
import { element } from './dom';

/** What the text of an output tab needs from the page. */
export interface TextActions {
  openFile(path: string, line: number): void;
  /** Whether the fold with [key] was unfolded; the page keeps it across renders. */
  isUnfolded(key: string): boolean;
  unfold(key: string): void;
}

/**
 * The nodes of [text] for a `pre`: file references as links (criterion 43), and with [fold] the stack trace foldings
 * of the Output tab (42). [key] names the text among the tab's, so a fold stays open when the next state arrives.
 */
export function renderText(text: string, key: string, fold: boolean, actions: TextActions): Node[] {
  if (!fold) {
    return lineNodes(text.split('\n'), actions);
  }
  const lines: Node[][] = [];
  foldStackTraces(text).forEach((line, index) => {
    if (line.kind === 'line') {
      lines.push(linked(line.text, actions));
      return;
    }
    const foldKey = `${key}:${String(index)}`;
    if (actions.isUnfolded(foldKey)) {
      lines.push(...line.lines.map((each) => linked(each, actions)));
      return;
    }
    const placeholder = element('span', 'fold', line.placeholder);
    placeholder.dataset['fold'] = foldKey;
    placeholder.title = 'Click to unfold';
    placeholder.addEventListener('click', () => {
      actions.unfold(foldKey);
    });
    const previous = lines.at(-1);
    if (line.attached && previous !== undefined) {
      previous.push(placeholder);
    } else {
      lines.push([placeholder]);
    }
  });
  return join(lines);
}

function lineNodes(lines: readonly string[], actions: TextActions): Node[] {
  return join(lines.map((line) => linked(line, actions)));
}

function join(lines: readonly Node[][]): Node[] {
  return lines.flatMap((line, index) => (index === 0 ? line : [document.createTextNode('\n'), ...line]));
}

function linked(line: string, actions: TextActions): Node[] {
  return fileLinks(line).map((part) => {
    if (typeof part === 'string') {
      return document.createTextNode(part);
    }
    const link = element('a', 'file-link', part.text);
    link.setAttribute('href', '#');
    link.dataset['path'] = part.path;
    link.dataset['line'] = String(part.line);
    link.addEventListener('click', (event) => {
      event.preventDefault();
      actions.openFile(part.path, part.line);
    });
    return link;
  });
}
