import { describe, expect, it } from 'vitest';
import { parseInfectionOptionsMessage } from '../../../src/form/infectionProtocol';

// Spec S17 criteria 3, 4, 7: what the «Infection Options» webview may post, checked where it enters the extension.

describe('a message of the «Infection Options» webview', () => {
  it('is ready, a folder, an edit or the link to all options', () => {
    expect(parseInfectionOptionsMessage({ type: 'ready' })).toEqual({ type: 'ready' });
    expect(parseInfectionOptionsMessage({ type: 'allOptions' })).toEqual({ type: 'allOptions' });
    expect(parseInfectionOptionsMessage({ type: 'chooseFolder', uri: 'file:///b' })).toEqual({ type: 'chooseFolder', uri: 'file:///b' });
    expect(parseInfectionOptionsMessage({ type: 'set', key: 'infection.threads', value: '4' })).toEqual({ type: 'set', key: 'infection.threads', value: '4' });
    expect(parseInfectionOptionsMessage({ type: 'set', key: 'infection.withUncovered', value: true })).toEqual({ type: 'set', key: 'infection.withUncovered', value: true });
  });

  it('is refused when its shape is not one of them', () => {
    expect(parseInfectionOptionsMessage(null)).toBeUndefined();
    expect(parseInfectionOptionsMessage('ready')).toBeUndefined();
    expect(parseInfectionOptionsMessage({ type: 'save' })).toBeUndefined();
    expect(parseInfectionOptionsMessage({ type: 'chooseFolder' })).toBeUndefined();
    // A key of another view, or one the view does not show.
    expect(parseInfectionOptionsMessage({ type: 'set', key: 'php', value: '/usr/bin/php' })).toBeUndefined();
    expect(parseInfectionOptionsMessage({ type: 'set', key: 'infection.mutators', value: '@default' })).toBeUndefined();
    expect(parseInfectionOptionsMessage({ type: 'set', key: 'infection.threads', value: 4 })).toBeUndefined();
    expect(parseInfectionOptionsMessage({ type: 'set', key: 'infection.scope', value: ['all'] })).toBeUndefined();
  });
});
