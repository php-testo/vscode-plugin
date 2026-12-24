import * as vscode from 'vscode';
import type { DiscoveryLog } from './suiteConfigs';

/** The most lines {@link DiscoveryChannel.lines} keeps. */
const KEPT_LINES = 2000;

/** The «Testo» output channel (View › Output › Testo), keeping its latest lines for the extension's tests. */
export class DiscoveryChannel implements DiscoveryLog, vscode.Disposable {
  private readonly channel = vscode.window.createOutputChannel('Testo', { log: true });
  private readonly kept: string[] = [];

  info(message: string): void {
    this.keep(message);
    this.channel.info(message);
  }

  trace(message: string): void {
    this.channel.trace(message);
  }

  warn(message: string): void {
    this.keep(message);
    this.channel.warn(message);
  }

  error(message: string | Error): void {
    this.keep(message instanceof Error ? message.message : message);
    this.channel.error(message);
  }

  /** The latest info, warning and error lines, oldest first. */
  lines(): readonly string[] {
    return this.kept;
  }

  private keep(message: string): void {
    this.kept.push(message);
    if (this.kept.length > KEPT_LINES) {
      this.kept.shift();
    }
  }

  dispose(): void {
    this.channel.dispose();
  }
}
