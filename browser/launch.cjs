const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { constants } = require('node:fs');
const { access, mkdir, mkdtemp, rm } = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { CdpConnection } = require('./cdp.cjs');

async function findEdge() {
  if (process.platform !== 'darwin') throw new Error('此启动程序适用于 macOS');
  for (const directory of ['/Applications', path.join(os.homedir(), 'Applications')]) {
    const executable = path.join(directory, 'Microsoft Edge.app', 'Contents', 'MacOS', 'Microsoft Edge');
    try {
      await access(executable, constants.X_OK);
      return executable;
    } catch {
      // Try the other Applications folder.
    }
  }
  throw new Error('未找到 Microsoft Edge，请先把 Edge 安装到「应用程序」');
}

function waitForExit(exited) {
  return Promise.race([exited.then(() => true), delay(1_000, false, { ref: false })]);
}

async function launchBrowser({ profileBase, extraArgs = [] }) {
  const executable = await findEdge();
  const base = path.resolve(profileBase);
  await mkdir(base, { recursive: true });
  const profile = await mkdtemp(path.join(base, 'edge-'));
  let child;
  let cdp;
  let exited;
  let closing;

  function close() {
    closing ??= (async () => {
      await cdp?.send('Browser.close', {}, undefined, 2_000).catch(() => {});
      cdp?.close();
      if (child?.pid && !await waitForExit(exited)) {
        child.kill('SIGTERM');
        if (!await waitForExit(exited)) {
          child.kill('SIGKILL');
          if (!await waitForExit(exited)) throw new Error('Edge 未退出，无法清理临时浏览器配置');
        }
      }
      await rm(profile, { recursive: true, force: true, maxRetries: 4, retryDelay: 250 });
    })();
    return closing;
  }

  try {
    child = spawn(executable, [
      ...extraArgs,
      '--remote-debugging-pipe',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-mode',
      '--user-data-dir=' + profile,
      'about:blank',
    ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
    const started = once(child, 'spawn');
    exited = new Promise(resolve => child.once('exit', resolve));
    // Once spawn succeeds, an error event may still follow a failed kill().
    child.on('error', () => {});
    cdp = new CdpConnection(child.stdio[4], child.stdio[3]);
    await started;
    const version = await cdp.send('Browser.getVersion', {}, undefined, 8_000);
    return { cdp, version, exited, close };
  } catch (error) {
    await close().catch(() => {});
    throw error;
  }
}

module.exports = { launchBrowser };
