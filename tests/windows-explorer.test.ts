'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildExplorerSelectArgument } = require('../windows-explorer.ts');

test('quotes only the file path in the Explorer /select argument', () => {
  const filePath = 'D:\\D Drive\\UI Kits\\material-react-dashboard\\1-1-1 Dashboard.png';
  assert.equal(
    buildExplorerSelectArgument(filePath),
    '/select,"D:\\D Drive\\UI Kits\\material-react-dashboard\\1-1-1 Dashboard.png"',
  );
});

test('keeps commas, Unicode and spaces inside the quoted Explorer target', () => {
  const filePath = 'D:\\D Drive\\UI Kits, Premium\\素材\\Dashboard image.png';
  assert.equal(
    buildExplorerSelectArgument(filePath),
    '/select,"D:\\D Drive\\UI Kits, Premium\\素材\\Dashboard image.png"',
  );
});

test('accepts a Windows drive path and a UNC path', () => {
  assert.equal(buildExplorerSelectArgument('C:\\Images\\logo.png'), '/select,"C:\\Images\\logo.png"');
  assert.equal(buildExplorerSelectArgument('\\\\server\\share\\Images\\logo.png'), '/select,"\\\\server\\share\\Images\\logo.png"');
});

test('rejects relative paths and invalid quote or null characters', () => {
  assert.throws(() => buildExplorerSelectArgument('Images\\logo.png'), /absolute Windows file path/);
  assert.throws(() => buildExplorerSelectArgument('D:\\Images\\bad"name.png'), /cannot use in an Explorer argument/);
  assert.throws(() => buildExplorerSelectArgument('D:\\Images\\bad\0name.png'), /cannot use in an Explorer argument/);
});
