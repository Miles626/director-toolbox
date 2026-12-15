import { createReadStream, existsSync } from "node:fs";
import { readFile, access, mkdir, realpath, stat, writeFile, unlink } from "node:fs/promises";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Store } from "./store.mjs";
import { applyDuplicatePolicy, MediaScanner } from "./scanner.mjs";
import { scoreMetadataAsset } from "./metadata-search.mjs";
import { AIEngine, SceneIndexer } from "./ai-engine.mjs";
import { buildFinalCutXml, finalCutExportFilename } from "./fcpxml.mjs";
import { resolveFinalCutItems as resolveClipItems } from "./final-cut-items.mjs";
import { readFinalCutContext } from "./final-cut-context.mjs";
import { FinalCutTransfer, checkFinalCutMedia, FINAL_CUT_EVENT } from "./final-cut-transfer.mjs";
import { LocalRetrieval } from './local-retrieval.mjs';
import { searchLocal } from './local-search.mjs';
import { APP_RELEASE } from './app-release.mjs';
import { visualLibraryProgress, shouldResumeVisualIndex } from './visual-index-state.mjs';
import {IndexRepair} from './index-repair.mjs';
import {applyMediaExclusions, searchableAsset, normalizedDirectory} from './media-exclusions.mjs';

export async function createMediaRuntime() {
const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA_ROOT = path.resolve(process.env.DIRECTOR_DATA_ROOT || path.join(homedir(), "Library", "Application Support", "DirectorToolbox"));
const CACHE_ROOT = path.resolve(process.env.DIRECTOR_CACHE_ROOT || path.join(DATA_ROOT, "DirectorMediaAssistant", "cache"));
const PORT = Number(process.env.DIRECTOR_PUBLIC_PORT || 4312);
const finalCutTransfer = new FinalCutTransfer({readContext: () => readFinalCutContext(APP_ROOT), exportDirectory: path.join(CACHE_ROOT, "final-cut")});
// On macOS, a background LaunchAgent can be allowed to use an existing folder
// on an external volume while recursive mkdir is still denied at the volume
// mount point. This happens most often after a system-disk migration or user
// account recreation. Avoid asking the OS to create an already existing path;
// only call mkdir when the cache directory is genuinely absent.
try {
  const cacheStat = await stat(CACHE_ROOT);
  if (!cacheStat.isDirectory()) throw new Error(`缓存路径不是文件夹：${CACHE_ROOT}`);
} catch (error) {
  if (error?.code !== "ENOENT") throw error;
  await mkdir(CACHE_ROOT, { recursive: true });
}
const store = new Store(CACHE_ROOT);
await store.init();
applyMediaExclusions(store.data);
applyDuplicatePolicy(store.data.assets);
for (const source of store.data.sources) {
  source.assetCount = store.data.assets.filter((asset) => asset.sourceId === source.id && searchableAsset(asset)).length;
}
await store.save();
const aiEngine = new AIEngine({ appRoot: APP_ROOT, cacheRoot: CACHE_ROOT, port: Number(process.env.DIRECTOR_ENGINE_PORT || 4313) });
const sceneIndexer = new SceneIndexer({ store, cacheRoot: CACHE_ROOT, engine: aiEngine });
const localRetrieval = new LocalRetrieval({ appRoot: APP_ROOT, dataRoot: DATA_ROOT, port: Number(process.env.DIRECTOR_RETRIEVAL_PORT || 4314) });
const evidenceScenes = new Map();
await localRetrieval.sync(store.data.assets);
const scanner = new MediaScanner({
  store,
  cacheRoot: CACHE_ROOT,
  onComplete: async ({ purgeAssetIds, indexAssetIds }) => {
    await localRetrieval.sync(store.data.assets);
    refreshScreenshotIndex();
    if (purgeAssetIds.length && aiEngine.localStatus().installed && aiEngine.localStatus().modelPresent) {
      try {
        await aiEngine.deleteAssets(purgeAssetIds);
      } catch (error) {
        console.warn("Unable to remove changed or stale vectors:", error.message);
      }
    }
    if (!indexAssetIds.length || !aiEngine.localStatus().installed || !aiEngine.localStatus().modelPresent) {
      return { visualQueued: 0 };
    }
    try {
      const queued = await sceneIndexer.enqueue(indexAssetIds);
      return { visualQueued: queued.added };
    } catch (error) {
      console.warn("Unable to enqueue refreshed assets:", error.message);
      return { visualQueued: 0 };
    }
  }
});
const indexRepair=new IndexRepair({store,indexer:sceneIndexer,retrieval:localRetrieval,scanner});

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
  ".m4v": "video/x-m4v",
  ".webm": "video/webm"
};

function sendJson(response, status, value) {
  const body = JSON.stringify(value);
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store"
  });
  response.end(body);
}

function errorJson(response, status, message) {
  sendJson(response, status, { error: message });
}

function selectDirectoryOnMac() {
  const script = `try
    set selectedFolder to choose folder with prompt "选择要加入导演工具箱 · 素材检索的文件夹"
    return POSIX path of selectedFolder
  on error number -128
    return "__DIRECTOR_MEDIA_CANCELLED__"
  end try`;
  return new Promise((resolve, reject) => {
    execFile("/usr/bin/osascript", ["-e", script], { encoding: "utf8", timeout: 120000 }, (error, stdout) => {
      if (error) return reject(error);
      const selectedPath = stdout.trim();
      resolve(selectedPath === "__DIRECTOR_MEDIA_CANCELLED__" ? null : selectedPath);
    });
  });
}

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 1024 * 1024) throw new Error("请求内容过大");
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function publicAsset(asset) {
  return {
    ...asset,
    path: asset.path,
    thumbnailUrl: asset.thumbnail ? `/api/assets/${asset.id}/thumbnail` : null,
    mediaUrl: `/api/assets/${asset.id}/media`,
    inBasket: store.data.basket.includes(asset.id)
  };
}

function publicScene(scene, similarity = null) {
  const asset = getAsset(scene.assetId);
  if (!searchableAsset(asset)) return null;
  return {
    ...scene,
    id: asset.id,
    sceneId: scene.id,
    assetId: asset.id,
    similarity,
    name: asset.name,
    path: asset.path,
    relativePath: asset.relativePath,
    extension: asset.extension,
    type: "video",
    size: asset.size,
    width: asset.width,
    height: asset.height,
    fps: asset.fps,
    codec: asset.codec,
    camera: asset.camera,
    modifiedAt: asset.modifiedAt,
    thumbnailUrl: scene.thumbnail ? `/api/scenes/${scene.id}/thumbnail` : asset.thumbnail ? `/api/assets/${asset.id}/thumbnail` : null,
    mediaUrl: `/api/assets/${asset.id}/media`,
    inBasket: store.data.basket.includes(asset.id)
  };
}

function getAsset(id) {
  return store.data.assets.find((asset) => asset.id === id && !asset.excluded);
}

function resolveFinalCutItems(body) {
  const now = Date.now();
  for (const [id, scene] of evidenceScenes) {
    const asset = getAsset(scene.assetId);
    if (scene.expiresAt < now || !asset || scene.originalModifiedAt !== asset.modifiedAt || scene.originalSize !== asset.size || scene.originalPath !== asset.path) evidenceScenes.delete(id);
  }
  return resolveClipItems(body, { ...store.data, scenes: [...store.data.scenes, ...evidenceScenes.values()] });
}

function makeFinalCutPayload(body) {
  const items = resolveFinalCutItems(body);
  const mode = body.mode === "project" ? "project" : "event";
  return {
    items,
    mode,
    filename: finalCutExportFilename(),
    xml: buildFinalCutXml({
      items,
      mode,
      query: body.query || "",
      eventName: FINAL_CUT_EVENT,
      projectName: body.projectName || "导演工具箱选片"
    })
  };
}

function getStats() {
  const allAssets = store.data.assets;
  const assets = allAssets.filter(searchableAsset);
  const visual = visualLibraryProgress(store.data);
  return {
    assetCount: assets.length,
    videoCount: assets.filter((asset) => asset.type === "video").length,
    imageCount: assets.filter((asset) => asset.type === "image").length,
    duration: assets.reduce((sum, asset) => sum + (asset.duration || 0), 0),
    totalSize: assets.reduce((sum, asset) => sum + (asset.size || 0), 0),
    duplicateCount: allAssets.filter(asset => asset.duplicateOf).length,
    excludedCount: allAssets.filter(asset => asset.excluded).length,
    sourceCount: store.data.sources.length,
    basketCount: store.data.basket.filter(id => getAsset(id)).length,
    sceneCount: (store.data.scenes || []).length,
    // Retained vectors include excluded assets; exclusion is reversible.
    vectorCount: allAssets.reduce((sum, asset) => sum + (asset.vectorCount || 0), 0),
    searchableVectorCount: assets.reduce((sum, asset) => sum + (asset.vectorCount || 0), 0),
    indexedVideoCount: assets.filter((asset) => asset.type === "video" && (asset.vectorCount || 0) > 0).length,
    readyVideoCount: visual.ready,
    pendingVideoCount: visual.remaining,
    searchProvider: store.data.settings.embeddingProvider
  };
}

async function sendFile(response, filePath, request, contentType = null, cacheControl = "private, max-age=3600") {
  const fileStat = await stat(filePath);
  const range = request.headers.range;
  const type = contentType || MIME[path.extname(filePath).toLowerCase()] || "application/octet-stream";
  if (range) {
    const match = /bytes=(\d*)-(\d*)/.exec(range);
    const start = match?.[1] ? Number(match[1]) : 0;
    const end = match?.[2] ? Math.min(Number(match[2]), fileStat.size - 1) : fileStat.size - 1;
    if (start > end || start >= fileStat.size) {
      response.writeHead(416, { "Content-Range": `bytes */${fileStat.size}` });
      return response.end();
    }
    response.writeHead(206, {
      "Content-Type": type,
      "Content-Length": end - start + 1,
      "Content-Range": `bytes ${start}-${end}/${fileStat.size}`,
      "Accept-Ranges": "bytes",
      "Cache-Control": cacheControl
    });
    return createReadStream(filePath, { start, end }).pipe(response);
  }
  response.writeHead(200, {
    "Content-Type": type,
    "Content-Length": fileStat.size,
    "Accept-Ranges": "bytes",
    "Cache-Control": cacheControl
  });
  createReadStream(filePath).pipe(response);
}

const screenshotDb = path.join(CACHE_ROOT, 'screenshot-frames-v1.sqlite3');
let indexWorker, pendingRefresh = false, closing = false;
function refreshScreenshotIndex(force = false) {
  if (closing || existsSync(screenshotDb+'.paused') || (!force && !existsSync(screenshotDb))) return;
  if (indexWorker) { pendingRefresh = true; return; }
  indexWorker = execFile(aiEngine.python, ['-B', path.join(APP_ROOT, 'engine/screenshot_index.py'),
    'build', '--db', screenshotDb, '--library', path.join(CACHE_ROOT, 'library.json')], error => {
    indexWorker = null;
    if (closing) return;
    if (error && error.code !== 75) console.warn('截图索引补建中断：', error.message);
    if (pendingRefresh || error?.code === 75) {
      pendingRefresh = false;
      setTimeout(refreshScreenshotIndex, 30000).unref();
    }
  });
}
function screenshotWorker(script, args, payload, response, timeout = 90000) {
  return new Promise((resolve, reject) => {
    const worker = execFile(aiEngine.python, ['-B', path.join(APP_ROOT, 'engine', script), ...args],
      {timeout, maxBuffer:4*1024*1024}, (error, stdout) => {
        response.off('close', stop);
        if (error) return reject(Error('原片画面对照未完成，请确认素材磁盘在线后重试'));
        try { resolve(JSON.parse(stdout)); } catch (error) { reject(error); }
      });
    const stop = () => worker.kill();
    response.once('close', stop);
    worker.stdin.on('error', reject);
    worker.stdin.end(JSON.stringify(payload));
  });
}

async function handleApi(request, response, url) {
  if(request.method==='GET'&&url.pathname==='/api/version')return sendJson(response,200,APP_RELEASE);
  if (url.pathname.startsWith('/api/retrieval') || url.pathname.startsWith('/api/search/') || url.pathname === '/api/exclusions') {
    const allowed = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
    if (!allowed.has(request.headers.host)) return errorJson(response, 403, '仅供本机使用');
    if (request.headers.origin && !allowed.has(new URL(request.headers.origin).host)) return errorJson(response, 403, '拒绝跨站请求');
  }
  if (url.pathname === '/api/exclusions' && ['POST','DELETE'].includes(request.method)) {
    const body = await readJson(request);
    await localRetrieval.health();
    const textJob = localRetrieval.localStatus().job;
    if (scanner.status().running || sceneIndexer.status().running || textJob?.running || textJob?.enabled && !textJob?.paused || indexRepair.checking || indexRepair.active.size)
      return errorJson(response,409,'请先暂停视觉索引与文字分析，等当前任务结束后再修改排除目录；原视频不会删除。');
    let directory = normalizedDirectory(body.path);
    if (request.method === 'POST') {
      directory = normalizedDirectory(await realpath(directory));
      if (!(await stat(directory)).isDirectory()) return errorJson(response,400,'该路径不是目录');
    }
    const previous = store.data.settings.excludedPaths || [];
    store.data.settings.excludedPaths = request.method === 'POST' ? [...new Set([...previous,directory])] : previous.filter(p => normalizedDirectory(p)!==directory);
    applyMediaExclusions(store.data);
    applyDuplicatePolicy(store.data.assets);
    for (const source of store.data.sources) source.assetCount = store.data.assets.filter(a=>a.sourceId===source.id&&searchableAsset(a)).length;
    evidenceScenes.clear();
    await store.save();
    await localRetrieval.sync(store.data.assets);
    return sendJson(response,200,{excludedPaths:store.data.settings.excludedPaths,excludedCount:store.data.assets.filter(a=>a.excluded).length});
  }
  if (request.method === 'GET' && url.pathname === '/api/retrieval/status') {
    await localRetrieval.start(); return sendJson(response, 200, await localRetrieval.health());
  }
  if(request.method==='GET' && url.pathname==='/api/index-failures')return sendJson(response,200,await indexRepair.list());
  if(request.method==='POST' && url.pathname==='/api/index-failures/check') {
    return sendJson(response,202,{job:await indexRepair.check()});
  }
  const repairMatch=url.pathname.match(/^\/api\/index-failures\/([a-zA-Z0-9_-]+)\/retry$/);
  if(request.method==='POST' && repairMatch) {
    try { return sendJson(response,200,await indexRepair.retry(repairMatch[1])); }
    catch(error){return errorJson(response,409,error.message);}
  }
  if (request.method === 'POST' && ['/api/retrieval/start', '/api/retrieval/pause'].includes(url.pathname)) {
    await localRetrieval.sync(store.data.assets);
    return sendJson(response, 200, await localRetrieval.request(`/jobs/${url.pathname.endsWith('/start') ? 'start' : 'pause'}`));
  }
  if (request.method === 'GET' && url.pathname === '/api/search/screenshot-ui.mjs') {
    const script = await readFile(new URL('../public/screenshot-search.mjs', import.meta.url));
    response.writeHead(200, {'Content-Type':'text/javascript; charset=utf-8', 'Cache-Control':'no-store'});
    return response.end(script);
  }
  if (request.method === 'GET' && url.pathname === '/api/search/screenshot-index') {
    const state = await screenshotWorker('screenshot_index.py', ['status','--db',screenshotDb], {}, response);
    state.total = store.data.assets.filter(a => a.type === 'video' && searchableAsset(a)).length;
    return sendJson(response, 200, state);
  }
  if (request.method === 'POST' && url.pathname === '/api/search/screenshot-index') {
    const {action} = await readJson(request);
    if (action === 'pause') await writeFile(screenshotDb+'.paused','');
    else if (action === 'start') {
      await unlink(screenshotDb+'.paused').catch(error => { if (error.code !== 'ENOENT') throw error; });
      refreshScreenshotIndex(true);
    } else return errorJson(response, 400, '未知索引操作');
    return sendJson(response, 202, {accepted:true});
  }
  if (request.method === 'POST' && url.pathname === '/api/search/screenshot') {
    const {image, mode} = await readJson(request);
    if (!['source', 'similar'].includes(mode) || typeof image !== 'string' || image.length > 950000)
      return errorJson(response, 400, '请添加截图并选择检索方式');
    let found;
    try { found = await aiEngine.request('/search-image', {image}); }
    catch (error) {
      if (mode !== 'source' || !existsSync(screenshotDb)) throw error;
      found = {results:[]};
    }
    const scenesById = new Map(store.data.scenes.map(scene => [scene.id, scene]));
    const first = [], remaining = [], counts = new Map(), seen = new Set();
    for (const hit of found.results) {
      const scene = scenesById.get(hit.scene_id);
      if (!scene || seen.has(scene.id)) continue;
      seen.add(scene.id);
      const row = publicScene(scene, hit.similarity);
      if (!row) continue;
      const count = counts.get(scene.assetId) || 0;
      if (first.length < 16 && count < (mode === 'source' ? 3 : 2)) {
        first.push(row);
        counts.set(scene.assetId, count + 1);
      } else if (mode === 'source') remaining.push(row);
      if (mode === 'similar' && first.length === 16) break;
    }
    if (mode === 'similar') return sendJson(response, 200, {scenes:first});

    let attempted = 0, unavailable = 0;
    async function verify(batch, detail = false) {
      const checks = await screenshotWorker('screenshot_search.py', [], {image, detail, scenes:batch.map(
        ({sceneId, path, startTime, endTime, size, modifiedAt}) => ({sceneId, path, startTime, endTime, size, modifiedAt}))}, response);
      attempted += batch.length;
      unavailable += batch.length - checks.results.length;
      const checked = new Map(checks.results.map(row => [row.sceneId, row]));
      return batch.filter(row => checked.get(row.sceneId)?.frameScore >= .78)
        .map(row => ({...row, ...checked.get(row.sceneId)}));
    }
    let matches = first.length ? await verify(first) : [];
    if (!matches.length && existsSync(screenshotDb) && !response.destroyed) {
      const assets = Object.fromEntries(store.data.assets.filter(searchableAsset)
        .map(a => [a.id, [a.size,a.modifiedMs]]));
      const hits = await screenshotWorker('screenshot_index.py', ['search', '--db', screenshotDb],
        {image, assets}, response, 180000);
      const filmIds = new Set(hits.map(hit => hit.assetId)), byFilm = new Map();
      for (const scene of store.data.scenes) {
        if (!filmIds.has(scene.assetId)) continue;
        if (!byFilm.has(scene.assetId)) byFilm.set(scene.assetId, []);
        byFilm.get(scene.assetId).push(scene);
      }
      const windows = [];
      for (const hit of hits) {
        const scene = byFilm.get(hit.assetId)?.find(s => s.startTime <= hit.time && s.endTime > hit.time);
        const asset = getAsset(hit.assetId);
        if (!searchableAsset(asset)) continue;
        const row = publicScene(scene || {assetId:asset.id, id:'frame-'+asset.id+'-'+hit.time}, null);
        windows.push({...row, sceneId:row.sceneId+'@'+hit.time,
          startTime:Math.max(0, hit.time-.75), endTime:Math.min(asset.duration, hit.time+.75)});
      }
      for (let i=0; i<windows.length && !matches.length && !response.destroyed; i+=16)
        matches = await verify(windows.slice(i,i+16), true);
    }
    for (let i=0; i<remaining.length && !matches.length && !response.destroyed; i+=16)
      matches = await verify(remaining.slice(i,i+16));
    matches.sort((a, b) => b.frameScore - a.frameScore);
    if (!response.destroyed) return sendJson(response, 200, {scenes:matches, attempted, unavailable,
      expanded:attempted > first.length});
  }
  if (request.method === 'GET' && url.pathname === '/api/search/local') {
    const query = (url.searchParams.get('q') || '').trim().slice(0, 1000);
    const mode = url.searchParams.get('mode') || 'hybrid';
    if (!query || !['visual', 'hybrid', 'dialogue', 'subtitle'].includes(mode)) return errorJson(response, 400, '请输入有效查询和模式');
    const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit')) || 100));
    return sendJson(response, 200, await searchLocal({ query, mode, precision: url.searchParams.get('precision') === '1', limit,
      data: store.data, aiEngine, localRetrieval, publicScene, evidenceScenes }));
  }
  if (request.method === "GET" && url.pathname === "/api/status") {
    await localRetrieval.health();
    return sendJson(response, 200, {
      app: {
        name: "导演工具箱",
        version: APP_RELEASE.version,
        build: APP_RELEASE.build,
        platform: process.platform,
        arch: process.arch,
        backgroundService: process.env.XPC_SERVICE_NAME === "com.directormedia.assistant"
      },
      stats: getStats(),
      scan: scanner.status(),
      ai: sceneIndexer.status(),
      retrieval: localRetrieval.localStatus(),
      ...store.publicState()
    });
  }

  if (request.method === "GET" && url.pathname === "/api/assets") {
    const query = (url.searchParams.get("q") || "").toLocaleLowerCase("zh-CN").trim();
    const type = url.searchParams.get("type") || "all";
    const basketOnly = url.searchParams.get("basket") === "true";
    const sort = url.searchParams.get("sort") || (query ? "relevance" : "recent");
    const limit = Math.min(Math.max(Number(url.searchParams.get("limit") || 100), 1), 500);
    let assets = store.data.assets
      .filter(searchableAsset)
      .filter((asset) => type === "all" || asset.type === type)
      .filter((asset) => !basketOnly || store.data.basket.includes(asset.id))
      .map((asset) => ({ asset, score: scoreMetadataAsset(asset, query) }))
      .filter((entry) => !query || entry.score > 0);
    if (sort === "name") assets.sort((a, b) => a.asset.name.localeCompare(b.asset.name, "zh-CN"));
    else if (sort === "duration") assets.sort((a, b) => (b.asset.duration || 0) - (a.asset.duration || 0));
    else if (sort === "relevance") assets.sort((a, b) => b.score - a.score || b.asset.modifiedMs - a.asset.modifiedMs);
    else assets.sort((a, b) => b.asset.modifiedMs - a.asset.modifiedMs);
    return sendJson(response, 200, {
      query,
      mode: store.data.settings.embeddingProvider,
      total: assets.length,
      assets: assets.slice(0, limit).map(({ asset }) => publicAsset(asset))
    });
  }

  const thumbnailMatch = url.pathname.match(/^\/api\/assets\/([^/]+)\/thumbnail$/);
  if (request.method === "GET" && thumbnailMatch) {
    const asset = getAsset(thumbnailMatch[1]);
    if (!asset?.thumbnail) return errorJson(response, 404, "缩略图不存在");
    return sendFile(response, path.join(CACHE_ROOT, "thumbnails", `${asset.id}.jpg`), request, "image/jpeg");
  }

  const mediaMatch = url.pathname.match(/^\/api\/assets\/([^/]+)\/media$/);
  if (request.method === "GET" && mediaMatch) {
    const asset = getAsset(mediaMatch[1]);
    if (!asset) return errorJson(response, 404, "素材不存在");
    return sendFile(response, asset.path, request);
  }

  const sceneThumbnailMatch = url.pathname.match(/^\/api\/scenes\/([^/]+)\/thumbnail$/);
  if (request.method === "GET" && sceneThumbnailMatch) {
    const scene = (store.data.scenes || []).find((item) => item.id === sceneThumbnailMatch[1]);
    if (!scene?.thumbnail) return errorJson(response, 404, "镜头缩略图不存在");
    return sendFile(response, path.join(CACHE_ROOT, "scene-thumbnails", `${scene.id}.jpg`), request, "image/jpeg");
  }

  if (request.method === "GET" && url.pathname === "/api/search/visual") {
    const query = (url.searchParams.get("q") || "").trim();
    if (!query) return errorJson(response, 400, "请输入视觉搜索内容");
    const limit = Math.min(Math.max(Number(url.searchParams.get("limit") || 60), 1), 200);
    const result = await aiEngine.search(query, limit);
    const scenesById = new Map((store.data.scenes || []).map((scene) => [scene.id, scene]));
    const scenes = result.results
      .map((match) => {
        const scene = scenesById.get(match.scene_id);
        return scene ? publicScene(scene, match.similarity) : null;
      })
      .filter(Boolean);
    return sendJson(response, 200, {
      query,
      mode: "wemm",
      dimension: result.dimension,
      device: result.device,
      total: scenes.length,
      scenes
    });
  }

  if (request.method === "POST" && url.pathname === "/api/final-cut/fcpxml") {
    const body = await readJson(request);
    const payload = makeFinalCutPayload(body);
    return sendJson(response, 200, {
      xml: payload.xml,
      filename: payload.filename,
      itemCount: payload.items.length,
      mode: payload.mode
    });
  }

  if (request.method === "POST" && ["/api/final-cut/prepare", "/api/final-cut/send", "/api/final-cut/destination", "/api/final-cut/selection"].includes(url.pathname)) {
    if (process.platform !== "darwin") return errorJson(response, 501, "Final Cut Pro 桥接目前仅支持 macOS");
    if (![`127.0.0.1:${PORT}`, `localhost:${PORT}`].includes(request.headers.host) || request.headers['sec-fetch-site'] === 'cross-site' || (request.headers.origin && ![`http://127.0.0.1:${PORT}`, `http://localhost:${PORT}`].includes(request.headers.origin))) return errorJson(response, 403, "只允许从本机导演工具箱发起发送");
    const body = await readJson(request);
    if (url.pathname.endsWith('/prepare')) {
      const items = resolveFinalCutItems(body);
      await checkFinalCutMedia(items);
      return sendJson(response, 200, await finalCutTransfer.prepare({items, query: body.query || ''}));
    }
    if (url.pathname.endsWith('/destination')) return sendJson(response, 200, await finalCutTransfer.remember(body));
    if (url.pathname.endsWith('/selection')) return sendJson(response, 200, await finalCutTransfer.selection(body));
    return sendJson(response, 200, await finalCutTransfer.send(body));
  }

  if (request.method === "POST" && url.pathname === "/api/system/select-directory") {
    if (process.platform !== "darwin") return errorJson(response, 501, "目录选择器目前仅支持 macOS");
    try {
      const selectedPath = await selectDirectoryOnMac();
      return sendJson(response, 200, selectedPath ? { path: selectedPath, cancelled: false } : { path: null, cancelled: true });
    } catch (error) {
      return errorJson(response, 500, `无法打开目录选择器：${error.message}`);
    }
  }

  if (request.method === "POST" && url.pathname === "/api/sources") {
    const body = await readJson(request);
    if (!body.path || typeof body.path !== "string") return errorJson(response, 400, "请输入素材文件夹路径");
    let resolved;
    try {
      resolved = await realpath(path.resolve(body.path));
      const sourceStat = await stat(resolved);
      if (!sourceStat.isDirectory()) return errorJson(response, 400, "该路径不是文件夹");
      await access(resolved);
    } catch {
      return errorJson(response, 400, "无法读取该文件夹，请检查路径和磁盘权限");
    }
    const duplicate = store.data.sources.find((source) => source.path === resolved);
    if (duplicate) return sendJson(response, 200, duplicate);
    const source = {
      id: createHash("sha1").update(resolved).digest("hex").slice(0, 12),
      name: body.name?.trim() || path.basename(resolved),
      path: resolved,
      enabled: true,
      addedAt: new Date().toISOString(),
      lastScannedAt: null,
      assetCount: 0
    };
    store.data.sources.push(source);
    await store.save();
    scanner.start(source.id);
    return sendJson(response, 201, source);
  }

  const sourceMatch = url.pathname.match(/^\/api\/sources\/([^/]+)$/);
  if (request.method === "DELETE" && sourceMatch) {
    const index = store.data.sources.findIndex((source) => source.id === sourceMatch[1]);
    if (index < 0) return errorJson(response, 404, "素材位置不存在");
    store.data.sources.splice(index, 1);
    const removedIds = new Set(store.data.assets.filter((asset) => asset.sourceId === sourceMatch[1]).map((asset) => asset.id));
    if (removedIds.size && aiEngine.localStatus().installed && aiEngine.localStatus().modelPresent) {
      try {
        await aiEngine.deleteAssets([...removedIds]);
      } catch (error) {
        console.warn("Unable to remove stale vectors:", error.message);
      }
    }
    store.data.assets = store.data.assets.filter((asset) => asset.sourceId !== sourceMatch[1]);
    applyDuplicatePolicy(store.data.assets);
    store.data.scenes = (store.data.scenes || []).filter((scene) => scene.sourceId !== sourceMatch[1]);
    store.data.basket = store.data.basket.filter((id) => !removedIds.has(id));
    for (const source of store.data.sources) {
      source.assetCount = store.data.assets.filter((asset) => asset.sourceId === source.id && searchableAsset(asset)).length;
    }
    if (!store.data.assets.some((asset) => (asset.vectorCount || 0) > 0)) {
      store.data.settings.embeddingProvider = "metadata";
    }
    await store.save();
    return sendJson(response, 200, { ok: true });
  }

  if (request.method === "POST" && url.pathname === "/api/scan") {
    const body = await readJson(request);
    const started = scanner.start(body.sourceId || null);
    return sendJson(response, started ? 202 : 409, { started, scan: scanner.status() });
  }

  if (request.method === "POST" && url.pathname === "/api/ai/index") {
    const body = await readJson(request);
    const assetIds = Array.isArray(body.assetIds) ? body.assetIds : null;
    const started = await sceneIndexer.start(assetIds);
    return sendJson(response, started ? 202 : 409, { started, ai: sceneIndexer.status() });
  }

  if (request.method === "POST" && url.pathname === "/api/ai/pause") {
    const body = await readJson(request);
    const paused = await sceneIndexer.pause({ reason: body.reason });
    return sendJson(response, paused ? 202 : 409, { paused, ai: sceneIndexer.status() });
  }

  if (request.method === "POST" && url.pathname === "/api/ai/load") {
    const result = await aiEngine.loadModel();
    return sendJson(response, 200, result);
  }

  const basketMatch = url.pathname.match(/^\/api\/basket\/([^/]+)$/);
  if ((request.method === "POST" || request.method === "DELETE") && basketMatch) {
    const id = basketMatch[1];
    if (!getAsset(id)) return errorJson(response, 404, "素材不存在");
    if (request.method === "POST" && !store.data.basket.includes(id)) store.data.basket.unshift(id);
    if (request.method === "DELETE") store.data.basket = store.data.basket.filter((assetId) => assetId !== id);
    await store.save();
    return sendJson(response, 200, { basket: store.data.basket });
  }

  const actionMatch = url.pathname.match(/^\/api\/assets\/([^/]+)\/(reveal|open)$/);
  if (request.method === "POST" && actionMatch) {
    const asset = getAsset(actionMatch[1]);
    if (!asset) return errorJson(response, 404, "素材不存在");
    if (process.platform !== "darwin") return errorJson(response, 501, "该操作目前仅支持 macOS");
    const args = actionMatch[2] === "reveal" ? ["-R", asset.path] : [asset.path];
    execFile("open", args, () => {});
    return sendJson(response, 200, { ok: true });
  }

  return errorJson(response, 404, "接口不存在");
}

return {
  handle: handleApi,
  canStop: () => !indexRepair.checking && !indexRepair.active.size && !scanner.status().running && !sceneIndexer.status().running && !localRetrieval.localStatus().job?.running,
  close: () => { closing = true; indexWorker?.kill(); aiEngine.stop(); localRetrieval.stop(); },
  ready: () => {
    refreshScreenshotIndex();
    if (existsSync(localRetrieval.python)) localRetrieval.start().catch(error => console.error('本地检索扩展启动失败：', error.message));
    if (shouldResumeVisualIndex(store.data)) setTimeout(() => sceneIndexer.resume().catch(error => console.error('自动续建失败：', error.message)), 500);
  }
};
}
