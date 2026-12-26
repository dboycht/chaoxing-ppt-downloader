const path = require('node:path');
const { app, BrowserWindow, WebContentsView, dialog, ipcMain } = require('electron');
const { captureCourseware } = require('./capture.cjs');
const { trustedUrl, savePdf } = require('./courseware.cjs');

const home = 'https://passport2.chaoxing.com/login';
const site = url => trustedUrl(url, ['chaoxing.com', 'xuexitong.com', 'cldisk.com']);
const toolbarHeight = 120;
let active;

ipcMain.handle('action', async (event, action) => {
  const view = active;
  if (!view || event.senderFrame !== view.window.webContents.mainFrame) return;
  const { browser, window } = view;
  switch (action) {
    case 'home':
      await browser.loadURL(home).catch(() => {});
      return;
    case 'back':
      if (browser.navigationHistory.canGoBack()) browser.navigationHistory.goBack();
      return;
    case 'reload':
      browser.reload();
      return;
    case 'download':
      if (view.busy || !view.items?.size) return;
      break;
    default:
      return;
  }

  const batch = Array.from(view.items.values());
  view.busy = true;
  try {
    const { canceled, filePaths } = await dialog.showOpenDialog(window, {
      title: '选择 PDF 保存目录',
      defaultPath: app.getPath('downloads'),
      properties: ['openDirectory', 'createDirectory'],
    });
    if (canceled) return { canceled: true };

    const saved = [];
    const failed = [];
    const fetch = browser.session.fetch.bind(browser.session);
    for (const item of batch) {
      view.send('progress', `正在下载 ${saved.length + failed.length + 1}/${batch.length}`);
      try {
        saved.push(await savePdf(fetch, filePaths[0], item));
      } catch (error) {
        const readable = /^(HTTP \d+|PDF 内容|服务器返回)/.test(error.message);
        failed.push(item.name + ' — ' + (readable ? error.message : error.code || '下载失败'));
      }
    }
    if (!window.isDestroyed()) {
      await dialog.showMessageBox(window, {
        type: failed.length ? 'warning' : 'info',
        title: '下载结果',
        message: `已保存 ${saved.length} 份，失败 ${failed.length} 份`,
        detail: [filePaths[0], ...failed].join('\n'),
      });
    }
    return { saved: saved.length, failed: failed.length };
  } finally {
    view.busy = false;
  }
});

async function openWindow() {
  const window = new BrowserWindow({
    title: '学习通课件下载',
    width: 1180,
    height: 820,
    minWidth: 680,
    minHeight: 480,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), sandbox: true },
  });
  window.removeMenu();

  const page = new WebContentsView({
    webPreferences: { partition: 'chaoxing', sandbox: true },
  });
  const browser = page.webContents;
  const send = (channel, value) => {
    if (!window.isDestroyed()) window.webContents.send(channel, value);
  };
  const view = { window, browser, send, busy: false };
  active = view;
  window.contentView.addChildView(page);

  const resize = () => {
    const [width, height] = window.getContentSize();
    page.setBounds({ x: 0, y: toolbarHeight, width, height: height - toolbarHeight });
  };
  window.on('resize', resize);
  window.on('closed', () => {
    browser.close();
    active = undefined;
  });
  window.webContents.on('will-navigate', event => event.preventDefault());
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  browser.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  browser.session.setPermissionCheckHandler(() => false);
  for (const eventName of ['will-navigate', 'will-redirect']) {
    browser.on(eventName, details => {
      if (details.isMainFrame && !site(details.url)) details.preventDefault();
    });
  }
  browser.setWindowOpenHandler(({ url }) => {
    if (site(url)) setImmediate(() => {
      if (!browser.isDestroyed()) browser.loadURL(url).catch(() => {});
    });
    return { action: 'deny' };
  });
  browser.on('did-fail-load', (_event, code, _reason, _url, isMainFrame) => {
    if (isMainFrame && code !== -3) send('progress', '页面加载失败，请检查网络后刷新');
  });

  resize();
  await window.loadFile(path.join(__dirname, 'toolbar.html'));
  if (window.isDestroyed()) return;
  try {
    await browser.loadURL('about:blank');

    view.items = await captureCourseware(browser, count => send('count', count));
  } catch {
    send('count', null);
  }
  if (!browser.isDestroyed()) await browser.loadURL(home).catch(() => {});
}

app.whenReady().then(openWindow);
app.on('activate', () => {
  if (!active) void openWindow();
});
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
