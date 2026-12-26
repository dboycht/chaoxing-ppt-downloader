const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { link, rm } = require('node:fs/promises');
const { createWriteStream } = require('node:fs');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');

function trustedHost(host, domain) {
  return host === domain || host.endsWith('.' + domain);
}

function trustedUrl(value, domains) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password
      && !url.port && domains.some(domain => trustedHost(url.hostname, domain));
  } catch {
    return false;
  }
}

function isMetadataUrl(value) {
  return trustedUrl(value, ['chaoxing.com', 'cldisk.com', 'xuexitong.com'])
    && new URL(value).searchParams.get('flag') === 'normal';
}

function parseCourseware(body) {
  const { filename, pdf, status } = JSON.parse(body) ?? {};
  if ((status && status !== 'success') || typeof filename !== 'string'
      || !/\.(pptx?|ppsx?)$/i.test(filename.trim())
      || typeof pdf !== 'string'
      || !trustedUrl(pdf, ['cldisk.com', 'chaoxing.com', 'xuexitong.com'])) {
    return null;
  }

  const url = new URL(pdf);
  url.hash = '';
  const clean = filename.trim().replace(/\.[^.]+$/, '')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/^[. ]+|[. ]+$/g, '');
  const stem = Array.from(clean || 'courseware').slice(0, 60).join('');
  const reserved = /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(stem);
  return {
    key: url.origin + url.pathname,
    url: url.href,
    name: (reserved ? '_' + stem : stem) + '.pdf',
  };
}

async function* pdfBytes(body) {
  let prefix = Buffer.alloc(0);
  let verified = false;
  for await (const chunk of body) {
    if (verified) {
      yield chunk;
      continue;
    }
    prefix = Buffer.concat([prefix, chunk]);
    if (prefix.length >= 5) {
      if (prefix.subarray(0, 5).toString('ascii') !== '%PDF-') {
        throw new Error('服务器返回的文件不是 PDF');
      }
      verified = true;
      yield prefix;
    }
  }
  if (!verified) throw new Error('PDF 内容为空或不完整');
}

async function savePdf(fetch, directory, item) {
  const signal = AbortSignal.timeout(120_000);
  const response = await fetch(item.url, {
    signal, credentials: 'include', redirect: 'error',
  });
  if (!response.ok || !response.body) throw new Error('HTTP ' + response.status);
  const temporary = path.join(directory, '.' + randomUUID() + '.part');
  try {
    await pipeline(Readable.from(pdfBytes(response.body)),
      createWriteStream(temporary, { flags: 'wx' }), { signal });
    const stem = item.name.slice(0, -4);
    for (let index = 1; ; index += 1) {
      const name = index === 1 ? item.name : `${stem} (${index}).pdf`;
      try {
        await link(temporary, path.join(directory, name));
        return name;
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
      }
    }
  } finally {
    await rm(temporary, { force: true });
  }
}

module.exports = { trustedUrl, isMetadataUrl, parseCourseware, savePdf };
