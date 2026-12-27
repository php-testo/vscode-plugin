import { describe, expect, it } from 'vitest';
import type { FolderSnapshot, SettingsSnapshot } from '../../../src/form/model/drafts';
import { newProfileName } from '../../../src/form/model/drafts';
import { FormModel } from '../../../src/form/model/formModel';
import type { FieldView } from '../../../src/form/model/fieldView';

const app: FolderSnapshot = {
  uri: 'file:///app',
  name: 'app',
  values: {
    php: 'php',
    executable: 'vendor/bin/testo',
    config: '',
    cwd: '',
    runnerOptions: ['-q', '-n', '--teamcity'],
    phpOptions: [],
    env: { APP_ENV: 'test', SHARED: 'user' },
    'reports.html': true,
    'reports.junit': false,
    'coverage.engine': 'pcov',
    'coverage.level': 'auto',
    'coverage.formats': ['cobertura', 'coverage-xml'],
    'coverage.options': ['--type=!bench'],
    'coverage.turbocovPaths': [],
    'infection.scope': 'covered',
    'infection.threads': '',
    'infection.withUncovered': false,
    'infection.options': [],
  },
  ownEnv: { APP_ENV: 'test' },
  widerEnv: [{ name: 'SHARED', value: 'user', level: 'User' }],
};

const lib: FolderSnapshot = { ...app, uri: 'file:///lib', name: 'lib', values: { ...app.values, php: '/usr/bin/php8.4' }, ownEnv: {}, widerEnv: [] };

function snapshot(user: unknown, workspace: unknown, folders: FolderSnapshot[] = [app]): SettingsSnapshot {
  return { folders, profiles: { user, workspace } };
}

function field(model: FormModel, key: string): FieldView {
  const found = model.view().sections.flatMap((section) => section.fields).find((candidate) => candidate.key === key);
  if (found === undefined) {
    throw new Error(`no field ${key}`);
  }
  return found;
}

function selectProfile(model: FormModel, name: string): string {
  const id = model.view().entries.find((entry) => entry.label === name)?.id;
  if (id === undefined) {
    throw new Error(`no profile ${name}`);
  }
  model.select(id);
  return id;
}

describe('the left list and the sections (criterion 12)', () => {
  it('lists the folder defaults, then each profile with its source', () => {
    const model = new FormModel(snapshot([{ name: 'Mine' }], [{ name: 'Db' }], [app, lib]));
    expect(model.view().entries.map((entry) => `${entry.label} | ${entry.detail}`)).toEqual([
      'app | Folder defaults',
      'lib | Folder defaults',
      'Mine | User',
      'Db | Workspace',
    ]);
  });

  it('shows Filter for the folder defaults and a named profile, the header for a named profile only, the folder choice in a multi-root workspace only (S20 Q2)', () => {
    const model = new FormModel(snapshot([], [{ name: 'Db' }], [app, lib]));
    expect(model.view().sections.map((section) => section.title)).toEqual(['Test runner', 'Command line', 'Filter', 'Reports', 'Coverage', 'Mutation']);
    expect(model.view().header).toBeUndefined();
    selectProfile(model, 'Db');
    expect(model.view().sections.map((section) => section.title)).toEqual(['Test runner', 'Command line', 'Filter', 'Reports', 'Coverage', 'Mutation']);
    expect(model.view().header?.folders?.map((folder) => folder.name)).toEqual(['app', 'lib']);
    const single = new FormModel(snapshot([], [{ name: 'Db' }]));
    selectProfile(single, 'Db');
    expect(single.view().header?.folders).toBeUndefined();
  });
});

describe('the flag notes (criterion 13)', () => {
  it("shows IDEA's hints under the Filter fields", () => {
    const model = new FormModel(snapshot([], [{ name: 'Db' }]));
    selectProfile(model, 'Db');
    expect(field(model, 'types').note).toBe('One --type=<name> per tag, e.g. test, inline, bench; !<name> excludes the type');
    expect(field(model, 'excludeGroups').note).toBe('One --group=!<name> per tag: the CLI reads the ! prefix as an exclusion');
  });

  it('names the flag of every field', () => {
    const model = new FormModel(snapshot([], [{ name: 'Db' }]));
    selectProfile(model, 'Db');
    expect(field(model, 'config').note).toContain('--config');
    expect(field(model, 'reports.html').note).toContain('--log-html');
    expect(field(model, 'reports.junit').note).toContain('--log-junit');
  });
});

describe('the Coverage and Mutation sections (criteria 12, 13, 15, 17)', () => {
  it('shows the coverage and Infection keys in IDEA\'s order, with IDEA\'s hints', () => {
    const model = new FormModel(snapshot([], []));
    const sections = model.view().sections;
    expect(sections.find((section) => section.title === 'Coverage')?.fields.map((one) => one.key)).toEqual([
      'coverage.engine', 'coverage.turbocovPaths', 'coverage.level', 'coverage.formats', 'coverage.options',
    ]);
    expect(sections.find((section) => section.title === 'Mutation')?.fields.map((one) => one.key)).toEqual([
      'infection.scope', 'infection.gitDiffBase', 'infection.threads', 'infection.onlyCoveringTestCases', 'infection.withUncovered',
      'infection.timeoutsAsEscaped', 'infection.mutators', 'infection.staticAnalysisTool', 'infection.options',
    ]);
    expect(field(model, 'coverage.engine').note).toBe(
      'xdebug sets XDEBUG_MODE=coverage, pcov passes -dpcov.enabled=1, turbocov passes its paths as -dturbocov.collect_paths; Testo picks the driver',
    );
    expect(field(model, 'infection.threads').note).toBe('--threads=<n|max>; empty leaves it to infection.json5');
    expect(field(model, 'infection.options').note).toBe('Appended to the Infection command line last, so they win over the fields above');
  });

  it('names the coverage engines Xdebug, PCOV, Turbocov and None, writing the same values (S16 criterion 1)', () => {
    const engine = field(new FormModel(snapshot([], [])), 'coverage.engine');
    expect(engine.options).toEqual(['xdebug', 'pcov', 'turbocov', 'none']);
    expect(engine.optionLabels).toEqual({ xdebug: 'Xdebug', pcov: 'PCOV', turbocov: 'Turbocov', none: 'None' });
  });

  it("offers a choice key's values, and the folder's value as a profile's inherit", () => {
    const model = new FormModel(snapshot([], [{ name: 'Db' }]));
    expect(field(model, 'coverage.engine')).toMatchObject({ kind: 'choice', value: 'pcov', options: ['xdebug', 'pcov', 'turbocov', 'none'], inheritable: false });
    expect(field(model, 'infection.scope')).toMatchObject({ kind: 'choice', value: 'covered', options: ['covered', 'git-lines', 'all'] });
    selectProfile(model, 'Db');
    expect(field(model, 'coverage.engine')).toMatchObject({ value: null, placeholder: 'pcov', inheritable: true });
    expect(field(model, 'coverage.formats')).toMatchObject({ kind: 'list', options: ['cobertura', 'clover', 'coverage-xml'] });
  });

  it('holds the turbocov paths, a list empty by default, after «Preferred engine» (S16 criterion 9)', () => {
    const model = new FormModel(snapshot([], []));
    expect(field(model, 'coverage.turbocovPaths')).toMatchObject({ kind: 'list', label: 'turbocov paths', value: [] });
    expect(field(model, 'coverage.turbocovPaths').note).toBe('-dturbocov.collect_paths=<paths joined with :> for engine turbocov; empty leaves it to php.ini');
  });

  it('writes the coverage and Infection keys a profile sets', () => {
    const model = new FormModel(snapshot([], [{ name: 'Db' }]));
    const id = selectProfile(model, 'Db');
    model.setField(id, 'coverage.level', 'branch');
    model.setField(id, 'infection.withUncovered', true);
    model.setField(id, 'infection.options', ['--min-msi=80']);
    expect(model.writes().profiles.workspace).toEqual([
      { name: 'Db', settings: { 'coverage.level': 'branch', 'infection.withUncovered': true, 'infection.options': ['--min-msi=80'] } },
    ]);
  });

  it('refuses threads other than empty, max or a whole number from 1', () => {
    const model = new FormModel(snapshot([], [{ name: 'Db' }]));
    const id = selectProfile(model, 'Db');
    for (const threads of ['4', 'max', ' 2 ']) {
      model.setField(id, 'infection.threads', threads);
      expect(field(model, 'infection.threads').error).toBeUndefined();
    }
    for (const threads of ['0', 'abc', '1.5', '-2']) {
      model.setField(id, 'infection.threads', threads);
      expect(field(model, 'infection.threads').error).toBe('Threads is empty, max or a whole number from 1.');
      expect(model.view().canSave).toBe(false);
    }
  });

  it('refuses a coverage format Testo does not write', () => {
    const model = new FormModel(snapshot([], []));
    model.setField(model.view().selected, 'coverage.formats', ['clover', 'html']);
    expect(field(model, 'coverage.formats').error).toBe('html is not one of cobertura, clover, coverage-xml.');
  });
});

describe('unset profile fields (criterion 15)', () => {
  it("shows the chosen folder's value as the placeholder of an unset field", () => {
    const model = new FormModel(snapshot([], [{ name: 'Db', settings: { php: 'php8.3' } }], [app, lib]));
    selectProfile(model, 'Db');
    expect(field(model, 'php').value).toBe('php8.3');
    expect(field(model, 'executable')).toMatchObject({ value: null, placeholder: 'vendor/bin/testo', inheritable: true });
    expect(field(model, 'reports.html')).toMatchObject({ value: null, placeholder: true });
    model.chooseFolder('file:///lib');
    model.setField(model.view().selected, 'php', null);
    expect(field(model, 'php')).toMatchObject({ value: null, placeholder: '/usr/bin/php8.4' });
  });

  it('keeps an empty list apart from inherit, and stores it as []', () => {
    const model = new FormModel(snapshot([], [{ name: 'Db' }]));
    const id = selectProfile(model, 'Db');
    model.setField(id, 'runnerOptions', []);
    expect(field(model, 'runnerOptions').value).toEqual([]);
    expect(model.writes().profiles.workspace).toEqual([{ name: 'Db', settings: { runnerOptions: [] } }]);
    model.setField(id, 'runnerOptions', null);
    expect(field(model, 'runnerOptions').value).toBeNull();
    expect(model.isDirty()).toBe(false);
  });

  it('removes the key when a text is cleared or a boolean set to inherit', () => {
    const model = new FormModel(snapshot([], [{ name: 'Db', settings: { php: 'php8.3', 'reports.html': false } }]));
    const id = selectProfile(model, 'Db');
    model.setField(id, 'php', '');
    model.setField(id, 'reports.html', null);
    expect(model.writes().profiles.workspace).toEqual([{ name: 'Db', settings: {} }]);
  });

  it("offers the folder's variables, wider levels marked, to a profile's environment", () => {
    const model = new FormModel(snapshot([], [{ name: 'Db', settings: { env: { DB: 'mysql' } } }]));
    selectProfile(model, 'Db');
    expect(field(model, 'env')).toMatchObject({
      value: [{ name: 'DB', value: 'mysql' }],
      inherited: [
        { name: 'SHARED', value: 'user', level: 'User' },
        { name: 'APP_ENV', value: 'test', level: 'Folder' },
      ],
    });
  });

  // The webview posts a text field on every key and redraws from the view: a trim there would eat a typed space.
  it('keeps a text as typed, spaces included, and trims it only in what a save writes', () => {
    const model = new FormModel(snapshot([], [{ name: 'Db' }]));
    const id = selectProfile(model, 'Db');
    model.setField(id, 'php', 'C:\\Program ');
    expect(field(model, 'php').value).toBe('C:\\Program ');
    model.setField(id, 'php', 'C:\\Program Files\\php\\php.exe ');
    expect(model.writes().profiles.workspace).toEqual([{ name: 'Db', settings: { php: 'C:\\Program Files\\php\\php.exe' } }]);

    model.setField('folder:file:///app', 'cwd', ' tests ');
    expect(field(model, 'php').value).toBe('C:\\Program Files\\php\\php.exe ');
    expect(model.writes().folders).toEqual([{ uri: 'file:///app', key: 'cwd', value: 'tests' }]);
  });

  it('removes the key of a text that holds only spaces', () => {
    const model = new FormModel(snapshot([], [{ name: 'Db', settings: { php: 'php8.3' } }]));
    const id = selectProfile(model, 'Db');
    model.setField(id, 'php', '  ');
    expect(model.writes().profiles.workspace).toEqual([{ name: 'Db', settings: {} }]);
  });

  // The rule of testo.cwd as package.json and the README state it.
  it("tells the working directory's empty value by the rule of testo.cwd", () => {
    const model = new FormModel(snapshot([], []));
    expect(field(model, 'cwd').note).toBe(
      'The directory Testo runs in; empty: the directory of the config when it is named testo.php, else the nearest folder above the Testo script that holds testo.php or composer.json, else the workspace folder',
    );
  });

  it('drops repeated and blank list items (criterion 14)', () => {
    const model = new FormModel(snapshot([], [{ name: 'Db' }]));
    const id = selectProfile(model, 'Db');
    model.setField(id, 'groups', ['db', ' db ', '', 'slow']);
    expect(field(model, 'groups').value).toEqual(['db', 'slow']);
  });
});

describe('what a save writes (criterion 16)', () => {
  it('writes only the folder keys the user changed, a cleared text as a removal', () => {
    const model = new FormModel(snapshot([], []));
    model.setField('folder:file:///app', 'php', '/opt/php');
    model.setField('folder:file:///app', 'cwd', '');
    model.setField('folder:file:///app', 'config', 'tests/testo.php');
    model.setField('folder:file:///app', 'config', '');
    expect(model.writes()).toEqual({ folders: [{ uri: 'file:///app', key: 'php', value: '/opt/php' }], profiles: {} });
  });

  it("writes the folder's own variables as an object; the wider ones stay apart", () => {
    const model = new FormModel(snapshot([], []));
    expect(field(model, 'env')).toMatchObject({ value: [{ name: 'APP_ENV', value: 'test' }], inherited: [{ name: 'SHARED', level: 'User' }] });
    model.setField('folder:file:///app', 'env', [{ name: 'APP_ENV', value: 'test' }, { name: 'SHARED', value: 'folder' }]);
    expect(model.writes().folders).toEqual([{ uri: 'file:///app', key: 'env', value: { APP_ENV: 'test', SHARED: 'folder' } }]);
  });

  it('writes each list back to its source, keeping unknown keys and entries the form does not show', () => {
    const user = [{ name: 'Mine', note: 'kept', settings: { 'coverage.engine': 'pcov' } }, { name: '' }];
    const workspace = [{ name: 'Db', groups: ['db'] }, 'not an entry'];
    const model = new FormModel(snapshot(user, workspace));
    const mine = selectProfile(model, 'Mine');
    model.setField(mine, 'php', 'php8.4');
    expect(model.writes().profiles).toEqual({
      user: [{ name: 'Mine', note: 'kept', settings: { 'coverage.engine': 'pcov', php: 'php8.4' } }, { name: '' }],
    });
  });

  it('adds a new profile to the workspace list and drops a deleted one from its own list', () => {
    const model = new FormModel(snapshot([{ name: 'Mine' }], [{ name: 'Db' }]));
    selectProfile(model, 'Mine');
    model.remove();
    model.add();
    model.setKinds(model.view().selected, ['run', 'debug']);
    expect(model.writes().profiles).toEqual({ user: [], workspace: [{ name: 'Db' }, { name: 'Unnamed', kinds: ['run', 'debug'] }] });
  });

  it('drops the hidden entries of the same name with a deleted profile, so none of them goes live', () => {
    const model = new FormModel(snapshot([], [{ name: 'Db', groups: ['db'] }, { name: 'Other' }, { name: ' Db ', groups: ['slow'] }]));
    selectProfile(model, 'Db');
    model.remove();
    expect(model.writes().profiles).toEqual({ workspace: [{ name: 'Other' }] });
  });

  it('drops the hidden entries of the old name with a renamed profile (review 50849e4, 4)', () => {
    const model = new FormModel(snapshot([], [{ name: 'A' }, { name: 'A', settings: { php: 'php7' } }]));
    model.setName(selectProfile(model, 'A'), 'B');
    expect(model.writes().profiles).toEqual({ workspace: [{ name: 'B' }] });
  });

  it('writes a renamed profile under its new name, its filters as lists', () => {
    const model = new FormModel(snapshot([], [{ name: 'Db', groups: ['db'] }]));
    const id = selectProfile(model, 'Db');
    model.setName(id, ' Database ');
    model.setField(id, 'groups', []);
    model.setField(id, 'excludeGroups', ['slow']);
    expect(model.writes().profiles.workspace).toEqual([{ name: 'Database', excludeGroups: ['slow'] }]);
  });
});

describe('validation (criterion 17)', () => {
  it('marks an empty or duplicate name, no kind and an empty variable name, and disables Save and Run', () => {
    const model = new FormModel(snapshot([], [{ name: 'Db' }, { name: 'Unit' }]));
    const id = selectProfile(model, 'Unit');
    model.setName(id, 'Db');
    model.setKinds(id, []);
    model.setField(id, 'env', [{ name: ' ', value: 'x' }]);
    expect(model.errors().filter((error) => error.entryId === id).map((error) => `${error.key}: ${error.reason}`)).toEqual([
      'name: Another profile has this name.',
      'kinds: A profile needs at least one kind.',
      'env: A variable needs a name.',
    ]);
    expect(model.view().entries.map((entry) => entry.invalid)).toEqual([false, true, true]);
    expect(model.view()).toMatchObject({ canSave: false, runDisabled: 'Fix the marked fields to run.' });
    model.setName(id, '');
    expect(model.view().header?.nameError).toBe('A profile needs a name.');
  });

  it('marks a name a built-in profile has', () => {
    const model = new FormModel(snapshot([], [{ name: 'Db' }]));
    const id = selectProfile(model, 'Db');
    model.setName(id, 'Coverage');
    expect(model.view().header?.nameError).toBe('A built-in profile has this name.');
  });
});

describe('names of new profiles (criterion 18)', () => {
  it('counts Unnamed and copies up from 2', () => {
    expect(newProfileName([])).toBe('Unnamed');
    expect(newProfileName(['Unnamed', 'Unnamed 2'])).toBe('Unnamed 3');
    expect(newProfileName(['Db'], 'Db')).toBe('Db copy');
    expect(newProfileName(['Db', 'Db copy'], 'Db')).toBe('Db copy 2');
  });

  it('duplicates a profile with all four kinds and its values', () => {
    const model = new FormModel(snapshot([], [{ name: 'Db', kinds: ['run'], groups: ['db'], settings: { php: 'php8' } }]));
    selectProfile(model, 'Db');
    model.duplicate();
    expect(model.view().header).toMatchObject({ name: 'Db copy', kinds: ['run', 'debug', 'coverage', 'mutation'] });
    expect(model.writes().profiles.workspace?.[1]).toEqual({ name: 'Db copy', groups: ['db'], settings: { php: 'php8' } });
  });
});

describe('Run (criterion 19)', () => {
  it("runs a folder's built-in profile, or the shown profile's Run kind", () => {
    const model = new FormModel(snapshot([], [{ name: 'Db' }, { name: 'Dbg', kinds: ['debug'] }]));
    expect(model.runTarget()).toEqual({ kind: 'folder', uri: 'file:///app' });
    selectProfile(model, 'Db');
    expect(model.runTarget()).toEqual({ kind: 'profile', name: 'Db' });
    selectProfile(model, 'Dbg');
    expect(model.view().runDisabled).toBe('Dbg has no Run kind.');
  });
});

describe('saving, outside changes and closing (criteria 20–22)', () => {
  it('keeps the edits when a write fails', () => {
    const model = new FormModel(snapshot([], [{ name: 'Db' }]));
    model.setField('folder:file:///app', 'php', 'php8');
    model.saveFailed('the file is read-only');
    expect(model.view()).toMatchObject({ dirty: true, saveError: 'Could not save the Testo run configurations: the file is read-only.' });
  });

  it('shows an outside change at once without edits, and offers Reload with edits', () => {
    const model = new FormModel(snapshot([], [{ name: 'Db' }]));
    selectProfile(model, 'Db');
    model.settingsChanged(snapshot([], [{ name: 'Db', settings: { php: 'php8' } }]));
    expect(field(model, 'php').value).toBe('php8');
    model.setField(model.view().selected, 'php', 'php9');
    model.settingsChanged(snapshot([], [{ name: 'Db', settings: { php: 'php7' } }]));
    expect(model.view()).toMatchObject({ outsideChange: true, dirty: true });
    expect(field(model, 'php').value).toBe('php9');
    model.reload();
    expect(model.view()).toMatchObject({ outsideChange: false, dirty: false });
    expect(field(model, 'php').value).toBe('php7');
  });

  // Criterion 16: a save rewrites a whole profile list, so one built before an outside change would drop that change.
  it('refuses Save and Run while a profile list changed outside the form, until Reload', () => {
    const model = new FormModel(snapshot([], [{ name: 'A' }]));
    const id = selectProfile(model, 'A');
    model.setField(id, 'php', 'php9');
    model.settingsChanged(snapshot([], [{ name: 'A' }, { name: 'B' }]));

    expect(model.view()).toMatchObject({ outsideChange: true, canSave: false });
    expect(model.closeChoices()).toEqual(["Don't Save", 'Cancel']);
    expect(model.runTarget()).toEqual({ disabled: 'Reload the settings changed outside the form to run.' });

    model.reload();
    expect(model.view().entries.map((entry) => entry.label)).toContain('B');
    expect(model.canSave()).toBe(true);
  });

  it('still saves edits when only a folder setting changed outside the form', () => {
    const model = new FormModel(snapshot([], [{ name: 'A' }]));
    model.setField(selectProfile(model, 'A'), 'php', 'php9');
    model.settingsChanged(snapshot([], [{ name: 'A' }], [{ ...app, values: { ...app.values, php: '/opt/php' } }]));
    expect(model.view()).toMatchObject({ outsideChange: true, canSave: true });
  });

  it('shows the same profile after a save', () => {
    const model = new FormModel(snapshot([], [{ name: 'Db' }]));
    model.add();
    model.saved(snapshot([], [{ name: 'Db' }, { name: 'Unnamed' }]));
    expect(model.view()).toMatchObject({ dirty: false, header: { name: 'Unnamed' } });
  });

  // Review point 5: the host queues messages that arrive during a save, so they name the drafts of before the save.
  it('keeps the ids of the profiles across a save, so an edit sent during the save still lands', () => {
    const model = new FormModel(snapshot([{ name: 'Mine' }], [{ name: 'Db' }]));
    const db = selectProfile(model, 'Db');
    model.setName(db, 'Database');
    model.saved(snapshot([{ name: 'Mine' }], [{ name: 'Database' }]));
    model.setField(db, 'php', 'php9');
    expect(field(model, 'php').value).toBe('php9');
    expect(model.writes().profiles).toEqual({ workspace: [{ name: 'Database', settings: { php: 'php9' } }] });
  });

  it("takes the form's own write, reported after the save, for no outside change", () => {
    const model = new FormModel(snapshot([], [{ name: 'Db' }]));
    const db = selectProfile(model, 'Db');
    model.setField(db, 'php', 'php8');
    model.saved(snapshot([], [{ name: 'Db', settings: { php: 'php8' } }]));
    model.setField(db, 'php', 'php9');
    model.settingsChanged(snapshot([], [{ name: 'Db', settings: { php: 'php8' } }]));
    expect(model.view()).toMatchObject({ outsideChange: false, dirty: true, canSave: true });
  });

  it('drops the banner when an outside change is undone, and Reload shows the list as it is (review 50849e4, 1)', () => {
    const model = new FormModel(snapshot([], [{ name: 'A' }]));
    model.setField(selectProfile(model, 'A'), 'php', 'php9');
    model.settingsChanged(snapshot([], [{ name: 'A' }, { name: 'B' }]));
    model.settingsChanged(snapshot([], [{ name: 'A' }]));
    expect(model.view()).toMatchObject({ outsideChange: false, canSave: true, dirty: true });
    model.reload();
    expect(model.view().entries.map((entry) => entry.label)).not.toContain('B');
  });

  it('offers Save on closing only while every field is valid', () => {
    const model = new FormModel(snapshot([], [{ name: 'Db' }]));
    expect(model.closeChoices()).toEqual(['Save', "Don't Save", 'Cancel']);
    model.setName(selectProfile(model, 'Db'), '');
    expect(model.closeChoices()).toEqual(["Don't Save", 'Cancel']);
  });

  it('opens at a named profile or at a folder (criterion 11)', () => {
    const model = new FormModel(snapshot([], [{ name: 'Db' }], [app, lib]));
    model.show({ profile: 'Db' });
    expect(model.view().header?.name).toBe('Db');
    model.show({ folder: 'file:///lib' });
    expect(model.view().selected).toBe('folder:file:///lib');
  });
});

describe('the Filter of the folder defaults (S20 Q2, criterion 1)', () => {
  const filtered: FolderSnapshot = { ...app, filters: { types: ['!bench'], suites: [], groups: ['db, write'], excludeGroups: [] } };

  it('shows testo.filter.* of the folder, entry by entry', () => {
    const model = new FormModel(snapshot([], [], [filtered]));
    expect(['types', 'suites', 'groups', 'excludeGroups'].map((key) => field(model, key).value)).toEqual([['!bench'], [], ['db, write'], []]);
    expect(field(model, 'groups').inheritable).toBe(false);
  });

  it('writes a changed filter to its testo.filter.* key, and removes the key of one left empty', () => {
    const model = new FormModel(snapshot([], [], [filtered]));
    model.setField('folder:file:///app', 'suites', ['Unit']);
    model.setField('folder:file:///app', 'types', []);
    expect(model.writes()).toEqual({
      folders: [
        { uri: 'file:///app', key: 'filter.types', value: undefined },
        { uri: 'file:///app', key: 'filter.suites', value: ['Unit'] },
      ],
      profiles: {},
    });
  });

  it('shows no filter for a folder whose snapshot holds none', () => {
    const model = new FormModel(snapshot([], [], [app]));
    expect(field(model, 'types').value).toEqual([]);
    expect(model.writes()).toEqual({ folders: [], profiles: {} });
  });
});

describe('the names the Filter fields offer (S20 criteria 6, 7, S11 criterion 14)', () => {
  const names = {
    'file:///app': { suites: ['Unit', 'Feature'], types: ['rector-fixture'] },
    'file:///lib': { suites: ['Lib'], types: [] },
  };
  const documented = ['test', 'inline', 'bench'];

  it('offers the group names on Group and Exclude group, the suites on Suite and the types on Type', () => {
    const model = new FormModel(snapshot([], [], [app]));
    expect(['types', 'suites', 'groups', 'excludeGroups'].map((key) => field(model, key).offers)).toEqual(['types', 'suites', 'groups', 'groups']);
    expect(field(model, 'php').offers).toBeUndefined();
  });

  it("offers the shown folder's suites, and test, inline, bench before its other types, on the folder defaults", () => {
    const model = new FormModel(snapshot([], [], [app, lib]));
    model.setGroups(['slow', 'db']);
    model.setFolderNames(names);
    expect(model.view().names).toEqual({ groups: ['db', 'slow'], suites: ['Unit', 'Feature'], types: [...documented, 'rector-fixture'] });
    model.show({ folder: 'file:///lib' });
    expect(model.view().names).toEqual({ groups: ['db', 'slow'], suites: ['Lib'], types: documented });
  });

  it('offers the names of the folder a named configuration shows its unset values from', () => {
    const model = new FormModel(snapshot([], [{ name: 'Db' }], [app, lib]));
    model.setFolderNames(names);
    selectProfile(model, 'Db');
    expect(model.view().names.suites).toEqual(['Unit', 'Feature']);
    model.chooseFolder('file:///lib');
    expect(model.view().names).toEqual({ groups: [], suites: ['Lib'], types: documented });
  });

  it('offers only the documented types and no suites for a folder with no names known', () => {
    const model = new FormModel(snapshot([], [], [app]));
    expect(model.view().names).toEqual({ groups: [], suites: [], types: documented });
  });
});
