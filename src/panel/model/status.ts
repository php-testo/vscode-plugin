/** The 8 Testo statuses, in the order the summary row lists them. */
export const TESTO_STATUSES = ['passed', 'failed', 'error', 'risky', 'flaky', 'skipped', 'cancelled', 'aborted'] as const;

export type TestoStatus = (typeof TESTO_STATUSES)[number];

const KNOWN = new Set<string>(TESTO_STATUSES);

/** From the worst to the best: what a folder group shows when its children differ. */
const SEVERITY: readonly TestoStatus[] = ['aborted', 'error', 'failed', 'cancelled', 'risky', 'flaky', 'skipped', 'passed'];

/** The worst of [statuses]; undefined when there is none. */
export function worstStatus(statuses: readonly TestoStatus[]): TestoStatus | undefined {
  return SEVERITY.find((status) => statuses.includes(status));
}

/** The Testo status a `status` attribute names, case ignored; undefined for anything else. */
export function toStatus(value: string | undefined): TestoStatus | undefined {
  const lower = value?.toLowerCase();
  return lower !== undefined && KNOWN.has(lower) ? (lower as TestoStatus) : undefined;
}
