import { describe, expect, it } from 'vitest';
import { namespaceOf, readPsr4, testClassName, testFilePath, testFileText, testPlaceFor } from '../../src/testo/newTest';

// Spec S8 criteria 6-8 and Q2. The namespace case is OIT:TestoGenerateAndNewTestTest.kt:42-57 (OpenIDE plugin); the
// file text follows R:fileTemplates/internal/Testo Test.php.ft and R:fileTemplates/code/Testo Test Method.php.ft.

describe('readPsr4 and namespaceOf (criterion 7)', () => {
  it('gives a folder under an autoload-dev mapping its prefix plus the remaining path', () => {
    const mappings = readPsr4('{"autoload-dev": {"psr-4": {"App\\\\Tests\\\\": "tests/"}}}');
    expect(namespaceOf('tests/Unit', mappings)).toBe('App\\Tests\\Unit');
    expect(namespaceOf('tests', mappings)).toBe('App\\Tests');
  });

  it('takes the mapping whose folder is the longest prefix, autoload-dev before autoload', () => {
    const mappings = readPsr4(
      '{"autoload": {"psr-4": {"App\\\\": "src/", "App\\\\Domain\\\\": "src/Domain/", "Same\\\\": "tests/"}}, "autoload-dev": {"psr-4": {"App\\\\Tests\\\\": "tests/"}}}',
    );
    expect(namespaceOf('src/Domain/Model', mappings)).toBe('App\\Domain\\Model');
    expect(namespaceOf('src/Service', mappings)).toBe('App\\Service');
    expect(namespaceOf('tests/Unit', mappings)).toBe('App\\Tests\\Unit');
  });

  it('takes the first folder of a list, and gives no namespace outside every mapping', () => {
    const mappings = readPsr4('{"autoload": {"psr-4": {"App\\\\": ["lib/", "src/"]}}}');
    expect(namespaceOf('lib/Util', mappings)).toBe('App\\Util');
    expect(namespaceOf('src/Util', mappings)).toBeUndefined();
    expect(namespaceOf('tests', readPsr4('{}'))).toBeUndefined();
  });

  it('reads nothing from a composer.json that is not JSON or has another shape', () => {
    expect(readPsr4('{')).toEqual([]);
    expect(readPsr4('{"autoload": {"psr-4": {"App\\\\": 3}}}')).toEqual([]);
    expect(readPsr4('[]')).toEqual([]);
  });
});

describe('testClassName (criterion 6)', () => {
  it('appends Test when the name lacks it', () => {
    expect(testClassName('Calc')).toBe('CalcTest');
    expect(testClassName(' CalcTest ')).toBe('CalcTest');
  });

  it('refuses a name that is no PHP class name', () => {
    expect(testClassName('')).toBeUndefined();
    expect(testClassName('1Calc')).toBeUndefined();
    expect(testClassName('My Calc')).toBeUndefined();
  });
});

describe('testPlaceFor (criterion 8, Q2)', () => {
  const mappings = readPsr4('{"autoload": {"psr-4": {"App\\\\": "src/"}}, "autoload-dev": {"psr-4": {"App\\\\Tests\\\\": "tests/"}}}');

  it('puts the test in the first autoload-dev folder under the class namespace path relative to its autoload prefix', () => {
    expect(testPlaceFor('App\\Service\\Calc', mappings)).toEqual({ path: 'tests/Service/CalcTest.php', namespace: 'App\\Tests\\Service' });
  });

  it('puts the test of a class outside the autoload map directly in that folder', () => {
    expect(testPlaceFor('Other\\Calc', mappings)).toEqual({ path: 'tests/CalcTest.php', namespace: 'App\\Tests' });
  });

  it('gives tests/<Class>Test.php without mappings', () => {
    expect(testPlaceFor('App\\Service\\Calc', [])).toEqual({ path: 'tests/CalcTest.php' });
  });
});

describe('testFileText (criteria 6, 8)', () => {
  it('writes the namespace, the use of Testo\\Test and an empty final class', () => {
    expect(testFileText({ namespace: 'App\\Tests\\Unit', className: 'CalcTest' })).toBe(
      '<?php\n\nnamespace App\\Tests\\Unit;\n\nuse Testo\\Test;\n\nfinal class CalcTest {\n}\n',
    );
    expect(testFileText({ className: 'CalcTest' })).toBe('<?php\n\nuse Testo\\Test;\n\nfinal class CalcTest {\n}\n');
  });

  it('adds a use of the tested class only when the namespaces differ or the tested class has none', () => {
    const tested = (fqn: string): string => testFileText({ namespace: 'App\\Tests', className: 'CalcTest', tested: fqn });
    expect(tested('App\\Service\\Calc')).toContain('\nuse App\\Service\\Calc;\nuse Testo\\Test;\n');
    expect(tested('Calc')).toContain('\nuse Calc;\nuse Testo\\Test;\n');
    expect(tested('App\\Tests\\Calc')).not.toContain('use App\\Tests\\Calc;');
    expect(testFileText({ className: 'CalcTest', tested: 'App\\Calc' })).toContain('\nuse App\\Calc;\n');
    expect(testFileText({ className: 'CalcTest', tested: 'Calc' })).not.toContain('use Calc;');
  });

  it('writes one test method per chosen method', () => {
    expect(testFileText({ namespace: 'App\\Tests', className: 'CalcTest', methods: ['add', 'subtract'] })).toBe(
      '<?php\n\nnamespace App\\Tests;\n\nuse Testo\\Test;\n\nfinal class CalcTest {\n' +
        '    #[Test]\n    public function testAdd(): void\n    {\n    }\n\n' +
        '    #[Test]\n    public function testSubtract(): void\n    {\n    }\n}\n',
    );
  });
});

describe('testFilePath (S8 criterion 8: the test file of New Test for Class)', () => {
  it('takes a relative .php path and names the class after the file', () => {
    expect(testFilePath(' tests\\Gen\\CalcTest.php ')).toEqual({ path: 'tests/Gen/CalcTest.php', className: 'CalcTest' });
  });

  it('refuses a file name that is no PHP class name', () => {
    expect(testFilePath('tests/my-test.php')).toEqual({ error: 'The file name must be a PHP class name' });
  });

  it('refuses a path without .php', () => {
    expect(testFilePath('tests/CalcTest')).toEqual({ error: 'The test file must end with .php' });
  });

  it('refuses an absolute path, on Unix or Windows', () => {
    expect(testFilePath('/abs/CalcTest.php')).toEqual({ error: 'Enter a path relative to the workspace folder' });
    expect(testFilePath('C:\\abs\\CalcTest.php')).toEqual({ error: 'Enter a path relative to the workspace folder' });
  });

  it('refuses a path with a .. segment, which could leave the workspace folder', () => {
    expect(testFilePath('tests/../../x/FooTest.php')).toEqual({ error: 'Enter a path inside the workspace folder, without ..' });
    expect(testFilePath('..\\FooTest.php')).toEqual({ error: 'Enter a path inside the workspace folder, without ..' });
  });

  it('keeps a file name that only contains dots', () => {
    expect(testFilePath('tests/..x/FooTest.php')).toEqual({ path: 'tests/..x/FooTest.php', className: 'FooTest' });
  });

  it('refuses an empty path', () => {
    expect(testFilePath('  ')).toEqual({ error: 'Enter the test file' });
  });
});
