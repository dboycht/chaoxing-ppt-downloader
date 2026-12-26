const { isMetadataUrl, parseCourseware, trustedUrl } = require('../courseware.cjs');

const courseDomains = ['chaoxing.com', 'xuexitong.com', 'cldisk.com'];
const isCourseUrl = url => trustedUrl(url, courseDomains);
const attachOptions = type => ({
  autoAttach: true,
  flatten: true,
  waitForDebuggerOnStart: true,
  filter: [{ type }, { exclude: true }],
});

async function attachCapture(cdp) {
  const pages = new Map();
  const owners = new Map();
  let closed = false;
  let lastFocused;
  let refreshing;

  function changePage(page, url) {
    page.url = url;
    page.title = '';
    page.generation += 1;
    page.requests.clear();
    page.items.clear();
  }

  async function attachTarget({ sessionId, targetInfo }, parentSession) {
    if (!sessionId || owners.has(sessionId)) return;
    const isPage = targetInfo.type === 'page';
    const page = isPage ? {
      id: targetInfo.targetId,
      sessionId,
      url: targetInfo.url,
      title: '',
      generation: 0,
      items: new Map(),
      requests: new Map(),
      visible: false,
      ready: false,
    } : owners.get(parentSession);

    try {
      if (!page) return;
      owners.set(sessionId, page);
      if (isPage) pages.set(page.id, page);
      await cdp.send('Network.enable', {}, sessionId);
      if (isPage) await cdp.send('Page.enable', {}, sessionId);
      await cdp.send('Target.setAutoAttach', attachOptions('iframe'), sessionId);
    } catch {
      // Targets may close or swap processes before setup finishes.
    } finally {
      await cdp.send('Runtime.runIfWaitingForDebugger', {}, sessionId).catch(() => {});
      if (isPage) page.ready = true;
    }
  }

  function detachTarget(sessionId) {
    const page = owners.get(sessionId);
    owners.delete(sessionId);
    if (!page) return;
    if (sessionId === page.sessionId) {
      pages.delete(page.id);
      if (lastFocused === page.id) lastFocused = undefined;
      for (const [id, entry] of owners) {
        if (entry === page) owners.delete(id);
      }
      return;
    }
    for (const key of page.requests.keys()) {
      if (key.startsWith(sessionId + ':')) page.requests.delete(key);
    }
  }

  async function onEvent(method, params, sessionId) {
    if (closed) return;
    if (method === 'Target.attachedToTarget') {
      await attachTarget(params, sessionId);
      return;
    }
    if (method === 'Target.detachedFromTarget') {
      detachTarget(params.sessionId);
      return;
    }
    const page = owners.get(sessionId);
    if (!page) return;

    if (method === 'Page.frameNavigated' && sessionId === page.sessionId && !params.frame.parentId) {
      page.rootFrame = params.frame.id;
      changePage(page, params.frame.url);
      return;
    }
    if (method === 'Page.navigatedWithinDocument' && sessionId === page.sessionId
        && (!page.rootFrame || page.rootFrame === params.frameId)) {
      changePage(page, params.url);
      return;
    }

    if (!params.requestId) return;
    const key = sessionId + ':' + params.requestId;
    if (method === 'Network.responseReceived' && isCourseUrl(page.url)
        && params.response.status === 200 && isMetadataUrl(params.response.url)) {
      page.requests.set(key, page.generation);
      return;
    }
    if (method === 'Network.loadingFailed') page.requests.delete(key);
    if (method !== 'Network.loadingFinished' || !page.requests.has(key)) return;

    const generation = page.requests.get(key);
    page.requests.delete(key);
    try {
      const { body, base64Encoded } = await cdp.send('Network.getResponseBody',
        { requestId: params.requestId }, sessionId, 5_000);
      if (closed || owners.get(sessionId) !== page || page.generation !== generation) return;
      const item = parseCourseware(base64Encoded ? Buffer.from(body, 'base64').toString('utf8') : body);
      if (item) page.items.set(item.key, item);
    } catch {
      // Canceled, invalid or unrelated responses do not yield downloadable courseware.
    }
  }

  cdp.on('event', onEvent);
  try {
    await cdp.send('Target.setAutoAttach', attachOptions('page'));
  } catch (error) {
    cdp.off('event', onEvent);
    throw error;
  }

  const coursePages = () => Array.from(pages.values()).filter(page => isCourseUrl(page.url));

  function refresh() {
    refreshing ??= Promise.all(coursePages().map(async page => {
      const generation = page.generation;
      try {
        const { result } = await cdp.send('Runtime.evaluate', {
          expression: '({ title: document.title, focused: document.hasFocus(), visible: !document.hidden })',
          returnByValue: true,
        }, page.sessionId, 1_500);
        if (page.generation !== generation || !result.value) return;
        const { title, focused, visible } = result.value;
        page.title = String(title ?? '').slice(0, 180);
        page.visible = Boolean(visible);
        if (focused) lastFocused = page.id;
      } catch {
        // The page may navigate or close while inspecting its display state.
      }
    })).finally(() => { refreshing = undefined; });
    return refreshing;
  }

  return {
    pages,
    coursePages,
    activePage() {
      const candidates = coursePages();
      return candidates.find(page => page.visible && page.id === lastFocused)
        ?? candidates.findLast(page => page.visible)
        ?? candidates.find(page => page.id === lastFocused)
        ?? candidates.at(-1);
    },
    getPage(id) {
      const page = pages.get(id);
      return page && isCourseUrl(page.url) ? page : undefined;
    },
    refresh,
    close() {
      closed = true;
      cdp.off('event', onEvent);
    },
  };
}

module.exports = { attachCapture };
