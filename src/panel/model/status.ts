/** The 8 Testo statuses, in the order the summary row lists them. */
export const TESTO_STATUSES = ['passed', 'failed', 'error', 'risky', 'flaky', 'skipped', 'cancelled', 'aborted'] as const;

export type TestoStatus = (typeof TESTO_STATUSES)[number];

const KNOWN = new Set<string>(TESTO_STATUSES);

/** The Testo status a `status` attribute names, case ignored; undefined for anything else. */
export function toStatus(value: string | undefined): TestoStatus | undefined {
  const lower = value?.toLowerCase();
  return lower !== undefined && KNOWN.has(lower) ? (lower as TestoStatus) : undefined;
}
