import type { Chunk } from './cards';

/** A channel tab's icon: a codicon, or the plain dot of the pool's last slot. */
export type ChannelIcon = { readonly kind: 'codicon'; readonly name: string } | { readonly kind: 'dot' };

/** The 16 ANSI colours, named as VS Code's `--vscode-terminal-ansi*` theme variables name them. */
export type AnsiColour =
  | 'black'
  | 'red'
  | 'green'
  | 'yellow'
  | 'blue'
  | 'magenta'
  | 'cyan'
  | 'white'
  | 'brightBlack'
  | 'brightRed'
  | 'brightGreen'
  | 'brightYellow'
  | 'brightBlue'
  | 'brightMagenta'
  | 'brightCyan'
  | 'brightWhite';

/**
 * A channel tab's tint: a fixed `#rrggbb`, an ANSI colour the theme defines, or a hue with one colour for light
 * themes and one for dark ones.
 */
export type Tint =
  | { readonly kind: 'rgb'; readonly value: string }
  | { readonly kind: 'ansi'; readonly colour: AnsiColour }
  | { readonly kind: 'hue'; readonly light: string; readonly dark: string };

/**
 * testo-plugin's `ChannelIcons.MAP` (`tests/console/ChannelIcons.kt`), each IntelliJ icon replaced by the closest
 * codicon. `testo` and `khinkali` have Testo's own icon there; `beaker` stands in for it.
 */
export const CHANNEL_ICONS: Readonly<Record<string, string>> = {
  testo: 'beaker',
  khinkali: 'beaker',
  assert: 'check',
  expect: 'check',
  bench: 'dashboard',
  benchmark: 'dashboard',
  profile: 'dashboard',
  cpu: 'dashboard',
  time: 'history',
  memory: 'archive',
  sql: 'database',
  db: 'database',
  database: 'database',
  query: 'database',
  log: 'terminal',
  logs: 'terminal',
  trace: 'terminal',
  console: 'terminal',
  output: 'terminal',
  stderr: 'error',
  dump: 'archive',
  file: 'file',
  fs: 'file',
  io: 'file',
  network: 'globe',
  net: 'globe',
  http: 'globe',
  request: 'globe',
  repeat: 'refresh',
  retry: 'debug-restart',
  stdout: 'terminal',
  coverage: 'eye',
  deprecation: 'warning',
  exception: 'error',
  security: 'eye',
  info: 'info',
  warning: 'warning',
  warn: 'warning',
  error: 'error',
  debug: 'debug',
  event: 'plug',
  mail: 'open-preview',
  queue: 'list-flat',
  cache: 'refresh',
};

/** testo-plugin's `BASE_ICONS` in its order; slot 10, one past the end, is the dot. */
export const ICON_POOL: readonly string[] = [
  'filter',
  'zap',
  'refresh',
  'add',
  'settings-gear',
  'info',
  'git-branch',
  'play',
  'tag',
  'note',
];

/** testo-plugin's `NAMED_COLORS`, the names a `color=` hint may use. */
const NAMED_COLOURS: Readonly<Record<string, string>> = {
  black: '#555555',
  red: '#cc4040',
  green: '#59a869',
  yellow: '#c8a415',
  blue: '#3592c4',
  magenta: '#b95eaa',
  purple: '#b95eaa',
  cyan: '#42a4a4',
  white: '#bbbbbb',
  gray: '#808080',
  grey: '#808080',
  orange: '#cc7832',
};

const ANSI_COLOURS: readonly AnsiColour[] = [
  'black',
  'red',
  'green',
  'yellow',
  'blue',
  'magenta',
  'cyan',
  'white',
  'brightBlack',
  'brightRed',
  'brightGreen',
  'brightYellow',
  'brightBlue',
  'brightMagenta',
  'brightCyan',
  'brightWhite',
];

// eslint-disable-next-line no-control-regex -- an SGR sequence starts with the escape character.
const SGR = /\u001b\[([0-9;]*)m/g;

/** The icon of channel [name]'s tab (criterion 40): [iconHint], else the name, in the map; else a pool slot by hash. */
export function channelIcon(name: string, iconHint: string | undefined): ChannelIcon {
  const mapped = (iconHint === undefined ? undefined : matchIcon(iconHint)) ?? matchIcon(name);
  if (mapped !== undefined) {
    return { kind: 'codicon', name: mapped };
  }
  const pooled = ICON_POOL[floorMod(javaHashCode(name), ICON_POOL.length + 1)];
  return pooled === undefined ? { kind: 'dot' } : { kind: 'codicon', name: pooled };
}

/** The tint of channel [name]'s tab (criterion 41): [colorHint], else the first ANSI colour of [chunks], else a hue. */
export function channelTint(name: string, colorHint: string | undefined, chunks: readonly Chunk[]): Tint {
  const hinted = colorHint === undefined ? undefined : parseColour(colorHint);
  if (hinted !== undefined) {
    return { kind: 'rgb', value: hinted };
  }
  for (const chunk of chunks) {
    const ansi = firstAnsiColour(chunk.text);
    if (ansi !== undefined) {
      return ansi;
    }
  }
  const hue = floorMod(javaHashCode(name), 360) / 360;
  return { kind: 'hue', light: hsbToHex(hue, 0.55, 0.55), dark: hsbToHex(hue, 0.5, 0.82) };
}

/** The lower-cased value as a whole, then its first alphanumeric token that is a key, as `ChannelIcons.match` does. */
function matchIcon(value: string): string | undefined {
  const key = value.toLowerCase();
  const whole = CHANNEL_ICONS[key];
  if (whole !== undefined) {
    return whole;
  }
  for (const token of key.split(/[^a-z0-9]+/)) {
    const icon = token === '' ? undefined : CHANNEL_ICONS[token];
    if (icon !== undefined) {
      return icon;
    }
  }
  return undefined;
}

function parseColour(spec: string): string | undefined {
  const token = spec.trim();
  const hex = /^#?([0-9a-fA-F]{6})$/.exec(token)?.[1];
  return hex === undefined ? NAMED_COLOURS[token.toLowerCase()] : `#${hex.toLowerCase()}`;
}

/** The foreground colour in force on the first non-blank text of [text], as IntelliJ's ANSI decoder reports it. */
function firstAnsiColour(text: string): Tint | undefined {
  let colour: Tint | undefined;
  let last = 0;
  for (const match of text.matchAll(SGR)) {
    if (colour !== undefined && text.slice(last, match.index).trim() !== '') {
      return colour;
    }
    colour = applySgr(colour, (match[1] ?? '').split(';').map(Number));
    last = match.index + match[0].length;
  }
  return colour !== undefined && text.slice(last).trim() !== '' ? colour : undefined;
}

/** The foreground after SGR [codes]; an empty parameter list is a reset. */
function applySgr(current: Tint | undefined, codes: readonly number[]): Tint | undefined {
  let colour = current;
  for (let index = 0; index < codes.length; index++) {
    const code = codes[index] ?? 0;
    if (code === 0 || code === 39) {
      colour = undefined;
    } else if (code >= 30 && code <= 37) {
      colour = ansi(code - 30);
    } else if (code >= 90 && code <= 97) {
      colour = ansi(code - 90 + 8);
    } else if (code === 38 && codes[index + 1] === 5) {
      colour = xterm256(codes[index + 2] ?? 0);
      index += 2;
    } else if (code === 38 && codes[index + 1] === 2) {
      colour = { kind: 'rgb', value: hex(codes[index + 2] ?? 0, codes[index + 3] ?? 0, codes[index + 4] ?? 0) };
      index += 4;
    }
  }
  return colour;
}

function ansi(index: number): Tint | undefined {
  const colour = ANSI_COLOURS[index];
  return colour === undefined ? undefined : { kind: 'ansi', colour };
}

/** An xterm 256-colour index: the 16 theme colours, the 6×6×6 cube, then 24 greys. */
function xterm256(index: number): Tint | undefined {
  if (index < 16) {
    return ansi(index);
  }
  if (index < 232) {
    const level = (step: number): number => (step === 0 ? 0 : 55 + step * 40);
    const cube = index - 16;
    return { kind: 'rgb', value: hex(level(Math.floor(cube / 36)), level(Math.floor(cube / 6) % 6), level(cube % 6)) };
  }
  const grey = 8 + (index - 232) * 10;
  return { kind: 'rgb', value: hex(grey, grey, grey) };
}

/** Java's `String.hashCode`: UTF-16 code units, 32-bit overflow. */
function javaHashCode(text: string): number {
  let hash = 0;
  for (let index = 0; index < text.length; index++) {
    hash = (Math.imul(31, hash) + text.charCodeAt(index)) | 0;
  }
  return hash;
}

function floorMod(value: number, divisor: number): number {
  return ((value % divisor) + divisor) % divisor;
}

/** Java's `Color.HSBtoRGB`, with its rounding, as `#rrggbb`. */
function hsbToHex(hue: number, saturation: number, brightness: number): string {
  const channel = (value: number): number => Math.floor(value * 255 + 0.5);
  const sector = (hue - Math.floor(hue)) * 6;
  const fraction = sector - Math.floor(sector);
  const p = brightness * (1 - saturation);
  const q = brightness * (1 - saturation * fraction);
  const t = brightness * (1 - saturation * (1 - fraction));
  const rgb: readonly [number, number, number][] = [
    [brightness, t, p],
    [q, brightness, p],
    [p, brightness, t],
    [p, q, brightness],
    [t, p, brightness],
    [brightness, p, q],
  ];
  const [red, green, blue] = rgb[Math.floor(sector)] ?? [brightness, t, p];
  return hex(channel(red), channel(green), channel(blue));
}

function hex(red: number, green: number, blue: number): string {
  return `#${[red, green, blue].map((value) => value.toString(16).padStart(2, '0')).join('')}`;
}
