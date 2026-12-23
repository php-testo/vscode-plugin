/** The run time split into the phases the panel can tell apart; all in milliseconds. */
export interface TimingSnapshot {
  /** First process start to the end of the run, or to now while it runs. */
  readonly totalMs: number;
  /** Start to the first `testStarted`: PHP boot, autoload, config, discovery. */
  readonly startupMs: number;
  /** First `testStarted` to the last test event; to now while the run goes on. */
  readonly testsMs: number;
  /** The sum of each test's last reported `duration`: above {@link testsMs} by what ran concurrently. */
  readonly summedTestsMs: number;
  /** Last test event to the end. */
  readonly postProcessingMs: number;
  readonly finished: boolean;
}

/** One line of the time cell's tooltip. */
export interface TooltipLine {
  readonly label: string;
  readonly value: string;
  readonly bold: boolean;
}

/** How far the summed time must stand from the window to be worth a line (testo-plugin's `BOOST_FLOOR`). */
const BOOST_FLOOR = 1.05;

/** The four marks of a run and each test's own duration, as testo-plugin's `TestoRunTimings` keeps them. */
export class RunTimings {
  private startedAt: number | undefined;
  private firstTestAt: number | undefined;
  private lastTestAt: number | undefined;
  private endedAt: number | undefined;
  private readonly durations = new Map<string, number>();

  /** A process started; only the first start of a run counts. */
  noteStart(at: number): void {
    this.startedAt ??= at;
  }

  noteTestStarted(at: number): void {
    this.firstTestAt ??= at;
  }

  /** [duration] is the test's `duration` attribute; a test reported twice replaces its own figure. */
  noteTestFinished(key: string, duration: number | undefined, at: number): void {
    this.lastTestAt = at;
    if (duration !== undefined) {
      this.durations.set(key, duration);
    }
  }

  noteEnd(at: number): void {
    this.endedAt = at;
  }

  snapshot(now: number): TimingSnapshot {
    const summedTestsMs = [...this.durations.values()].reduce((sum, value) => sum + value, 0);
    const start = this.startedAt;
    if (start === undefined) {
      return { totalMs: 0, startupMs: 0, testsMs: 0, summedTestsMs, postProcessingMs: 0, finished: false };
    }
    const finished = this.endedAt !== undefined;
    const end = this.endedAt ?? now;
    const testsEnd = finished ? this.lastTestAt : now;
    return {
      totalMs: span(start, end),
      startupMs: this.firstTestAt === undefined ? 0 : span(start, this.firstTestAt),
      testsMs: this.firstTestAt === undefined || testsEnd === undefined ? 0 : span(this.firstTestAt, testsEnd),
      summedTestsMs,
      postProcessingMs: !finished || this.lastTestAt === undefined ? 0 : span(this.lastTestAt, end),
      finished,
    };
  }
}

function span(from: number, to: number): number {
  return Math.max(0, to - from);
}

/** `%.2f sec` under a minute, `%d min %02d sec` from a minute on. */
export function formatElapsed(ms: number): string {
  if (ms < 60_000) {
    return `${(ms / 1000).toFixed(2)} sec`;
  }
  const seconds = Math.floor((ms % 60_000) / 1000);
  return `${String(Math.floor(ms / 60_000))} min ${String(seconds).padStart(2, '0')} sec`;
}

/** The lines of the time cell's tooltip, each only when it says something (criterion 13). */
export function timeTooltip(spans: TimingSnapshot): TooltipLine[] {
  const line = (label: string, ms: number, bold = false): TooltipLine => ({ label, value: formatElapsed(ms), bold });
  const lines = [line('Total', spans.totalMs, true)];
  if (spans.startupMs > 0) {
    lines.push(line('Startup', spans.startupMs));
  }
  if (spans.testsMs > 0) {
    lines.push(line('Tests', spans.testsMs));
  }
  if (spans.summedTestsMs > 0) {
    const factor = spans.testsMs > 0 ? spans.summedTestsMs / spans.testsMs : undefined;
    if (factor === undefined || factor >= BOOST_FLOOR || factor <= 1 / BOOST_FLOOR) {
      lines.push(line('Tests, summed', spans.summedTestsMs));
    }
    if (factor !== undefined && factor >= BOOST_FLOOR) {
      lines.push({ label: 'Concurrency boost', value: `≥${factor.toFixed(1)}x`, bold: true });
    }
  }
  if (spans.postProcessingMs > 0) {
    lines.push(line('Post-processing', spans.postProcessingMs));
  }
  return lines;
}

/** The total's tooltip; [assertions] is undefined when no test reported any (criterion 14). */
export function totalTooltip(finished: number, total: number, assertions: number | undefined): string {
  const count = assertions === undefined ? '' : `, ${String(assertions)} assertions`;
  return `${String(finished)} of ${String(total)} tests finished${count}. Click to show the whole tree`;
}
