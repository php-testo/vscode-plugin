/** An element with [className] and [children]; strings become text nodes, so nothing is parsed as HTML. */
export function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const created = document.createElement(tag);
  if (className !== '') {
    created.className = className;
  }
  created.append(...children);
  return created;
}

/** The icon of a Testo status or verdict: a span the style sheet gives the light or dark SVG. */
export function statusIcon(name: string): HTMLElement {
  const icon = element('span', `status-icon status-${name}`);
  icon.setAttribute('aria-hidden', 'true');
  return icon;
}

/** The spinning codicon of a node or run still going. */
export function spinner(): HTMLElement {
  const icon = element('span', 'codicon codicon-loading codicon-modifier-spin');
  icon.setAttribute('aria-hidden', 'true');
  return icon;
}
