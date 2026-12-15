import { spawn } from 'node:child_process';
import { createWriteStream, existsSync } from 'node:fs';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { requestLocalJson } from './local-http.mjs';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export class LocalRetrieval {
  constructor({ appRoot, dataRoot = path.join(homedir(), 'Library/Application Support/DirectorToolbox'), port = 4314 }) {
    this.appRoot = appRoot; this.root = path.join(dataRoot, 'Retrieval');
    this.python = path.join(this.root, '.venv/bin/python');
    this.url = `http://127.0.0.1:${port}`; this.port = port;
    this.child = null; this.starting = null; this.last = null; this.error = null;
  }
  async sync(assets) {
    await mkdir(this.root, { recursive: true });
    // Disabled assets remain in the catalogue so excluding a folder never
    // looks like deleting its original or invalidates existing text evidence.
    const catalogue = { assets: assets.filter(a => a.type === 'video').map(a => ({
      id: a.id, name: a.name, path: a.path, size: a.size, mtimeMs: Date.parse(a.modifiedAt), duration: a.duration || 0,
      excluded: Boolean(a.excluded || a.duplicateOf),
      fingerprint: createHash('sha256').update(`${a.path}:${a.size}:${a.modifiedAt}`).digest('hex'), repair: Boolean(a.indexRepair)
    })) };
    const file = path.join(this.root, 'catalogue.json');
    this.syncChain=(this.syncChain||Promise.resolve()).catch(()=>{}).then(async()=>{
      await writeFile(`${file}.tmp`, JSON.stringify(catalogue)); await rename(`${file}.tmp`, file);
    });
    await this.syncChain;
  }
  localStatus() { return this.last || { installed: existsSync(this.python), offline: true, error: this.error, job: { running: false }, models: {} }; }
  async health() {
    try {
      const r = await fetch(`${this.url}/health`, { signal: AbortSignal.timeout(3000) });
      const d = await r.json();
      if (!r.ok || d.name !== 'director-local-retrieval') throw new Error('本地检索端口状态异常');
      this.last = d; this.error = null; return d;
    } catch (e) { this.error = e.message; return null; }
  }
  async start() {
    if (await this.health()) return;
    if (this.starting) return this.starting;
    this.starting = (async () => {
      if (!existsSync(this.python)) throw new Error('本地检索扩展未安装');
      if (!this.child || this.child.killed) {
        const log = createWriteStream(path.join(this.root, 'retrieval.log'), { flags: 'a' });
        const child = spawn(this.python, [path.join(this.appRoot, 'engine/retrieval_service.py'), '--port', String(this.port)], {
          cwd: this.appRoot, env: { ...process.env, HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1', DO_NOT_TRACK: '1', PYTHONDONTWRITEBYTECODE:'1' }, stdio: ['ignore', 'pipe', 'pipe']
        });
        this.child = child; child.stdout.pipe(log, { end: false }); child.stderr.pipe(log, { end: false });
        child.on('error', e => { this.error = e.message; });
        child.on('exit', () => { if (this.child === child) this.child = null; log.end(); });
      }
      for (let i = 0; i < 40; i++) { await sleep(250); if (await this.health()) return; if (!this.child) break; }
      throw new Error(this.error || '本地检索引擎启动超时');
    })();
    try { await this.starting; } finally { this.starting = null; }
  }
  async request(endpoint, body = {}, timeout = 15000) {
    await this.start();
    return requestLocalJson(`${this.url}${endpoint}`, body, { timeout });
  }
  stop() { this.child?.kill('SIGTERM'); }
}

export function fuseResults(lists, limit = 100) {
  const merged = new Map();
  for (const { rows, weight = 1 } of lists) rows.forEach((row, index) => {
    const key = row.sceneId || `file-${row.assetId}`;
    const entry = merged.get(key) || { ...row, fusionScore: 0, matchKinds: [] };
    entry.fusionScore += weight / (60 + index + 1);
    entry.matchKinds = [...new Set([...entry.matchKinds, row.matchKind || 'visual'])];
    merged.set(key, entry);
  });
  return [...merged.values()].sort((a, b) => b.fusionScore - a.fusionScore).slice(0, limit);
}
