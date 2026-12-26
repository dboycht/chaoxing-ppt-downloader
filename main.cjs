const { randomUUID } = require('node:crypto');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { mkdir, readFile, rmdir } = require('node:fs/promises');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');
const { launchBrowser } = require('./browser/launch.cjs');
const { attachCapture } = require('./browser/capture.cjs');
const { saveCourseware } = require('./browser/download.cjs');
const { version } = require('./package.json');
const desktopActions = require(process.platform === 'win32' ? './windows/desktop.cjs' : './macos/desktop.cjs');

const loginUrl = 'https://passport2.chaoxing.com/login';
const defaultDirectory = path.join(os.homedir(), 'Downloads', '学习通课件');
const defaultProfileBase = path.join(__dirname, '.tmp', 'profiles');
const files = {
  '/': ['ui/index.html', 'text/html; charset=utf-8'],
  '/panel.js': ['ui/panel.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['ui/style.css', 'text/css; charset=utf-8'],
  '/icon.png': ['assets/panel-icon.png', 'image/png'],
};

function send(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

async function readInput(req) {
  let text = '';
  req.setEncoding('utf8');
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 8192) throw new Error('请求数据过长');
  }
  return JSON.parse(text);
}

function destination(input, fallback) {
  if (typeof input !== 'string' || !input.trim()) return fallback;
  const value = input.trim();
  if (value.includes('\0')) return null;
  if (value === '~') return os.homedir();
  if (value.startsWith('~/')) return path.resolve(os.homedir(), value.slice(2));
  if (!path.isAbsolute(value)) return null;
  return path.normalize(value);
}

async function startApplication({
  home = loginUrl,
  saveDirectory = defaultDirectory,
  profileBase = defaultProfileBase,
  browserArgs,
  fetchRequest,
  desktop = desktopActions,
} = {}) {
  const assets = new Map();
  await Promise.all(Object.entries(files).map(async ([route, [name, type]]) => {
    assets.set(route, { body: await readFile(path.join(__dirname, name)), type });
  }));

  const key = randomUUID();
  const cancel = new AbortController();
  let browser;
  let capture;
  let panelId;
  let watch;
  let address;
  let closing;
  let activeTransfer;
  let batch = null;
  let lastSaved = null;
  let choosingDirectory = false;

  async function download(page, directory, result) {
    try {
      const items = Array.from(page.items.values());
      await mkdir(directory, { recursive: true });
      for (const item of items) {
        if (cancel.signal.aborted) break;
        try {
          const name = await saveCourseware({
            cdp: browser.cdp,
            session: page.sessionId,
            item,
            directory,
            userAgent: browser.version.userAgent,
            fetchRequest,
            signal: cancel.signal,
          });
          lastSaved = { name, directory };
          result.saved += 1;
        } catch (error) {
          result.errors.push(item.name + '：' + error.message);
          result.failed += 1;
        }
        result.completed += 1;
      }
    } catch {
      result.completed = result.total;
      result.failed = result.total;
      result.errors.push('无法创建保存目录，请检查路径和写入权限');
    } finally {
      result.busy = false;
    }
  }

  async function handleAction(input, res) {
    const signal = cancel.signal;
    try {
      switch (input?.action) {
        case 'choose-directory':
        case 'open-directory': {
          const directory = destination(input.directory, saveDirectory);
          if (!directory) return send(res, 400, { error: '请输入保存目录的绝对路径' });
          if (input.action === 'open-directory') {
            if (!await desktop.openDirectory(directory, signal)) {
              return send(res, 404, { error: '保存目录不存在，请先下载课件或选择已有目录' });
            }
            return send(res, 200, {});
          }
          if (choosingDirectory) return send(res, 409, { error: '目录选择窗口已经打开' });
          choosingDirectory = true;
          try {
            return send(res, 200, { directory: await desktop.chooseDirectory(directory, signal) });
          } finally {
            choosingDirectory = false;
          }
        }
        case 'open-latest':
        case 'reveal-latest': {
          const file = lastSaved && path.join(lastSaved.directory, lastSaved.name);
          if (!file || !await desktop.openPdf(file, input.action === 'reveal-latest', signal)) {
            return send(res, 404, { error: '找不到最近下载的 PDF，文件可能已移动或删除' });
          }
          return send(res, 200, {});
        }
        case 'focus-page':
        case 'reload-page': {
          const page = capture.getPage(input.pageId);
          if (!page) return send(res, 404, { error: '课程标签页已关闭，请在 Edge 中重新打开' });
          if (input.action === 'focus-page') {
            await browser.cdp.send('Target.activateTarget', { targetId: page.id }, undefined, 4_000);
          } else {
            await browser.cdp.send('Page.reload', {}, page.sessionId, 4_000);
          }
          return send(res, 200, {});
        }
        default:
          return send(res, 400, { error: '找不到请求的操作' });
      }
    } catch {
      if (!res.destroyed) send(res, 500, { error: '操作未完成，请检查 Edge 窗口或保存路径后重试' });
    }
  }

  const server = http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy',
      "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; "
      + "base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
    if (req.headers.host !== address?.host) return send(res, 403, { error: '访问被拒绝' });

    const route = req.url;
    if (req.method === 'GET' && assets.has(route)) {
      const { body, type } = assets.get(route);
      res.writeHead(200, { 'Content-Type': type });
      return res.end(body);
    }
    if (req.headers['x-courseware-key'] !== key
        || (req.method === 'POST' && req.headers.origin !== address.origin)) {
      return send(res, 403, { error: '访问被拒绝' });
    }
    if (!capture) return send(res, 503, { error: 'Edge 正在启动' });

    if (req.method === 'GET' && route === '/api/state') {
      await capture.refresh();
      return send(res, 200, {
        pages: capture.coursePages().map(page => ({
          id: page.id,
          title: page.title || '学习通标签页',
          items: Array.from(page.items.values(), item => ({ name: item.name })),
        })),
        activePageId: capture.activePage()?.id ?? null,
        defaultDirectory: saveDirectory,
        version,
        platform: process.platform,
        lastSaved,
        batch,
      });
    }

    if (req.method === 'POST' && route === '/api/quit') {
      res.once('finish', () => { void close(); });
      return send(res, 200, { closing: true });
    }
    if (req.method !== 'POST' || !['/api/download', '/api/action'].includes(route)) {
      return send(res, 404, { error: '找不到请求的操作' });
    }

    let input;
    try {
      if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) throw new Error();
      input = await readInput(req);
    } catch {
      if (!res.destroyed) send(res, 400, { error: '请求格式无效' });
      return;
    }
    if (route === '/api/action') return handleAction(input, res);
    if (closing || batch?.busy) return send(res, 409, { error: '已有下载正在进行' });
    const page = capture.getPage(input?.pageId);
    const directory = destination(input?.directory, saveDirectory);
    if (!directory) return send(res, 400, { error: '请输入保存目录的绝对路径' });
    if (!page?.items.size) return send(res, 409, { error: '该标签页没有已识别的课件，请等待课件加载' });
    batch = { busy: true, directory, total: page.items.size, completed: 0, saved: 0, failed: 0, errors: [] };
    activeTransfer = download(page, directory, batch);
    return send(res, 202, { batch });
  });

  let finish;
  const done = new Promise(resolve => { finish = resolve; });
  function close() {
    closing ??= (async () => {
      clearInterval(watch);
      cancel.abort();
      server.close();
      server.closeAllConnections();
      await activeTransfer;
      capture?.close();
      try {
        await browser?.close();
        await rmdir(profileBase).catch(() => {});
        await rmdir(path.dirname(profileBase)).catch(() => {});
      } catch {
        console.error('Edge 的临时配置未能完全清理');
      } finally {
        finish();
      }
    })();
    return closing;
  }

  try {
    const listening = once(server, 'listening');
    server.listen(0, '127.0.0.1');
    await listening;
    address = new URL('http://127.0.0.1:' + server.address().port);

    browser = await launchBrowser({ profileBase, extraArgs: browserArgs });
    browser.exited.then(() => void close());
    const { cdp } = browser;
    cdp.once('close', () => void close());
    capture = await attachCapture(cdp);

    const { targetInfos } = await cdp.send('Target.getTargets');
    const initial = targetInfos.find(target => target.type === 'page' && target.url === 'about:blank')
      ?? await cdp.send('Target.createTarget', { url: 'about:blank' });
    const deadline = Date.now() + 5_000;
    let page = capture.pages.get(initial.targetId);
    while (!page?.ready && Date.now() < deadline) {
      await delay(50);
      page = capture.pages.get(initial.targetId);
    }
    if (!page?.ready) throw new Error('未能启动 Edge 课件监听');

    const panel = await cdp.send('Target.createTarget', { url: address.href + '#' + key, newWindow: true });
    panelId = panel.targetId;
    await cdp.send('Page.navigate', { url: home }, page.sessionId);
    await cdp.send('Target.activateTarget', { targetId: page.id });

    let polling = false;
    watch = setInterval(async () => {
      if (polling || closing) return;
      polling = true;
      try {
        const { targetInfos } = await cdp.send('Target.getTargets', {}, undefined, 2_000);
        if (!targetInfos.some(target => target.targetId === panelId)) void close();
      } catch {
        // Waiting for the browser process exit also covers a disconnected pipe.
      } finally {
        polling = false;
      }
    }, 800);
    watch.unref();
    return { browser, panelId, pageId: page.id, close, done };
  } catch (error) {
    await close();
    throw error;
  }
}

if (require.main === module) {
  const browserArgs = process.argv.slice(2)
    .filter(arg => arg.startsWith('--browser-arg='))
    .map(arg => arg.slice('--browser-arg='.length));
  startApplication(browserArgs.length ? { browserArgs } : {}).then(async app => {
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, app.close);
    console.log('Edge 和下载面板已打开。关闭下载面板即可退出。');
    await app.done;
    for (const signal of ['SIGINT', 'SIGTERM']) process.off(signal, app.close);
  }).catch(error => {
    console.error('启动失败：' + error.message);
    process.exitCode = 1;
  });
}

module.exports = { startApplication };
