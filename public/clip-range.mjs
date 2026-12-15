// Shared by the browser and export validation. Out points are exclusive.
export function frameRate(fps) {
  const value = Number(fps);
  for (const [rate, numerator] of [[23.976, 24000], [29.97, 30000], [59.94, 60000]]) {
    if (Math.abs(value - rate) < 0.01) return { numerator, denominator: 1001, fps: numerator / 1001 };
  }
  const numerator = Number.isFinite(value) && value > 0 ? Math.round(value * 1000) : 25000;
  return { numerator, denominator: 1000, fps: numerator / 1000 };
}

export function clipBounds(asset, scene = null) {
  const rate = frameRate(asset.fps);
  const isScene = Boolean(scene?.sceneId || (scene?.id && scene?.assetId));
  // Search result duration can be the scene length, not the source duration.
  const duration = Number(asset.assetDuration ?? (isScene ? scene.endTime : asset.duration));
  const start = isScene ? Number(scene.startTime) : 0;
  const end = isScene ? Number(scene.endTime) : duration;
  const first = Math.max(0, Math.ceil(start * rate.fps - 1e-6));
  const last = Math.floor(Math.min(end, duration) * rate.fps + 1e-6);
  if (!Number.isFinite(last) || last <= first) throw new Error('这个片段没有可选择的完整视频帧');
  return { ...rate, first, last };
}

export function selectFrame(bounds, seconds) {
  return Math.max(bounds.first, Math.min(bounds.last - 1, Math.round(Number(seconds) * bounds.fps)));
}

export function newClipSelection(asset, scene, seconds) {
  const bounds = clipBounds(asset, scene);
  const inFrame = Number.isFinite(seconds) ? selectFrame(bounds, seconds) : bounds.first;
  return { assetId: asset.id, sceneId: scene?.sceneId || null, bounds, inFrame, outFrame: bounds.last, cursor: inFrame };
}

export function selectionRequest(selection) {
  return { assetId: selection.assetId, ...(selection.sceneId ? {sceneId: selection.sceneId} : {}),
    startTime: selection.inFrame / selection.bounds.fps, endTime: selection.outFrame / selection.bounds.fps };
}

export function preciseTime(seconds) {
  const ms = Math.max(0, Math.round(seconds * 1000));
  return `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
}
