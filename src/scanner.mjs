import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdir, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import {applyMediaExclusions, isExcludedPath, searchableAsset} from './media-exclusions.mjs';

const execFileAsync = promisify(execFile);
const VIDEO_EXTENSIONS = new Set([
  ".mp4", ".mov", ".m4v", ".mkv", ".avi", ".webm", ".mts", ".m2ts", ".mpg", ".mpeg", ".wmv", ".flv"
]);
const IMAGE_EXTENSIONS = new Set([
  ".jpg", ".jpeg", ".png", ".webp", ".tif", ".tiff", ".heic", ".heif", ".bmp", ".gif", ".avif"
]);
const SKIP_DIRECTORIES = new Set([
  ".git", ".svn", ".Trash", "node_modules", ".director-media-cache", "System Volume Information"
]);

export function normalizeDuplicateTitle(asset) {
  return path.basename(asset.name, asset.extension || path.extname(asset.name))
    .normalize("NFKC")
    .toLocaleLowerCase("zh-CN")
    .replace(/\s*(?:副本|拷贝|复制|copy)(?:\s*\d+)?\s*$/giu, "")
    .replace(/[\s_-]*(?:\(\d+\)|（\d+）|\[\d+\]|【\d+】)\s*$/u, "")
    .replace(/[\s_\-—–·|｜:：,，.。!！?？"“”‘’]+/gu, "");
}

function sameDuration(left, right) {
  if (!Number.isFinite(left.duration) || !Number.isFinite(right.duration)) return false;
  return Math.abs(left.duration - right.duration) <= Math.max(2, Math.min(left.duration, right.duration) * 0.01);
}

function compareQuality(left, right) {
  const leftPixels = (left.width || 0) * (left.height || 0);
  const rightPixels = (right.width || 0) * (right.height || 0);
  if (rightPixels !== leftPixels) return rightPixels - leftPixels;
  if ((right.size || 0) !== (left.size || 0)) return (right.size || 0) - (left.size || 0);
  return left.path.localeCompare(right.path, "zh-CN");
}

export function applyDuplicatePolicy(assets) {
  for (const asset of assets) {
    delete asset.duplicateOf;
    delete asset.duplicateReason;
    delete asset.duplicateCount;
  }

  const byTitle = new Map();
  for (const asset of assets) {
    if (asset.type !== "video" || asset.excluded) continue;
    const title = normalizeDuplicateTitle(asset);
    if (title.length < 4) continue;
    const group = byTitle.get(title) || [];
    group.push(asset);
    byTitle.set(title, group);
  }

  let duplicateCount = 0;
  for (const group of byTitle.values()) {
    const clusters = [];
    for (const asset of group) {
      const cluster = clusters.find((candidate) => sameDuration(candidate[0], asset));
      if (cluster) cluster.push(asset);
      else clusters.push([asset]);
    }
    for (const cluster of clusters) {
      if (cluster.length < 2) continue;
      cluster.sort(compareQuality);
      const keeper = cluster[0];
      keeper.duplicateCount = cluster.length - 1;
      for (const duplicate of cluster.slice(1)) {
        duplicate.duplicateOf = keeper.id;
        duplicate.duplicateReason = "同标题且时长一致，保留最高分辨率版本";
        duplicateCount += 1;
      }
    }
  }
  return { duplicateCount, visibleCount: assets.length - duplicateCount };
}

function assetId(filePath) {
  return createHash("sha1").update(filePath).digest("hex").slice(0, 20);
}

export function isAssetUnchanged(existing, fileStat) {
  return Boolean(existing && existing.modifiedMs === fileStat.mtimeMs && existing.size === fileStat.size);
}

function toNumber(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseRate(value) {
  if (!value || value === "0/0") return null;
  const [numerator, denominator = "1"] = value.split("/").map(Number);
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || !denominator) return null;
  return Math.round((numerator / denominator) * 100) / 100;
}

async function probe(filePath, type) {
  try {
    const { stdout } = await execFileAsync("ffprobe", [
      "-v", "error",
      "-print_format", "json",
      "-show_format",
      "-show_streams",
      filePath
    ], { timeout: 20_000, maxBuffer: 2 * 1024 * 1024 });
    const data = JSON.parse(stdout);
    const video = data.streams?.find((stream) => stream.codec_type === "video") || {};
    return {
      duration: toNumber(data.format?.duration),
      width: toNumber(video.width),
      height: toNumber(video.height),
      fps: parseRate(video.avg_frame_rate || video.r_frame_rate),
      codec: video.codec_name || null,
      camera: data.format?.tags?.com_apple_quicktime_model || data.format?.tags?.model || null,
      capturedAt: data.format?.tags?.creation_time || null,
      hasAudio: Boolean(data.streams?.some((stream) => stream.codec_type === "audio")),
      type
    };
  } catch {
    return { duration: null, width: null, height: null, fps: null, codec: null, type };
  }
}

async function makeThumbnail(filePath, outputPath, type, duration) {
  await mkdir(path.dirname(outputPath), { recursive: true });
  const seek = type === "video" && duration ? String(Math.min(Math.max(duration * 0.15, 0.2), 4)) : "0";
  const args = type === "video"
    ? ["-y", "-ss", seek, "-i", filePath, "-frames:v", "1", "-vf", "scale=640:-2", "-q:v", "3", outputPath]
    : ["-y", "-i", filePath, "-frames:v", "1", "-vf", "scale=640:-2", "-q:v", "3", outputPath];
  try {
    await execFileAsync("ffmpeg", args, { timeout: 30_000, maxBuffer: 1024 * 1024 });
    return true;
  } catch {
    return false;
  }
}

async function* walk(directory, excludedPaths = []) {
  const pending = [directory];
  while (pending.length) {
    const current = pending.pop();
    if (isExcludedPath(current, excludedPaths)) continue;
    let entries;
    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".") && entry.isDirectory()) continue;
      if (entry.isDirectory() && SKIP_DIRECTORIES.has(entry.name)) continue;
      const fullPath = path.join(current, entry.name);
      if (isExcludedPath(fullPath, excludedPaths)) continue;
      if (entry.isDirectory()) pending.push(fullPath);
      else if (entry.isFile()) yield fullPath;
    }
  }
}

export class MediaScanner {
  constructor({ store, cacheRoot, onComplete = null }) {
    this.store = store;
    this.cacheRoot = cacheRoot;
    this.onComplete = onComplete;
    this.job = {
      running: false,
      phase: "idle",
      sourceId: null,
      scanned: 0,
      discovered: 0,
      added: 0,
      updated: 0,
      unchanged: 0,
      removed: 0,
      visualQueued: 0,
      current: "",
      startedAt: null,
      finishedAt: null,
      error: null
    };
  }

  status() {
    return { ...this.job };
  }

  start(sourceId = null) {
    if (this.job.running) return false;
    this.job = {
      running: true,
      phase: "discovering",
      sourceId,
      scanned: 0,
      discovered: 0,
      added: 0,
      updated: 0,
      unchanged: 0,
      removed: 0,
      visualQueued: 0,
      current: "",
      startedAt: new Date().toISOString(),
      finishedAt: null,
      error: null
    };
    queueMicrotask(() => this.run(sourceId));
    return true;
  }

  async run(sourceId) {
    const summary = {
      sourceIds: [],
      addedAssetIds: [],
      updatedAssetIds: [],
      removedAssetIds: [],
      purgeAssetIds: [],
      indexAssetIds: []
    };
    try {
      const sources = sourceId
        ? this.store.data.sources.filter((source) => source.id === sourceId)
        : this.store.data.sources.filter((source) => source.enabled !== false);
      if (sourceId && !sources.length) throw new Error("素材位置不存在");
      for (const source of sources) {
        const result = await this.scanSource(source);
        summary.sourceIds.push(source.id);
        for (const key of ["addedAssetIds", "updatedAssetIds", "removedAssetIds", "purgeAssetIds", "indexAssetIds"]) {
          summary[key].push(...result[key]);
        }
      }
      summary.purgeAssetIds = [...new Set(summary.purgeAssetIds)];
      summary.indexAssetIds = [...new Set(summary.indexAssetIds)];
      this.job.phase = "handoff";
      this.job.current = "正在把新增素材加入视觉索引队列";
      if (this.onComplete) {
        const handoff = await this.onComplete(summary);
        this.job.visualQueued = Number(handoff?.visualQueued || 0);
      }
    } catch (error) {
      this.job.error = error.message;
    } finally {
      this.job.running = false;
      this.job.phase = this.job.error ? "error" : "complete";
      this.job.current = "";
      this.job.finishedAt = new Date().toISOString();
      await this.store.save();
    }
  }

  async scanSource(source) {
    applyMediaExclusions(this.store.data);
    const sourceStat = await stat(source.path);
    if (!sourceStat.isDirectory()) throw new Error(`素材位置不可用：${source.path}`);
    const existingAssets = this.store.data.assets.filter((asset) => asset.sourceId === source.id);
    const existingByPath = new Map(existingAssets.map((asset) => [asset.path, asset]));
    const wasDuplicate = new Set(existingAssets.filter((asset) => asset.duplicateOf).map((asset) => asset.id));
    const seen = new Set();
    const mediaFiles = [];
    const addedAssetIds = [];
    const updatedAssetIds = [];
    const removedAssetIds = [];
    const purgeAssetIds = new Set();
    const indexAssetIds = new Set();
    let sinceSave = 0;

    for await (const filePath of walk(source.path, this.store.data.settings?.excludedPaths)) {
      const extension = path.extname(filePath).toLowerCase();
      const type = VIDEO_EXTENSIONS.has(extension) ? "video" : IMAGE_EXTENSIONS.has(extension) ? "image" : null;
      if (!type) continue;
      mediaFiles.push({ filePath, extension, type });
      this.job.discovered += 1;
      this.job.current = filePath;
    }

    this.job.phase = "processing";
    this.job.current = mediaFiles[0]?.filePath || "未发现支持的视频或图片";

    for (const { filePath, extension, type } of mediaFiles) {
      seen.add(filePath);

      let fileStat;
      try {
        fileStat = await stat(filePath);
      } catch {
        continue;
      }

      const existing = existingByPath.get(filePath);
      if (isAssetUnchanged(existing, fileStat)) {
        this.job.scanned += 1;
        this.job.unchanged += 1;
        continue;
      }

      const id = existing?.id || assetId(filePath);
      const details = await probe(filePath, type);
      const thumbnailPath = path.join(this.cacheRoot, "thumbnails", `${id}.jpg`);
      const hasThumbnail = await makeThumbnail(filePath, thumbnailPath, type, details.duration);
      const relativePath = path.relative(source.path, filePath);
      const asset = {
        id,
        sourceId: source.id,
        path: filePath,
        relativePath,
        name: path.basename(filePath),
        extension,
        type,
        size: fileStat.size,
        modifiedMs: fileStat.mtimeMs,
        modifiedAt: fileStat.mtime.toISOString(),
        indexedAt: new Date().toISOString(),
        thumbnail: hasThumbnail,
        aiStatus: type === "video" ? "pending" : null,
        vectorCount: 0,
        sceneCount: 0,
        aiIndexedAt: null,
        aiError: null,
        ...details,
        searchText: `${path.basename(filePath, extension)} ${relativePath} ${details.camera || ""}`.toLocaleLowerCase("zh-CN")
      };

      if (existing) {
        purgeAssetIds.add(existing.id);
        this.store.data.scenes = (this.store.data.scenes || []).filter((scene) => scene.assetId !== existing.id);
        Object.assign(existing, asset);
        updatedAssetIds.push(existing.id);
        this.job.updated += 1;
      } else {
        this.store.data.assets.push(asset);
        addedAssetIds.push(asset.id);
        this.job.added += 1;
      }
      if (type === "video") indexAssetIds.add(id);
      this.job.scanned += 1;
      sinceSave += 1;
      if (sinceSave >= 20) {
        await this.store.save();
        sinceSave = 0;
      }
    }

    for (const asset of existingAssets) {
      if (asset.excluded) continue;
      if (seen.has(asset.path)) continue;
      removedAssetIds.push(asset.id);
      purgeAssetIds.add(asset.id);
      this.job.removed += 1;
    }
    this.store.data.assets = this.store.data.assets.filter((asset) => asset.sourceId !== source.id || asset.excluded || seen.has(asset.path));
    applyDuplicatePolicy(this.store.data.assets);
    for (const asset of this.store.data.assets) {
      if (asset.excluded) continue;
      if (asset.duplicateOf) {
        if ((asset.vectorCount || 0) > 0 || (this.store.data.scenes || []).some((scene) => scene.assetId === asset.id)) {
          purgeAssetIds.add(asset.id);
        }
        asset.vectorCount = 0;
        asset.sceneCount = 0;
        asset.aiStatus = "duplicate";
        asset.aiIndexedAt = null;
        indexAssetIds.delete(asset.id);
      } else if (asset.type === "video" && wasDuplicate.has(asset.id)) {
        asset.aiStatus = "pending";
        asset.vectorCount = 0;
        asset.sceneCount = 0;
        indexAssetIds.add(asset.id);
      }
    }
    const canonicalAssets = this.store.data.assets.filter((asset) => !asset.duplicateOf);
    const validAssetIds = new Set(canonicalAssets.map((asset) => asset.id));
    this.store.data.scenes = (this.store.data.scenes || []).filter((scene) => validAssetIds.has(scene.assetId));
    const canonicalById = new Map(this.store.data.assets.map((asset) => [asset.id, asset.duplicateOf || asset.id]));
    this.store.data.basket = [...new Set(this.store.data.basket.map((id) => canonicalById.get(id) || id))]
      .filter((id) => validAssetIds.has(id));
    for (const savedSource of this.store.data.sources) {
      savedSource.assetCount = canonicalAssets.filter((asset) => !asset.excluded && asset.sourceId === savedSource.id).length;
    }
    const canonicalIndexAssetIds = [...indexAssetIds].filter((id) => {
      const asset = this.store.data.assets.find((item) => item.id === id);
      return asset?.type === "video" && searchableAsset(asset);
    });
    source.lastScannedAt = new Date().toISOString();
    source.lastScanSummary = {
      discovered: mediaFiles.length,
      added: addedAssetIds.length,
      updated: updatedAssetIds.length,
      unchanged: mediaFiles.length - addedAssetIds.length - updatedAssetIds.length,
      removed: removedAssetIds.length,
      visualQueued: canonicalIndexAssetIds.length
    };
    await this.store.save();
    return {
      addedAssetIds,
      updatedAssetIds,
      removedAssetIds,
      purgeAssetIds: [...purgeAssetIds],
      indexAssetIds: canonicalIndexAssetIds
    };
  }
}
