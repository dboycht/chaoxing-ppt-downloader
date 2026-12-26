const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { openDirectory, openPdf } = require('../windows/desktop.cjs');
const { makeZip } = require('../scripts/package-windows.cjs');

test('windows desktop helpers report false for missing directories and files without launching apps', async () => {
  const missingDir = path.resolve(__dirname, '..', '.tmp', 'definitely-missing-dir-' + process.pid);
  const missingFile = path.join(missingDir, 'missing.pdf');
  assert.equal(await openDirectory(missingDir), false);
  assert.equal(await openPdf(missingFile, false), false);
  assert.equal(await openPdf(missingFile, true), false);
});

test('pure Node ZIP builder writes PK local headers and EOCD with expected entry count', () => {
  const zip = makeZip([
    { name: 'a.txt', data: Buffer.from('hello', 'utf8') },
    { name: 'sub/', dir: true },
    { name: 'sub/b.bat', data: Buffer.from('@echo off\r\n', 'utf8') },
  ]);
  assert.equal(zip.readUInt32LE(0), 0x04034B50);
  assert.equal(zip.readUInt32LE(zip.length - 22), 0x06054B50);
  assert.equal(zip.readUInt16LE(zip.length - 12), 3);
});
