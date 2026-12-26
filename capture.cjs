const { isMetadataUrl, parseCourseware } = require('./courseware.cjs');

async function captureCourseware(contents, onChange) {
  const client = contents.debugger;
  const items = new Map();
  const requests = new Map();
  let generation = 0;

  function reset() {
    generation += 1;
    requests.clear();
    items.clear();
    onChange(items.size);
  }

  contents.on('did-start-navigation', (details) => {
    if (details.isMainFrame) reset();
  });
  client.on('detach', () => {
    reset();
    onChange(null);
  });

  const attach = {
    autoAttach: true, flatten: true, waitForDebuggerOnStart: true,
    filter: [{ type: 'iframe', exclude: false }, { exclude: true }],
  };

  client.on('message', async (_event, method, params, sessionId) => {
    if (method === 'Target.attachedToTarget') {
      const child = params.sessionId;
      try {
        await client.sendCommand('Network.enable', {}, child);
        await client.sendCommand('Target.setAutoAttach', attach, child);
      } catch {
        // The frame can disappear while Chromium is attaching to it.
      } finally {
        await client.sendCommand('Runtime.runIfWaitingForDebugger', {}, child).catch(() => {});
      }
      return;
    }

    if (!params.requestId) return;
    const key = (sessionId ?? '') + ':' + params.requestId;
    if (method === 'Network.responseReceived' && params.response.status === 200
        && isMetadataUrl(params.response.url)) {
      requests.set(key, generation);
    }
    if (method === 'Network.loadingFailed') requests.delete(key);
    if (method !== 'Network.loadingFinished' || !requests.has(key)) return;
    const requestGeneration = requests.get(key);
    requests.delete(key);

    try {
      const { body, base64Encoded } = await client.sendCommand(
        'Network.getResponseBody', { requestId: params.requestId }, sessionId || undefined,
      );
      if (requestGeneration !== generation) return;
      const item = parseCourseware(base64Encoded ? Buffer.from(body, 'base64').toString('utf8') : body);
      if (item) {
        items.set(item.key, item);
        onChange(items.size);
      }
    } catch {
      // A canceled request or a non-JSON response is not a courseware record.
    }
  });

  client.attach('1.3');
  await client.sendCommand('Network.enable');
  await client.sendCommand('Target.setAutoAttach', attach);
  return items;
}

module.exports = { captureCourseware };
