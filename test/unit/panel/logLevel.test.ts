import { describe, expect, it } from 'vitest';
import { LOG_LEVELS, isLevelVisible, toLogLevel } from '../../../src/panel/model/logLevel';

describe('log level filter (criteria 36, 37)', () => {
  it('lists the 8 PSR-3 levels, most severe first', () => {
    expect(LOG_LEVELS).toEqual(['emergency', 'alert', 'critical', 'error', 'warning', 'notice', 'info', 'debug']);
  });

  it('shows the chosen level and every level above it', () => {
    expect(isLevelVisible('warning', 'warning')).toBe(true);
    expect(isLevelVisible('emergency', 'warning')).toBe(true);
    expect(isLevelVisible('notice', 'warning')).toBe(false);
    expect(isLevelVisible('debug', 'info')).toBe(false);
    expect(isLevelVisible('DEBUG', 'debug')).toBe(true);
  });

  it('always shows messages with no level, an unknown level, stdout or stderr', () => {
    expect(isLevelVisible(undefined, 'emergency')).toBe(true);
    expect(isLevelVisible('verbose', 'emergency')).toBe(true);
    expect(isLevelVisible('stdout', 'emergency')).toBe(true);
    expect(isLevelVisible('STDERR', 'emergency')).toBe(true);
  });

  it('reads a stored level, falling back to info', () => {
    expect(toLogLevel('Warning')).toBe('warning');
    expect(toLogLevel('loud')).toBe('info');
    expect(toLogLevel(undefined)).toBe('info');
  });
});
