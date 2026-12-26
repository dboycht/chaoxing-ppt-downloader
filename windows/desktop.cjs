const { execFile, spawn } = require('node:child_process');
const { stat } = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');

const run = promisify(execFile);
const systemRoot = process.env.SystemRoot || 'C:\\Windows';
const powershellExe = path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');

async function isDirectory(directory) {
  return (await stat(directory).catch(() => null))?.isDirectory() ?? false;
}

async function isFile(filename) {
  return (await stat(filename).catch(() => null))?.isFile() ?? false;
}

function launchDetached(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: false });
    child.once('spawn', () => { child.unref(); resolve(); });
    child.once('error', reject);
  });
}

async function chooseDirectory(directory, signal) {
  const initial = await isDirectory(directory) ? directory : os.homedir();
  try {
    const { stdout } = await run(powershellExe, [
      '-NoProfile',
      '-STA',
      '-ExecutionPolicy', 'Bypass',
      '-File', path.join(__dirname, 'choose-folder.ps1'),
      '-InitialDirectory', initial,
      '-Prompt', '选择 PDF 保存目录',
    ], { encoding: 'utf8', signal, windowsHide: true, timeout: 300_000, maxBuffer: 65_536 });
    return stdout.replace(/\r?\n$/, '').trim() || null;
  } catch (error) {
    if (signal?.aborted || error.name === 'AbortError' || error.code === 'ABORT_ERR') return null;
    throw error;
  }
}

async function openDirectory(directory) {
  if (!await isDirectory(directory)) return false;
  await launchDetached('explorer.exe', [directory]);
  return true;
}

async function openPdf(filename, reveal) {
  if (!await isFile(filename)) return false;
  if (reveal) {
    await launchDetached('explorer.exe', ['/select,' + filename]);
  } else {
    await launchDetached('rundll32.exe', ['url.dll,FileProtocolHandler', filename]);
  }
  return true;
}

module.exports = { chooseDirectory, openDirectory, openPdf };
