const { setTimeout: delay } = require('node:timers/promises');
const { savePdf, trustedUrl } = require('../courseware.cjs');

const domains = ['chaoxing.com', 'cldisk.com', 'xuexitong.com'];
const redirectStatuses = new Set([301, 302, 303, 307, 308]);
const retryStatuses = new Set([408, 425, 429, 500, 502, 503, 504]);
const retryCodes = new Set([
  'ECONNRESET', 'ECONNREFUSED', 'EPIPE', 'ETIMEDOUT', 'EAI_AGAIN',
  'UND_ERR_SOCKET', 'UND_ERR_CONNECT_TIMEOUT', 'ERR_STREAM_PREMATURE_CLOSE',
]);
const diskErrors = {
  EACCES: '没有权限写入保存目录',
  EPERM: '没有权限写入保存目录',
  EROFS: '保存目录位于只读磁盘',
  ENOSPC: '保存目录所在磁盘空间不足',
  EDQUOT: '保存目录所在磁盘的配额已用完',
  ENOTDIR: '保存路径不是目录',
  ENOENT: '保存目录不存在',
};

class DownloadError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

function publicError(error, cancelled) {
  if (cancelled) return new Error('下载已取消');
  if (error instanceof DownloadError) return error;
  if (Object.hasOwn(diskErrors, error.code)) return new Error(diskErrors[error.code]);
  if (error.name === 'AbortError' || error.name === 'TimeoutError') return new Error('下载超时');
  if (error.message === '服务器返回的文件不是 PDF' || error.message === 'PDF 内容为空或不完整') {
    return new Error(error.message);
  }
  return new Error('无法完成下载，请检查网络和保存目录');
}

async function saveCourseware({ cdp, session, item, directory, userAgent, fetchRequest = fetch, signal }) {
  async function fetchPdf(url, options) {
    const transfer = signal ? AbortSignal.any([signal, options.signal]) : options.signal;
    let target = url;
    for (let hop = 0; hop <= 5; hop += 1) {
      transfer.throwIfAborted();
      if (!trustedUrl(target, domains)) throw new DownloadError('下载地址不在学习通允许的域名内');
      const { cookies = [] } = await cdp.send('Network.getCookies', { urls: [target] }, session, 5_000)
        .catch(() => ({}));
      const headers = { Accept: 'application/pdf,*/*;q=0.8' };
      if (userAgent) headers['User-Agent'] = userAgent;
      if (cookies.length) headers.Cookie = cookies.map(cookie => cookie.name + '=' + cookie.value).join('; ');

      transfer.throwIfAborted();
      const response = await fetchRequest(target, { headers, signal: transfer, redirect: 'manual' });
      if (response.ok && response.status !== 206 && response.body) return response;
      if (response.body) await response.body.cancel().catch(() => {});
      const location = response.headers.get('location');
      if (!redirectStatuses.has(response.status) || !location) {
        throw new DownloadError('服务器返回 HTTP ' + response.status, response.status);
      }
      try {
        target = new URL(location, target).href;
      } catch {
        throw new DownloadError('服务器返回了无效的下载地址');
      }
    }
    throw new DownloadError('PDF 重定向次数过多');
  }

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      return await savePdf(fetchPdf, directory, item);
    } catch (error) {
      if (signal?.aborted) throw publicError(error, true);
      const retryable = retryStatuses.has(error.status) || retryCodes.has(error.cause?.code ?? error.code)
        || error.name === 'TimeoutError' || error.name === 'AbortError';
      if (attempt === 3 || !retryable) throw publicError(error);
      try {
        await delay(400 * attempt, undefined, { signal });
      } catch (waitError) {
        throw publicError(waitError, signal?.aborted);
      }
    }
  }
}

module.exports = { saveCourseware };
