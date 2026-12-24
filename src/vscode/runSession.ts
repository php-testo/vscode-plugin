import * as vscode from 'vscode';
import type { CopyOutcomes } from '../testo/abstractRuns';
import type { StartedTests } from '../testo/debugRun';
import { normalizePath, sameFile } from '../testo/locationHint';
import { placeResult } from '../testo/resultPlacement';
import { failureLine, RunReader, stackFrames, type RunEvent } from '../testo/runReader';
import type { TestTree } from './testTree';

/** The oldest Testo with every attribute the results use (`status`, `testSuite`, `testType`). */
const RECOMMENDED_TESTO = '0.10.40';

/** One Testo process: its TeamCity events applied to the tree. */
export class RunSession {
  private readonly reader: RunReader;
  private readonly items = new Map<string, vscode.TestItem>();

  constructor(
    private readonly run: vscode.TestRun,
    private readonly tree: TestTree,
    private readonly started: StartedTests<vscode.TestItem>,
    private readonly copies: CopyOutcomes,
    private readonly onReport: (report: Extract<RunEvent, { kind: 'report' }>) => void,
    /** Maps a file Testo names to the host (spec S10, criterion 15). */
    private readonly toHost: (file: string) => string = sameFile,
  ) {
    this.reader = new RunReader(toHost);
  }

  /** A line of plain output, not tied to a test. */
  output(text: string, item?: vscode.TestItem): void {
    this.run.appendOutput(`${text.replace(/\r?\n/g, '\r\n')}\r\n`, undefined, item);
  }

  readLine(line: string): void {
    const events = this.reader.readLine(line);
    if (events.length === 0 && !line.includes('##teamcity[')) {
      this.output(line);
    }
    for (const event of events) {
      this.apply(event);
    }
  }

  private apply(event: RunEvent): void {
    switch (event.kind) {
      case 'started':
        this.start(event);
        return;
      case 'problem':
        this.output(`Testo: ${event.description}`);
        void vscode.window.showErrorMessage(`Testo: ${event.description}`);
        return;
      case 'tooOld':
        this.warnTooOld(event.version);
        return;
      case 'report':
        this.onReport(event);
        return;
    }
    const item = this.items.get(event.nodeId);
    if (item === undefined) {
      return;
    }
    switch (event.kind) {
      case 'output':
        this.output(event.text, item);
        break;
      case 'passed':
        if (event.note !== undefined) {
          this.output(`${item.label}: ${event.note}`, item);
        }
        this.run.passed(item, event.duration);
        this.copies.record(item.id, 'passed');
        this.started.finished(item);
        break;
      case 'skipped':
        this.run.skipped(item);
        this.copies.record(item.id, 'skipped');
        this.started.finished(item);
        break;
      case 'failed':
        this.fail(item, event);
        this.started.finished(item);
        break;
    }
  }

  private warnTooOld(version: string | undefined): void {
    const running = version === undefined ? 'This Testo' : `Testo ${version}`;
    const message = `${running} is too old for the Testo extension: its results carry no node ids. Update testo/testo to ${RECOMMENDED_TESTO} or later.`;
    this.output(message);
    void vscode.window.showWarningMessage(message);
  }

  private start(event: Extract<RunEvent, { kind: 'started' }>): void {
    const location = event.location;
    if (location === undefined) {
      return;
    }
    const node = {
      location,
      name: event.name,
      ...(event.testType === undefined ? {} : { testType: event.testType }),
      ...(event.parentNodeId === undefined ? {} : { parentNodeId: event.parentNodeId }),
    };
    const placement = placeResult(node, {
      has: (id) => this.tree.itemById(id) !== undefined,
      idOfNode: (nodeId) => this.items.get(nodeId)?.id,
    });
    const item =
      placement.kind === 'existing'
        ? this.tree.itemById(placement.id)
        : placement.kind === 'file'
          ? this.tree.fileItem(location.path)
          : this.tree.addCreated(placement);
    if (item === undefined) {
      return;
    }
    if (event.summary !== undefined) {
      item.description = event.summary;
    }
    this.items.set(event.nodeId, item);
    if (!event.isSuite) {
      this.run.started(item);
      this.started.started(item);
    }
  }

  private fail(item: vscode.TestItem, event: Extract<RunEvent, { kind: 'failed' }>): void {
    const message =
      event.expected !== undefined && event.actual !== undefined
        ? vscode.TestMessage.diff(event.message, event.expected, event.actual)
        : new vscode.TestMessage(event.message);
    if (event.details !== undefined) {
      message.stackTrace = stackFrames(event.details, this.toHost).map(
        (frame) =>
          new vscode.TestMessageStackFrame(
            frame.label,
            frame.path === undefined ? undefined : vscode.Uri.file(frame.path),
            frame.line === undefined ? undefined : new vscode.Position(frame.line, 0),
          ),
      );
      this.output(event.details, item);
    }
    const location = messageLocation(item, event.details, this.toHost);
    if (location !== undefined) {
      message.location = location;
    }
    if (event.status === 'failed') {
      this.run.failed(item, message, event.duration);
    } else {
      this.run.errored(item, message, event.duration);
    }
    this.copies.record(item.id, event.status === 'failed' ? 'failed' : 'errored');
  }
}

/** The line the test failed on when its stack trace passes through the test's file, else the test itself. */
function messageLocation(
  item: vscode.TestItem,
  details: string | undefined,
  toHost: (file: string) => string,
): vscode.Location | undefined {
  if (item.uri === undefined) {
    return undefined;
  }
  const line = details === undefined ? undefined : failureLine(details, normalizePath(item.uri.fsPath), toHost);
  if (line !== undefined) {
    return new vscode.Location(item.uri, new vscode.Position(line, 0));
  }
  return item.range === undefined ? undefined : new vscode.Location(item.uri, item.range);
}

