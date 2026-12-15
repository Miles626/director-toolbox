import { request } from 'node:http';

// Model work can legitimately take longer than fetch's header wait. Use an
// explicit whole-request deadline, including the response body, on loopback.
export function requestLocalJson(url, body, { timeout = 30 * 60 * 1000, maxBytes = 8 * 1024 * 1024 } = {}) {
  const target = new URL(url);
  if (target.protocol !== 'http:' || target.hostname !== '127.0.0.1') throw new Error('仅允许本机模型请求');
  return new Promise((resolve, reject) => {
    const data = Buffer.from(JSON.stringify(body));
    let timer;
    const req = request(target, { method: 'POST', agent: false, headers: {
      'Content-Type': 'application/json', 'Content-Length': data.length
    } }, response => {
      const chunks = []; let size = 0;
      response.on('data', chunk => {
        size += chunk.length;
        if (size > maxBytes) {
          const error = new Error('本机模型响应过大');
          clearTimeout(timer); reject(error); req.destroy(error);
        }
        else chunks.push(chunk);
      });
      response.on('error', error => { clearTimeout(timer); reject(error); req.destroy(); });
      response.on('end', () => {
        clearTimeout(timer);
        try {
          const result = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          if (response.statusCode < 200 || response.statusCode >= 300) {
            const error = new Error(result.error || `本机模型请求失败 (${response.statusCode})`);
            error.details = result; throw error;
          }
          resolve(result);
        } catch (error) { reject(error); }
      });
    });
    req.on('error', error => { clearTimeout(timer); reject(error); });
    timer = setTimeout(() => {
      const error = new Error(`本机模型任务超过 ${Math.round(timeout / 1000)} 秒`);
      reject(error); req.destroy(error);
    }, timeout);
    req.end(data);
  });
}
