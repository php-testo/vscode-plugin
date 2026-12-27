import { describe, expect, it } from 'vitest';
import { offeredBesides, pickedValue } from '../../../src/form/model/tagPick';

describe('pickedValue (S23 criteria 1-3)', () => {
  const offered = ['Unit', 'Feature'];

  it('takes an offered value a pick from the suggestions put in the box', () => {
    expect(pickedValue('insertReplacementText', 'Feature', offered)).toBe('Feature');
  });

  it('takes nothing typed, even text equal to an offered value', () => {
    expect(pickedValue('insertText', 'Unit', offered)).toBeUndefined();
    expect(pickedValue(undefined, 'Unit', offered)).toBeUndefined();
  });

  it('takes no replacement that is not an offered value, such as a spelling fix', () => {
    expect(pickedValue('insertReplacementText', 'Units', offered)).toBeUndefined();
  });
});

describe('offeredBesides (S23 criterion 4)', () => {
  it('leaves out the values that are tags of the field already, in the offered order', () => {
    expect(offeredBesides(['test', 'inline', 'bench'], ['bench', 'test'])).toEqual(['inline']);
  });
});
