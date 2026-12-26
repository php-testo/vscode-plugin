import * as path from 'node:path';
import { normalizePath } from '../locationHint';
import type { PresetContext } from './macros';
import type { FoundPreset } from './presetProfile';
import { readRunFile } from './runFile';

/** A preset of a folder, before its label is known. */
export type ReadPreset = Omit<FoundPreset, 'label'>;

/** Folders a preset is never read from (spec S14, criterion 1); `files.exclude` is left to the file search. */
const SKIPPED_SEGMENTS = new Set(['vendor', 'node_modules']);

/** Whether the preset file at [relativePath] lies under a folder no preset is read from (criterion 1). */
export function skippedPresetPath(relativePath: string): boolean {
  return normalizePath(relativePath).split('/').some((segment) => SKIPPED_SEGMENTS.has(segment));
}

/**
 * What the file at [relativePath] of the folder in [context] holds (criteria 1, 2): a preset, the warning for a file that
 * is no run configuration, or nothing for a configuration of another type.
 */
export function presetOfFile(relativePath: string, text: string, context: PresetContext): { readonly preset: ReadPreset } | { readonly warning: string } | undefined {
  const read = readRunFile(text, context);
  switch (read.kind) {
    case 'broken':
      return { warning: `Testo: ${relativePath} is not a run configuration: ${read.reason}` };
    case 'preset':
      return { preset: { name: read.name, relativePath, folder: context.folder, values: read.values } };
    default:
      return undefined;
  }
}

/** The files and contents warned about, so a file warns once per content (criterion 2). */
export class WarnedOnce {
  private readonly warned = new Set<string>();

  /** Whether [file] with [text] has not been warned about yet; it counts as warned from now on. */
  first(file: string, text: string): boolean {
    const key = `${file}\n${text}`;
    if (this.warned.has(key)) {
      return false;
    }
    this.warned.add(key);
    return true;
  }
}

/** Numbers the reads of each folder, so a read that started earlier but ended later does not win (criterion 1). */
export class LatestReads {
  private readonly started = new Map<string, number>();

  /** A new read of [folder]: its number. */
  start(folder: string): number {
    const next = (this.started.get(folder) ?? 0) + 1;
    this.started.set(folder, next);
    return next;
  }

  /** Whether read [read] of [folder] is the one that started last. */
  isLatest(folder: string, read: number): boolean {
    return this.started.get(folder) === read;
  }
}

/** Whether the deleted path [gone] held one of [presets]' files: a deleted folder reports only itself (criterion 1). */
export function holdsPreset(gone: string, presets: readonly Pick<ReadPreset, 'folder' | 'relativePath'>[]): boolean {
  const prefix = `${normalizePath(gone).replace(/\/$/, '')}/`;
  return presets.some((preset) => normalizePath(path.join(preset.folder, preset.relativePath)).startsWith(prefix));
}

/** The key of the test run profile of [label] for [kind]. */
export function profileKey(label: string, kind: string): string {
  return `${kind}\n${label}`;
}

/**
 * How the test run profiles of keys [existing] come in step with the presets of [labels] (criterion 7): the keys whose
 * label is gone, and a profile in each of [kinds] for each label that has none yet.
 */
export function profileChanges<K extends string>(
  existing: Iterable<string>,
  labels: readonly string[],
  kinds: readonly K[],
): { readonly stale: string[]; readonly added: { readonly key: string; readonly label: string; readonly kind: K }[] } {
  const have = new Set(existing);
  const wanted = labels.flatMap((label) => kinds.map((kind) => ({ key: profileKey(label, kind), label, kind })));
  const keys = new Set(wanted.map((each) => each.key));
  return { stale: [...have].filter((key) => !keys.has(key)), added: wanted.filter((each) => !have.has(each.key)) };
}

/**
 * [items] split for a preset run of one folder (criterion 8): those [inside] it, and the count of tests of the others,
 * an item without [children] counting as one test.
 */
export function foreignItems<T>(items: readonly T[], inside: (item: T) => boolean, children: (item: T) => readonly T[]): { readonly kept: T[]; readonly foreignTests: number } {
  const count = (item: T): number => {
    const below = children(item);
    return below.length === 0 ? 1 : below.reduce((sum, child) => sum + count(child), 0);
  };
  return { kept: items.filter(inside), foreignTests: items.filter((item) => !inside(item)).reduce((sum, item) => sum + count(item), 0) };
}
