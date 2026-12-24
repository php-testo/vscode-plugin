/** The `version` of the extension's package.json, as VS Code gives it; `unknown` when it has none (S7 criterion 2). */
export function extensionVersion(packageJson: unknown): string {
  const version = typeof packageJson === 'object' && packageJson !== null ? (packageJson as Record<string, unknown>)['version'] : undefined;
  return typeof version === 'string' ? version : 'unknown';
}
