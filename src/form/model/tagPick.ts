/**
 * The value a tag field adds on an `input` event, or undefined when the event adds none: only a pick from the field's
 * suggestions adds a tag, which the browser marks as `insertReplacementText`; typing waits for Enter (spec S23, Q1).
 */
export function pickedValue(inputType: string | undefined, value: string, offered: readonly string[]): string | undefined {
  return inputType === 'insertReplacementText' && offered.includes(value) ? value : undefined;
}

/** The values a tag field suggests: [offered] less those already among its [tags] (spec S23, criterion 4). */
export function offeredBesides(offered: readonly string[], tags: readonly string[]): string[] {
  return offered.filter((value) => !tags.includes(value));
}
