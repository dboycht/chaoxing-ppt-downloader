#!/usr/bin/env node
// Deterministic standard ZIP packager for the Windows lite package (pure Node, no external tools).
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const root = path.resolve(__dirname, '..');
const { version } = require(path.join(root, 'package.json'));
const files = [
  'start.bat',
  'LICENSE',
  'README.md',
  'package.json',
  'main.cjs',
  'courseware.cjs',
  'browser/capture.cjs',
  'browser/cdp.cjs',
  'browser/download.cjs',
  'browser/launch.cjs',
  'assets/panel-icon.png',
  'ui/index.html',
  'ui/panel.js',
  'ui/style.css',
  'windows/desktop.cjs',
  'windows/choose-folder.ps1',
];

const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i += 1) c = crcTable[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

// Fixed DOS date (2026-01-01) for reproducible byte output across runs.
const dosTime = 0;
const dosDate = ((2026 - 1980) << 9) | (1 << 5) | 1;

function makeZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const data = entry.dir ? Buffer.alloc(0) : entry.data;
    const comp = entry.dir ? data : zlib.deflateRawSync(data, { level: 9 });
    const method = entry.dir ? 0 : 8;
    const crc = crc32(data);
    const flags = 0x0800; // UTF-8 filename flag

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034B50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, nameBuf, comp);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014B50, 0);
    central.writeUInt16LE(0o03175, 4); // Unix version made by
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(dosTime, 12);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(comp.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30); // extra len
    central.writeUInt16LE(0, 32); // comment len
    central.writeUInt16LE(0, 34); // disk start
    central.writeUInt16LE(0, 36); // internal attr
    central.writeUInt32LE((entry.dir ? 0o40755 << 16 | 0x10 : 0o100644 << 16) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);

    offset += local.length + nameBuf.length + comp.length;
  }
  const cdBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054B50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...locals, cdBuf, eocd]);
}

function buildPackage() {
  const entries = [];
  const dirs = new Set();
  for (const file of files) {
    const parts = file.split('/');
    parts.pop();
    for (let i = 1; i <= parts.length; i += 1) dirs.add(parts.slice(0, i).join('/') + '/');
  }
  for (const dir of Array.from(dirs).sort()) entries.push({ name: dir, dir: true });
  for (const file of files) {
    const full = path.join(root, file);
    let data = fs.readFileSync(full);
    if (file === 'start.bat' || file.endsWith('.ps1')) {
      // CRLF for cmd.exe and Windows PowerShell.
      data = Buffer.from(data.toString('utf8').replace(/\r?\n/g, '\r\n'), 'utf8');
    }
    entries.push({ name: file, data });
  }
  const zip = makeZip(entries);
  const outDir = path.join(root, 'out');
  fs.mkdirSync(outDir, { recursive: true });
  const output = path.join(outDir, `chaoxing-ppt-downloader-${version}-windows-lite-x64.zip`);
  fs.writeFileSync(output, zip);
  console.log(JSON.stringify({ output, size: zip.length, files: files.length, entries: entries.length }));
}

if (require.main === module) buildPackage();
module.exports = { buildPackage, makeZip };
