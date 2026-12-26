const { execFile } = require('node:child_process');
const { stat } = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');

const run = promisify(execFile);

async function isDirectory(directory) {
  return (await stat(directory).catch(() => null))?.isDirectory() ?? false;
}

async function chooseDirectory(directory, signal) {
  const initial = await isDirectory(directory) ? directory : os.homedir();
  const { stdout } = await run('/usr/bin/osascript', [
    path.join(__dirname, 'choose-folder.applescript'), initial, '选择 PDF 保存目录',
  ], { signal });
  return stdout.replace(/\r?\n$/, '') || null;
}

async function openDirectory(directory, signal) {
  if (!await isDirectory(directory)) return false;
  await run('/usr/bin/open', ['-a', 'Finder', directory], { signal, timeout: 5_000 });
  return true;
}

async function openPdf(filename, reveal, signal) {
  if (!(await stat(filename).catch(() => null))?.isFile()) return false;
  await run('/usr/bin/open', reveal ? ['-R', filename] : [filename], { signal, timeout: 5_000 });
  return true;
}

module.exports = { chooseDirectory, openDirectory, openPdf };
