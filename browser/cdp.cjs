const { EventEmitter } = require('node:events');

class CdpConnection extends EventEmitter {
  #readable;
  #writable;
  #buffer = Buffer.alloc(0);
  #pending = new Map();
  #nextId = 0;
  #closed = false;

  constructor(readable, writable) {
    super();
    this.#readable = readable;
    this.#writable = writable;
    readable.on('data', chunk => this.#receive(chunk));
    readable.on('end', () => this.close());
    for (const stream of [readable, writable]) {
      stream.on('error', error => this.close(error));
      stream.on('close', () => this.close());
    }
  }

  #receive(chunk) {
    this.#buffer = Buffer.concat([this.#buffer, chunk]);
    let end;
    while (!this.#closed && (end = this.#buffer.indexOf(0)) !== -1) {
      const text = this.#buffer.toString('utf8', 0, end);
      this.#buffer = this.#buffer.subarray(end + 1);
      if (!text) continue;

      let message;
      try {
        message = JSON.parse(text);
      } catch (error) {
        this.close(error);
        return;
      }
      if (message.id !== undefined) {
        const request = this.#pending.get(message.id);
        if (!request) continue;
        clearTimeout(request.timer);
        this.#pending.delete(message.id);
        if (message.error) request.reject(new Error(message.error.message || 'Edge CDP error'));
        else request.resolve(message.result ?? {});
      } else if (message.method) {
        this.emit('event', message.method, message.params ?? {}, message.sessionId);
      }
    }
  }

  send(method, params = {}, sessionId, timeout = 10_000) {
    if (this.#closed) return Promise.reject(new Error('Edge CDP connection closed'));

    const id = ++this.#nextId;
    const message = JSON.stringify({ id, method, params, sessionId });
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(new Error('Edge CDP request timed out: ' + method));
      }, timeout);
      this.#pending.set(id, { resolve, reject, timer });
      this.#writable.write(message + '\0', error => {
        if (error) this.close(error);
      });
    });
  }

  close(error = new Error('Edge CDP connection closed')) {
    if (this.#closed) return;
    this.#closed = true;
    for (const { reject, timer } of this.#pending.values()) {
      clearTimeout(timer);
      reject(error);
    }
    this.#pending.clear();
    this.#readable.destroy();
    this.#writable.destroy();
    this.emit('close');
  }
}

module.exports = { CdpConnection };
