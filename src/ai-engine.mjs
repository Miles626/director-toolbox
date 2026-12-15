import {searchableAsset} from './media-exclusions.mjs';
import { execFile } from "node:child_process";
import { createWriteStream, existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { requestLocalJson } from './local-http.mjs';
import { homedir } from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { promisify } from "node:util";
import { unfinishedVisualAssets, visualIndexIntent, visualLibraryProgress, shouldResumeVisualIndex } from './visual-index-state.mjs';
import {runtimePython} from './runtime-paths.mjs';

const DEFAULT_DATA_ROOT = path.join(homedir(), "Library", "Application Support", "DirectorToolbox");
const DEFAULT_MODEL_PATH = path.join(DEFAULT_DATA_ROOT, "WeMM-Embedding-2B");
const execFileAsync = promisify(execFile);

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function isoNow() {
  return new Date().toISOString();
}

export class AIEngine {
  constructor({ appRoot, cacheRoot, port = 4313 }) {
    this.appRoot = appRoot;
    this.cacheRoot = cacheRoot;
    this.port = port;
    this.baseUrl = `http://127.0.0.1:${port}`;
    this.python = runtimePython(appRoot);
    this.service = path.join(appRoot, "engine", "service.py");
    this.detector = path.join(appRoot, "engine", "detect_scenes.py");
    this.modelPath = process.env.DIRECTOR_MODEL_PATH || DEFAULT_MODEL_PATH;
    this.hfHome = process.env.HF_HOME || path.join(homedir(), ".cache", "huggingface");
    this.child = null;
    this.lastHealth = null;
    this.lastError = null;
    this.starting = null;
  }

  localStatus() {
    return {
      installed: existsSync(this.python),
      running: Boolean(this.child && !this.child.killed),
      modelPath: this.modelPath,
      modelPresent: existsSync(this.modelPath),
      dimension: 256,
      vectorCount: this.lastHealth?.vectorCount || 0,
      modelLoaded: this.lastHealth?.modelLoaded || false,
      device: this.lastHealth?.device || null,
      dtype: this.lastHealth?.dtype || null,
      error: this.lastError || this.lastHealth?.lastError || null,
      storage: this.lastHealth?.storage || null,
      performance: this.lastHealth?.performance || null
    };
  }

  async health({ start = false } = {}) {
    try {
      const response = await fetch(`${this.baseUrl}/health`, { signal: AbortSignal.timeout(5000) });
      const data = await response.json();
      if (data?.name !== "director-media-wemm-engine") throw new Error("端口被其他服务占用");
      this.lastHealth = data;
      this.lastError = null;
      return data;
    } catch (error) {
      if (!start) return null;
      await this.start();
      return this.lastHealth;
    }
  }

  async start() {
    if (this.starting) return this.starting;
    this.starting = this.#start();
    try {
      return await this.starting;
    } finally {
      this.starting = null;
    }
  }

  async #start() {
    // Reuse a healthy surviving sidecar; never remove another process's work.
    if (await this.health({ start: false })) return this.lastHealth;
    if (!existsSync(this.python)) throw new Error("AI 运行环境尚未安装，请先运行安装脚本");
    if (!existsSync(this.modelPath)) throw new Error(`WeMM 模型不存在：${this.modelPath}`);
    if (!this.child || this.child.killed) {
      await mkdir(this.cacheRoot, { recursive: true });
      const proxyPath = path.join(this.cacheRoot, "proxies");
      await mkdir(proxyPath, { recursive: true });
      const log = createWriteStream(path.join(this.cacheRoot, "engine.log"), { flags: "a" });
      const environment = {
        ...process.env,
        HF_HOME: this.hfHome,
        DIRECTOR_MODEL_PATH: this.modelPath,
        DIRECTOR_LANCE_PATH: path.join(this.cacheRoot, "lancedb"),
        DIRECTOR_PROXY_PATH: proxyPath,
        DIRECTOR_VECTOR_DIMENSION: "256",
        PYTORCH_ENABLE_MPS_FALLBACK: "1",
        FORCE_QWENVL_VIDEO_READER: "torchvision",
        HF_HUB_DISABLE_PROGRESS_BARS: "1",
        TRANSFORMERS_VERBOSITY: "error",
        TOKENIZERS_PARALLELISM: "false",
        PYTHONDONTWRITEBYTECODE: "1"
      };
      this.child = spawn(this.python, [this.service, "--port", String(this.port)], {
        cwd: this.appRoot,
        env: environment,
        stdio: ["ignore", "pipe", "pipe"]
      });
      this.child.stdout.pipe(log, { end: false });
      this.child.stderr.pipe(log, { end: false });
      const child = this.child;
      child.on("exit", (code) => {
        if (code && code !== 0) this.lastError = `AI 引擎退出 (${code})，请查看 engine.log`;
        if (this.child === child) this.child = null;
        log.end();
      });
    }

    for (let attempt = 0; attempt < 60; attempt += 1) {
      await delay(500);
      const health = await this.health({ start: false });
      if (health) return health;
      if (!this.child) break;
    }
    throw new Error(this.lastError || "AI 引擎启动超时");
  }

  async request(endpoint, body, { timeout = 30 * 60 * 1000 } = {}) {
    await this.health({ start: true });
    const data = await requestLocalJson(`${this.baseUrl}${endpoint}`, body, { timeout });
    await this.health({ start: false });
    return data;
  }

  async detect(asset) {
    if (!existsSync(this.python)) throw new Error("AI 运行环境尚未安装，请先运行安装脚本");
    const args = [
      this.detector,
      "--path", asset.path,
      "--asset-id", asset.id
    ];
    if (asset.duration) args.push("--duration", String(asset.duration));
    const { stdout } = await execFileAsync(this.python, args, {
      cwd: this.appRoot,
      timeout: 2 * 60 * 60 * 1000,
      maxBuffer: 8 * 1024 * 1024
    });
    return JSON.parse(stdout);
  }

  embedScenes(asset, scenes, { replaceAsset = false } = {}) {
    return this.request("/embed-scenes", {
      asset: { id: asset.id, sourceId: asset.sourceId, path: asset.path, size: asset.size, modifiedAt: asset.modifiedAt },
      scenes,
      replaceAsset,
      sourceFingerprint: createHash('sha256').update(`${asset.path}:${asset.size}:${asset.modifiedAt}`).digest('hex'),
      indexedAt: isoNow()
    }, { timeout: 24 * 60 * 60 * 1000 });
  }

  recoverScenes(asset) {
    return this.request('/index-receipts', {
      assetId: asset.id,
      sourceFingerprint: createHash('sha256').update(`${asset.path}:${asset.size}:${asset.modifiedAt}`).digest('hex')
    }, { timeout: 30_000 });
  }

  retainAssetScenes(assetId, sceneIds) {
    return this.request('/retain-asset-scenes', {assetId, sceneIds}, {timeout:60_000});
  }

  search(query, limit = 50) {
    return this.request("/search", { query, limit }, { timeout: 5 * 60 * 1000 });
  }

  deleteAssets(assetIds) {
    return this.request("/delete-assets", { assetIds }, { timeout: 60_000 });
  }

  loadModel() {
    return this.request("/load-model", {}, { timeout: 10 * 60 * 1000 });
  }

  stop() {
    if (this.child && !this.child.killed) this.child.kill("SIGTERM");
  }
}

export class SceneIndexer {
  constructor({ store, cacheRoot, engine, batchSize = 8 }) {
    this.store = store;
    this.cacheRoot = cacheRoot;
    this.engine = engine;
    this.batchSize = Math.max(1, Math.min(32, Number.isFinite(batchSize) ? Math.floor(batchSize) : 8));
    this.job = this.#emptyJob();
    this.pauseRequested = false;
    this.queue = [];
    this.attempted = new Set();
    this.fullLibraryRun = false;
  }

  #emptyJob() {
    return {
      running: false,
      phase: "idle",
      totalAssets: 0,
      completedAssets: 0,
      totalScenes: 0,
      embeddedScenes: 0,
      currentAssetId: null,
      currentAsset: "",
      currentSceneTotal: 0,
      currentSceneCompleted: 0,
      startedAt: null,
      finishedAt: null,
      error: null,
      errors: []
    };
  }

  status() {
    const persistedPaused = Boolean(this.store.data.settings.indexJobPaused);
    const error = this.job.error || this.store.data.settings.indexJobLastError || null;
    return {
      ...this.job,
      error,
      phase: !this.job.running ? (persistedPaused ? "paused" : error ? "error" : this.job.phase) : this.job.phase,
      paused: persistedPaused,
      pauseReason: this.store.data.settings.indexJobPauseReason || null,
      intent: visualIndexIntent(this.store.data.settings),
      library: visualLibraryProgress(this.store.data, this.queue, this.job.currentAssetId),
      engine: this.engine.localStatus()
    };
  }

  async resume() {
    if (!shouldResumeVisualIndex(this.store.data)) return false;
    return this.start();
  }

  async start(assetIds = null, { priorityIds = [] } = {}) {
    if (this.job.running) return false;
    // Older clients marked partially failed films as ready. Retry only their
    // incomplete scenes, without re-encoding any successful vectors.
    const requested = assetIds ? new Set(assetIds) : null;
    const videos = requested ? this.store.data.assets.filter(a => a.type === 'video' && searchableAsset(a) && requested.has(a.id)) : unfinishedVisualAssets(this.store.data);
    const priority = new Set(priorityIds);
    videos.sort((a, b) => Number(priority.has(b.id)) - Number(priority.has(a.id)));
    if (!videos.length) {
      if (this.store.data.settings.indexJobPaused) {
        this.store.data.settings.indexJobPaused = false;
        this.store.data.settings.indexJobPauseReason = null;
        this.store.data.settings.indexJobIntent = 'run';
        await this.store.save();
      }
      return false;
    }
    this.job = {
      ...this.#emptyJob(),
      running: true,
      phase: "starting",
      totalAssets: videos.length,
      startedAt: isoNow()
    };
    this.pauseRequested = false;
    this.attempted = new Set();
    this.fullLibraryRun = !requested;
    this.queue = [...videos];
    this.store.data.settings.indexJobActive = true;
    this.store.data.settings.indexJobPaused = false;
    this.store.data.settings.indexJobIntent = 'run';
    this.store.data.settings.indexJobPauseReason = null;
    this.store.data.settings.indexJobLastError = null;
    await this.store.save();
    queueMicrotask(() => this.run());
    return true;
  }

  async enqueue(assetIds) {
    const ids = new Set(assetIds || []);
    const videos = this.store.data.assets.filter((asset) =>
      ids.has(asset.id) && asset.type === "video" && searchableAsset(asset)
    );
    if (!videos.length) return { started: false, added: 0 };
    if (visualIndexIntent(this.store.data.settings) === 'pause' || this.store.data.settings.indexJobPauseReason === 'maintenance') {
      return { started: false, added: videos.length, paused: true };
    }
    if (!this.job.running) {
      // New files have priority, but must not replace the old library backlog.
      const started = await this.start(null, { priorityIds: videos.map(a => a.id) });
      return { started, added: started ? videos.length : 0 };
    }

    const priority = [];
    let added = 0;
    for (const asset of videos) {
      if (asset.id === this.job.currentAssetId) continue;
      const existingIndex = this.queue.findIndex((queued) => queued.id === asset.id);
      if (existingIndex >= 0) this.queue.splice(existingIndex, 1);
      else added += 1;
      priority.push(asset);
    }
    this.queue.unshift(...priority);
    if (added) {
      this.job.totalAssets += added;
      this.store.data.settings.indexJobActive = true;
      await this.store.save();
    }
    return { started: false, added };
  }

  async retryOne(id) {
    const asset=this.store.data.assets.find(a=>a.id===id && a.type==='video' && searchableAsset(a));
    if(!asset)throw Error('视频不存在');
    if(visualIndexIntent(this.store.data.settings)==='pause' || this.store.data.settings.indexJobPauseReason==='maintenance')return {paused:true};
    if(this.job.currentAssetId===id)return {running:true};
    if(!this.job.running)return {started:await this.start([id])};
    if(!this.queue.some(a=>a.id===id)){this.queue.unshift(asset);this.job.totalAssets++;}
    this.attempted.delete(id);
    return {queued:true};
  }

  async pause({ reason = 'user' } = {}) {
    reason = reason === 'maintenance' ? 'maintenance' : 'user';
    // A technical pause must never override an explicit user pause.
    if (reason === 'maintenance' && visualIndexIntent(this.store.data.settings) === 'pause') return true;
    this.pauseRequested = this.job.running;
    this.job.phase = this.job.running ? "pausing" : "paused";
    this.store.data.settings.indexJobActive = false;
    this.store.data.settings.indexJobPaused = true;
    this.store.data.settings.indexJobPauseReason = reason;
    this.store.data.settings.indexJobIntent = reason === 'user' ? 'pause' : 'run';
    await this.store.save();
    return true;
  }

  async #makeSceneThumbnail(asset, scene) {
    const output = path.join(this.cacheRoot, "scene-thumbnails", `${scene.id}.jpg`);
    await mkdir(path.dirname(output), { recursive: true });
    const midpoint = (scene.startTime + scene.endTime) / 2;
    await new Promise((resolve) => {
      execFile("ffmpeg", [
        "-hide_banner", "-loglevel", "error", "-y",
        "-ss", String(midpoint), "-i", asset.path,
        "-frames:v", "1", "-vf", "scale=640:-2,format=yuvj420p", "-color_range", "pc", "-q:v", "3", output
      ], { timeout: 45_000 }, (error) => resolve(!error));
    });
    return existsSync(output);
  }

  async run() {
    try {
      await this.engine.health({ start: true });
      while (true) {
        if (this.pauseRequested) break;
        if (!this.queue.length && this.fullLibraryRun) {
          const rest = unfinishedVisualAssets(this.store.data).filter(a => !this.attempted.has(a.id));
          this.queue.push(...rest);
          this.job.totalAssets += rest.length;
        }
        if (!this.queue.length) break;
        const asset = this.queue.shift();
        // A rescan can remove or replace assets while inference is running.
        if (!this.store.data.assets.some(a => a === asset && searchableAsset(a))) continue;
        this.attempted.add(asset.id);
        this.job.currentAssetId = asset.id;
        this.job.currentAsset = asset.name;
        this.job.currentSceneTotal = 0;
        this.job.currentSceneCompleted = 0;
        this.job.phase = "detecting";
        asset.aiStatus = "detecting";
        await this.store.save();

        try {
          const repair=asset.indexRepair;
          let scenes = repair?.scenes || (repair ? [] : this.store.data.scenes.filter((scene) => scene.assetId === asset.id));
          if (!scenes.length) {
            const detected = await this.engine.detect(asset);
            scenes = detected.scenes.map((scene) => ({
              ...scene,
              ...(repair ? {id:`${scene.id}-r${createHash('sha256').update(`${asset.size}:${asset.modifiedAt}`).digest('hex').slice(0,12)}`} : {}),
              sourceId: asset.sourceId,
              assetId: asset.id,
              thumbnail: false,
              embeddingStatus: "pending"
            }));
            if(repair)repair.scenes=scenes;
            else this.store.data.scenes = this.store.data.scenes.filter((scene) => scene.assetId !== asset.id);
            for (const scene of scenes) {
              scene.thumbnail = await this.#makeSceneThumbnail(asset, scene);
              if(!repair)this.store.data.scenes.push(scene);
            }
          }

          if (this.engine.recoverScenes) {
            const recovered = await this.engine.recoverScenes(asset);
            const committed = new Set(recovered.indexedSceneIds || []);
            for (const scene of scenes) {
              if (committed.has(scene.id)) scene.embeddingStatus = 'ready';
            }
          }
          const pendingScenes = scenes.filter((scene) => scene.embeddingStatus !== "ready");
          this.job.totalScenes += pendingScenes.length;
          this.job.currentSceneTotal = pendingScenes.length;
          asset.sceneCount = scenes.length;
          asset.aiStatus = "embedding";
          await this.store.save();

          this.job.phase = "embedding";
          let indexedForAsset = scenes.filter((scene) => scene.embeddingStatus === "ready").length;
          let replaceAsset = !repair && indexedForAsset === 0;
          for (let offset = 0; offset < pendingScenes.length; offset += this.batchSize) {
            if (this.pauseRequested) break;
            const batch = pendingScenes.slice(offset, offset + this.batchSize);
            const result = await this.engine.embedScenes(asset, batch, { replaceAsset });
            replaceAsset = false;
            const errors = new Map((result.errors || []).map((error) => [error.sceneId, error]));
            const indexedIds = new Set(result.indexedSceneIds || (result.indexed === batch.length - errors.size ? batch.filter(scene => !errors.has(scene.id)).map(scene => scene.id) : []));
            for (const scene of batch) {
              const failed = errors.get(scene.id);
              scene.embeddingStatus = indexedIds.has(scene.id) && !failed ? "ready" : "error";
              if (scene.embeddingStatus === "error") {
                this.job.errors.push({ asset: asset.name, ...(failed || { sceneId: scene.id, error: "引擎未确认此片段已写入" }) });
              } else {
                indexedForAsset += 1;
                this.job.embeddedScenes += 1;
                this.store.data.settings.embeddingProvider = "wemm";
              }
            }
            this.job.currentSceneCompleted += batch.length;
            if(!repair)asset.vectorCount = indexedForAsset;
            await this.store.save();
          }
          if (this.pauseRequested) {
            asset.aiStatus = "embedding";
            await this.store.save();
            break;
          }
          asset.aiStatus = indexedForAsset === scenes.length && scenes.length ? "ready" : "error";
          if (asset.aiStatus === 'ready') {
            if(repair) {
              await this.engine.retainAssetScenes(asset.id,scenes.map(s=>s.id));
              this.store.data.scenes=this.store.data.scenes.filter(s=>s.assetId!==asset.id).concat(scenes);
              delete asset.indexRepair;
            }
            delete asset.aiError;
          } else asset.aiError=this.job.errors.filter(e=>e.asset===asset.name).at(-1)?.error || '部分镜头未完成';
          if(!repair || asset.aiStatus==='ready')asset.vectorCount = indexedForAsset;
          asset.aiIndexedAt = isoNow();
        } catch (error) {
          asset.aiStatus = "error";
          asset.aiError = error.message;
          this.job.errors.push({ asset: asset.name, error: error.message });
        }
        this.job.completedAssets += 1;
        await this.store.save();
      }
    } catch (error) {
      this.job.error = error.message;
    } finally {
      this.job.running = false;
      this.job.phase = this.pauseRequested ? "paused" : this.job.error ? "error" : "complete";
      this.queue = [];
      this.job.currentAssetId = null;
      this.job.currentAsset = "";
      this.job.currentSceneTotal = 0;
      this.job.currentSceneCompleted = 0;
      this.job.finishedAt = isoNow();
      if (!this.pauseRequested) {
        this.store.data.settings.indexJobActive = false;
        this.store.data.settings.indexJobPaused = false;
        this.store.data.settings.indexJobPauseReason = null;
      }
      this.store.data.settings.indexJobLastError = this.job.error;
      await this.store.save();
    }
  }
}
