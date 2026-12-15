import {searchableAsset} from './media-exclusions.mjs';
// The catalogue, not an in-memory batch, is the source of unfinished work.
export function unfinishedVisualAssets(data) {
  const incomplete = new Set((data.scenes || []).filter(s => s.embeddingStatus !== 'ready').map(s => s.assetId));
  return (data.assets || []).filter(a => a.type === 'video' && searchableAsset(a) &&
    (a.aiStatus !== 'ready' || !(a.vectorCount > 0) || incomplete.has(a.id)));
}

export function visualIndexIntent(settings = {}) {
  if (settings.indexJobIntent === 'pause') return 'pause';
  if (settings.indexJobPaused && settings.indexJobPauseReason !== 'maintenance') return 'pause';
  return 'run';
}

export function shouldResumeVisualIndex(data) {
  return visualIndexIntent(data.settings) === 'run' && unfinishedVisualAssets(data).length > 0;
}

export function visualLibraryProgress(data, queue = [], currentAssetId = null) {
  const pending = unfinishedVisualAssets(data), ids = new Set(pending.map(a => a.id));
  const total = (data.assets || []).filter(a => a.type === 'video' && searchableAsset(a)).length;
  const queued = new Set(queue.filter(a => ids.has(a.id)).map(a => a.id));
  if (currentAssetId && ids.has(currentAssetId)) queued.add(currentAssetId);
  return { total, ready: total - pending.length, remaining: pending.length,
    failed: pending.filter(a => a.aiStatus === 'error').length,
    queued: queued.size, outsideQueue: Math.max(0, pending.length - queued.size) };
}
