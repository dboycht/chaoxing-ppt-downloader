const { spawn } = require('node:child_process');
const { constants } = require('node:fs');
const { access, mkdir, mkdtemp, readFile, rm } = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { CdpConnection, WebSocketCdpConnection } = require('./cdp.cjs');

async function findBrowser() {
  if (process.platform === 'darwin') {
    for (const directory of ['/Applications', path.join(os.homedir(), 'Applications')]) {
      const executable = path.join(directory, 'Microsoft Edge.app', 'Contents', 'MacOS', 'Microsoft Edge');
      try {
        await access(executable, constants.X_OK);
        return { name: 'Edge', executable };
      } catch {
        // Try the other Applications folder.
      }
    }
    throw new Error('未找到 Microsoft Edge，请先把 Edge 安装到「应用程序」');
  }
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || '';
    const candidates = [
      { name: 'Edge', executable: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe' },
      { name: 'Edge', executable: 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe' },
      { name: 'Edge', executable: path.join(localAppData, 'Microsoft\\Edge\\Application\\msedge.exe') },
      { name: 'Chrome', executable: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' },
      { name: 'Chrome', executable: 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe' },
      { name: 'Chrome', executable: path.join(localAppData, 'Google\\Chrome\\Application\\chrome.exe') },
    ];
    for (const entry of candidates) {
      try {
        await access(entry.executable, constants.X_OK);
        return entry;
      } catch {
        // Try next candidate.
      }
    }
    throw new Error('未找到系统已安装的 Microsoft Edge（或备用 Google Chrome）');
  }
  throw new Error('此启动程序适用于 macOS 或 Windows');
}

function cleanBrowserEnv() {
  const env = { ...process.env };
  for (const key of ['HTTP_PROXY', 'HTTPS_PROXY', 'http_proxy', 'https_proxy']) delete env[key];
  return env;
}

function commonFlags(extraArgs, profile) {
  return [
    ...extraArgs,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-mode',
    '--disable-session-crashed-bubble',
    '--hide-crash-restore-bubble',
    '--user-data-dir=' + profile,
  ];
}

function isPidAlive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function killTreePid(pid) {
  return new Promise(resolve => {
    if (!pid) return resolve();
    const killer = spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    killer.once('exit', () => resolve());
    killer.once('error', () => resolve());
  });
}

function waitForExit(exited, ms = 1_000) {
  return Promise.race([exited.then(() => true), delay(ms, false, { ref: false })]);
}

async function terminateProcess(child, browserPid) {
  if (process.platform === 'win32') {
    if (isPidAlive(browserPid)) await killTreePid(browserPid);
    for (let i = 0; i < 20 && isPidAlive(browserPid); i += 1) await delay(200);
    if (isPidAlive(browserPid)) await killTreePid(browserPid);
    return;
  }
  const exited = new Promise(resolve => child.once('exit', resolve));
  try { child.kill('SIGTERM'); } catch {}
  if (!await waitForExit(exited, 1_500)) {
    try { child.kill('SIGKILL'); } catch {}
    await waitForExit(exited, 1_500);
  }
}

async function removeProfile(profile) {
  for (let attempt = 0; attempt < 24; attempt += 1) {
    try {
      await rm(profile, { recursive: true, force: true });
      return;
    } catch {
      // Child processes may still be releasing handles on Windows.
    }
    await delay(500, undefined, { ref: false });
  }
  console.error('Edge 的临时配置目录未能完全删除');
}

async function launchPipe(executable, profile, extraArgs) {
  const child = spawn(executable, [
    ...extraArgs,
    '--remote-debugging-pipe',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-mode',
    '--user-data-dir=' + profile,
    'about:blank',
  ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], env: cleanBrowserEnv() });
  const exited = new Promise(resolve => child.once('exit', resolve));
  child.on('error', () => {});
  const cdp = new CdpConnection(child.stdio[4], child.stdio[3]);
  try {
    await cdp.send('Browser.getVersion', {}, undefined, 5_000);
    return { child, exited, cdp, version: null, mode: 'pipe', browserPid: child.pid, closeProcess: () => closePipeProcess(child, exited) };
  } catch (error) {
    cdp.close();
    await closePipeProcess(child, exited);
    throw error;
  }
}

async function closePipeProcess(child, exited) {
  if (!child?.pid || await waitForExit(exited, 300)) return;
  try { child.kill('SIGTERM'); } catch {}
  if (!await waitForExit(exited, 1_000)) {
    try { child.kill('SIGKILL'); } catch {}
    await waitForExit(exited, 1_000);
  }
}

async function launchWebSocket(executable, profile, extraArgs) {
  const child = spawn(executable, [
    ...commonFlags(extraArgs, profile),
    '--remote-debugging-port=0',
    '--remote-debugging-address=127.0.0.1',
    'about:blank',
  ], { stdio: 'ignore', windowsHide: false, env: cleanBrowserEnv() });
  child.on('error', () => {});
  let cdp;
  try {
    const activePortFile = path.join(profile, 'DevToolsActivePort');
    const deadline = Date.now() + 15_000;
    let port;
    let info;
    while (Date.now() < deadline) {
      try {
        const line = (await readFile(activePortFile, 'utf8')).split(/\r?\n/)[0].trim();
        if (/^\d+$/.test(line)) {
          const response = await fetch('http://127.0.0.1:' + line + '/json/version', { signal: AbortSignal.timeout(2_000) });
          if (response.ok) { port = line; info = await response.json(); break; }
        }
      } catch {
        // Browser process is still initializing (launcher PID may exit before browser PID starts).
      }
      await delay(200);
    }
    if (!info) throw new Error('无法连接本机浏览器调试端口');
    const wsUrl = new URL(info.webSocketDebuggerUrl || '');
    if (wsUrl.protocol !== 'ws:' || !['127.0.0.1', 'localhost'].includes(wsUrl.hostname)) {
      throw new Error('CDP WebSocket 地址非本机回环');
    }
    cdp = new WebSocketCdpConnection(wsUrl.href);
    await cdp.ready(8_000);
    const version = await cdp.send('Browser.getVersion', {}, undefined, 8_000);
    let browserPid = child.pid;
    try {
      const procInfo = await cdp.send('SystemInfo.getProcessInfo', {}, undefined, 5_000);
      const mainProc = (procInfo.processInfo || []).find(p => p.type === 'browser');
      if (mainProc?.id) browserPid = mainProc.id;
    } catch {
      // Fall back to spawned PID if SystemInfo domain is unavailable.
    }

    // Resolve when browser process is really gone or CDP disconnects (not when the launcher exits).
    let timer;
    const exited = new Promise(resolve => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        if (timer) clearInterval(timer);
        resolve();
      };
      timer = setInterval(() => { if (!isPidAlive(browserPid)) finish(); }, 800);
      timer.unref?.();
      cdp.once('close', () => finish());
    });

    return {
      child,
      exited,
      cdp,
      version,
      mode: 'websocket',
      browserPid,
      closeProcess: () => terminateProcess(child, browserPid),
    };
  } catch (error) {
    cdp?.close();
    await terminateProcess(child, child.pid);
    throw error;
  }
}

async function launchBrowser({ profileBase, extraArgs = [] }) {
  const browserInfo = await findBrowser();
  const base = path.resolve(profileBase);
  await mkdir(base, { recursive: true });
  let profile = await mkdtemp(path.join(base, 'edge-'));
  let session;
  try {
    if (process.platform === 'win32') {
      // Windows Edge builds launch and debug reliably over loopback WebSocket.
      session = await launchWebSocket(browserInfo.executable, profile, extraArgs);
    } else {
      try {
        session = await launchPipe(browserInfo.executable, profile, extraArgs);
      } catch {
        await removeProfile(profile);
        profile = await mkdtemp(path.join(base, 'edge-'));
        session = await launchWebSocket(browserInfo.executable, profile, extraArgs);
      }
    }
  } catch (error) {
    await removeProfile(profile);
    throw error;
  }

  const { child, exited, cdp, version, mode, browserPid, closeProcess } = session;
  let closing;
  function close() {
    closing ??= (async () => {
      await cdp.send('Browser.close', {}, undefined, 3_000).catch(() => {});
      cdp.close();
      await closeProcess();
      await delay(300);
      await removeProfile(profile);
    })();
    return closing;
  }

  return { cdp, version, exited, close, profile, mode, browserPid, browserName: browserInfo.name };
}

module.exports = { launchBrowser, findBrowser };
