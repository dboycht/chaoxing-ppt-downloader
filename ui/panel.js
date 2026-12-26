'use strict';

const key = window.location.hash.slice(1);
const form = document.querySelector('#download-form');
const page = document.querySelector('#page');
const directory = document.querySelector('#directory');
const download = document.querySelector('#download');
const quit = document.querySelector('#quit');
const count = document.querySelector('#count');
const list = document.querySelector('#item-list');
const empty = document.querySelector('#empty-state');
const progress = document.querySelector('#progress');
const status = document.querySelector('#status');
const errors = document.querySelector('#download-errors');
const actions = document.querySelectorAll('[data-action]');
const recent = document.querySelector('#recent');
const recentName = document.querySelector('#recent-name');
const about = document.querySelector('#about-dialog');
const aboutVersion = document.querySelector('#about-version');
const revealButton = document.querySelector('#reveal-latest');

let latest;
let selectedPageId = '';
let pagesKey;
let itemsKey;
let errorsKey;
let pending = false;
let closing = false;
let revision = 0;
let connectionError = '';
let actionError = '';
let actionMessage = '';

async function api(route, body) {
  const headers = { 'X-Courseware-Key': key };
  const options = { headers, cache: 'no-store' };
  if (body?.action !== 'choose-directory') options.signal = AbortSignal.timeout(7_000);
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    options.method = 'POST';
    options.body = JSON.stringify(body);
  }
  const response = await fetch(route, options);
  if (response.status === 204) return;
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || '操作失败，请重试。');
  return payload;
}

function setText(element, text) {
  if (element.textContent !== text) element.textContent = text;
}

function updatePages(pages, active) {
  const autoLabel = active ? '跟随当前页 · ' + active.title : '跟随当前页';
  const entries = [
    { id: '', title: autoLabel },
    ...pages.map(item => ({ id: item.id, title: item.title })),
  ];
  const signature = JSON.stringify(entries);
  if (signature !== pagesKey) {
    pagesKey = signature;
    const options = entries.map(item => new Option(item.title, item.id));
    page.replaceChildren(...options);
  }
  if (page.value !== selectedPageId) page.value = selectedPageId;
  page.disabled = pages.length < 2;
}

function updateList(items) {
  const names = items.map(item => item.name);
  const signature = JSON.stringify(names);
  if (signature !== itemsKey) {
    itemsKey = signature;
    list.replaceChildren(...names.map(name => {
      const item = document.createElement('li');
      item.textContent = name;
      return item;
    }));
  }
  list.hidden = !names.length;
  empty.hidden = Boolean(names.length);
  setText(count, names.length + ' 份');
}

function render() {
  const pages = latest?.pages ?? [];
  const active = pages.find(item => item.id === latest?.activePageId);
  const selected = pages.find(item => item.id === selectedPageId);
  if (!selected) selectedPageId = '';
  const current = selected ?? active;
  updatePages(pages, active);
  updateList(current?.items ?? []);
  setText(empty, current ? '这一页暂未识别到 PPT。' : '在 Edge 登录学习通并打开课程章节。');

  const batch = latest?.batch;
  const busy = Boolean(batch?.busy || pending);
  const disabled = Boolean(busy || closing || connectionError || !latest);
  download.disabled = Boolean(disabled || !current?.items.length || !directory.value.trim());
  quit.disabled = disabled;
  directory.disabled = pending || closing;
  const available = {
    'focus-page': current,
    'reload-page': current,
    'choose-directory': true,
    'open-directory': directory.value.trim(),
    'copy-directory': directory.value.trim(),
    'open-latest': latest?.lastSaved,
    'reveal-latest': latest?.lastSaved,
  };
  for (const button of actions) button.disabled = disabled || !available[button.dataset.action];
  recent.hidden = !latest?.lastSaved;
  setText(recentName, latest?.lastSaved?.name ?? '');
  const isWindows = latest?.platform === 'win32';
  setText(aboutVersion, latest?.version
    ? (isWindows ? 'Windows 轻量版 ' : 'macOS 轻量版 ') + latest.version
    : (isWindows ? 'Windows 轻量版' : 'macOS 轻量版'));
  if (revealButton) setText(revealButton, isWindows ? '在资源管理器中显示' : '在 Finder 中显示');
  progress.hidden = !batch?.busy;
  if (batch?.busy) {
    progress.max = Math.max(batch.total, 1);
    progress.value = batch.completed;
  }
  const message = closing ? '正在退出…'
    : connectionError || actionError || (pending ? '正在处理…'
      : batch?.busy ? `已处理 ${batch.completed} / ${batch.total} 份`
        : actionMessage || (batch ? `已保存 ${batch.saved} 份，失败 ${batch.failed} 份。`
          : latest ? '' : '正在连接下载工具…'));
  setText(status, message);
  status.toggleAttribute('data-error', Boolean(connectionError || actionError));

  const details = batch?.errors ?? [];
  const signature = JSON.stringify(details);
  if (signature !== errorsKey) {
    errorsKey = signature;
    errors.replaceChildren(...details.map(detail => {
      const item = document.createElement('li');
      item.textContent = detail;
      return item;
    }));
  }
  errors.hidden = !details.length;
}

async function poll() {
  if (closing) {
    setTimeout(poll, 700);
    return;
  }
  const requestedRevision = revision;
  try {
    const next = await api('/api/state');
    if (requestedRevision === revision && !pending) {
      if (!latest && !directory.value) directory.value = next.defaultDirectory;
      latest = next;
      connectionError = '';
    }
  } catch {
    if (requestedRevision === revision && !pending) connectionError = '暂时无法连接下载工具。';
  }
  render();
  setTimeout(poll, 700);
}

page.addEventListener('change', () => {
  selectedPageId = page.value;
  actionError = '';
  actionMessage = '';
  render();
});

directory.addEventListener('input', () => {
  actionError = '';
  actionMessage = '';
  render();
});

function messageForAction(action) {
  const isWindows = latest?.platform === 'win32';
  const actionMessages = {
    'focus-page': '已切回课程页。',
    'reload-page': '已请求刷新课程页，正在重新识别课件。',
    'choose-directory': '已更新保存目录。',
    'open-directory': isWindows ? '已在资源管理器中打开保存目录。' : '已在 Finder 中打开保存目录。',
    'copy-directory': '已复制保存路径。',
    'open-latest': '已打开最近下载的 PDF。',
    'reveal-latest': isWindows ? '已在资源管理器中显示最近下载的 PDF。' : '已在 Finder 中显示最近下载的 PDF。',
  };
  return actionMessages[action] ?? '';
}

for (const button of actions) {
  button.addEventListener('click', async () => {
    if (button.disabled) return;
    const { action } = button.dataset;
    const input = {
      action,
      directory: directory.value.trim(),
      pageId: selectedPageId || latest.activePageId,
    };
    pending = true;
    revision += 1;
    actionError = '';
    actionMessage = '';
    render();
    try {
      if (action === 'copy-directory') {
        await navigator.clipboard.writeText(input.directory);
      } else {
        const result = await api('/api/action', input);
        if (action === 'choose-directory') {
          if (!result.directory) return;
          directory.value = result.directory;
        }
      }
      actionMessage = messageForAction(action);
    } catch (error) {
      actionError = action === 'copy-directory' ? '无法访问剪贴板，请手动复制路径。' : error.message;
    } finally {
      pending = false;
      revision += 1;
      render();
    }
  });
}

document.querySelector('#about').addEventListener('click', () => about.showModal());
document.querySelector('#about-close').addEventListener('click', () => about.close());

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (download.disabled) return;
  pending = true;
  revision += 1;
  actionError = '';
  actionMessage = '';
  render();
  try {
    const result = await api('/api/download', {
      pageId: selectedPageId || latest.activePageId,
      directory: directory.value.trim(),
    });
    latest.batch = result.batch;
  } catch (error) {
    actionError = error.message;
  } finally {
    pending = false;
    revision += 1;
    render();
  }
});

quit.addEventListener('click', async () => {
  if (quit.disabled) return;
  closing = true;
  revision += 1;
  actionError = '';
  render();
  try {
    await api('/api/quit', {});
  } catch (error) {
    closing = false;
    actionError = error.message;
    render();
  }
});

if (key) {
  void poll();
} else {
  connectionError = '请从启动器打开下载面板。';
  render();
}
