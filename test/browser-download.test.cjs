const assert = require('node:assert/strict');
const { mkdir, mkdtemp, readFile, rm } = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const { saveCourseware } = require('../browser/download.cjs');

const item = { name: 'fixture.pdf', url: 'https://files.cldisk.com/fixture.pdf' };

test('uses the selected tab and refreshes cookies for a trusted redirect', async () => {
  const scratch = path.join(__dirname, '..', '.tmp');
  await mkdir(scratch, { recursive: true });
  const directory = await mkdtemp(path.join(scratch, 'redirect-'));
  const redirect = 'https://files.xuexitong.com/fixture.pdf';
  const queried = [];
  const fetched = [];
  const pdf = '%PDF-1.7\nfixture\n%%EOF';
  const cdp = {
    async send(method, { urls }, session) {
      assert.equal(method, 'Network.getCookies');
      assert.equal(session, 'selected-tab');
      queried.push(...urls);
      return urls[0] === item.url ? { cookies: [{ name: 'fixture', value: 'origin' }] } : { cookies: [] };
    },
  };
  const fetchRequest = async (url, { headers, redirect: mode }) => {
    assert.equal(mode, 'manual');
    fetched.push([url, headers.Cookie]);
    if (url === item.url) return Response.redirect(redirect);
    return new Response(pdf);
  };

  try {
    const name = await saveCourseware({ cdp, session: 'selected-tab', item, directory, fetchRequest });
    assert.deepEqual(queried, [item.url, redirect]);
    assert.deepEqual(fetched, [[item.url, 'fixture=origin'], [redirect, undefined]]);
    assert.equal(await readFile(path.join(directory, name), 'utf8'), pdf);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('blocks an untrusted redirect before looking up cookies or sending the request', async () => {
  const cdp = {
    async send(_method, { urls }) {
      assert.deepEqual(urls, [item.url]);
      return { cookies: [] };
    },
  };
  const fetchRequest = async url => {
    assert.equal(url, item.url);
    return Response.redirect('https://cldisk.com.example.test/fixture.pdf?token=synthetic');
  };
  await assert.rejects(saveCourseware({ cdp, item, fetchRequest }), {
    message: '下载地址不在学习通允许的域名内',
  });
});
