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

const loginUrl = 'https://passport2.chaoxing.com/login';
const defaultDirectory = path.join(os.homedir(), 'Downloads', '学习通课件');
const defaultProfileBase = path.join(__dirname, '.tmp', 'profiles');
const files = {
  '/': ['index.html', 'text/html'],
  '/panel.js': ['panel.js', 'text/javascript'],
  '/style.css': ['style.css', 'text/css'],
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
  if (value === '~') return os.homedir();
  if (value.startsWith('~/')) return path.resolve(os.homedir(), value.slice(2));
  if (value.includes('\0') || !path.isAbsolute(value)) return null;
  return path.normalize(value);
}

async function startApplication({
  home = loginUrl,
  saveDirectory = defaultDirectory,
  profileBase = defaultProfileBase,
  browserArgs,
  fetchRequest,
} = {}) {
  const assets = new Map();
  await Promise.all(Object.entries(files).map(async ([route, [name, type]]) => {
    assets.set(route, { body: await readFile(path.join(__dirname, 'ui', name)), type });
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

  async function download(page, directory, result) {
    try {
      const items = Array.from(page.items.values());
      await mkdir(directory, { recursive: true });
      for (const item of items) {
        if (cancel.signal.aborted) break;
        try {
          await saveCourseware({
            cdp: browser.cdp,
            session: page.sessionId,
            item,
            directory,
            userAgent: browser.version.userAgent,
            fetchRequest,
            signal: cancel.signal,
          });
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

  const server = http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy',
      "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; "
      + "base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
    if (req.headers.host !== address?.host) return send(res, 403, { error: '访问被拒绝' });

    const route = req.url;
    if (req.method === 'GET' && assets.has(route)) {
      const { body, type } = assets.get(route);
      res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' });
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
        batch,
      });
    }

    if (req.method === 'POST' && route === '/api/quit') {
      res.once('finish', () => { void close(); });
      return send(res, 200, { closing: true });
    }
    if (req.method !== 'POST' || route !== '/api/download') {
      return send(res, 404, { error: '找不到请求的操作' });
    }

    let input;
    try {
      if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) throw new Error();
      input = await readInput(req);
    } catch {
      if (!res.destroyed) send(res, 400, { error: '下载请求格式无效' });
      return;
    }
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
  startApplication().then(async app => {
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
