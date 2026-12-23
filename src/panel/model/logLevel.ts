/** The PSR-3 levels, most severe first: a chosen level shows itself and every level before it. */
export const LOG_LEVELS = ['emergency', 'alert', 'critical', 'error', 'warning', 'notice', 'info', 'debug'] as const;

export type LogLevel = (typeof LOG_LEVELS)[number];

/** The level `testo.console.minLogLevel` falls back to. */
export const DEFAULT_LOG_LEVEL: LogLevel = 'info';

const ALWAYS_SHOWN: ReadonlySet<string> = new Set(['stdout', 'stderr']);

/** The level a stored or posted value names, case ignored; the default for anything else. */
export function toLogLevel(value: unknown): LogLevel {
  const lower = typeof value === 'string' ? value.toLowerCase() : undefined;
  return LOG_LEVELS.find((level) => level === lower) ?? DEFAULT_LOG_LEVEL;
}

/**
 * Whether a message of [level] shows under the minimum [min]. No level, an unknown one, `stdout` and `stderr` are not
 * log levels and always show (criterion 37).
 */
export function isLevelVisible(level: string | undefined, min: LogLevel): boolean {
  const lower = level?.toLowerCase();
  if (lower === undefined || ALWAYS_SHOWN.has(lower)) {
    return true;
  }
  const index = LOG_LEVELS.findIndex((each) => each === lower);
  return index < 0 || index <= LOG_LEVELS.indexOf(min);
}
