import {searchableAsset} from './media-exclusions.mjs';
import { clipBounds } from '../public/clip-range.mjs';

export function resolveFinalCutItems(body, data) {
  if (!Array.isArray(body.items) || !body.items.length || body.items.length > 200) throw new Error('请选择 1–200 个视频镜头');
  const resolved = body.items.map(requested => {
    const scene = requested.sceneId ? (data.scenes || []).find(item => item.id === requested.sceneId) : null;
    if (requested.sceneId && !scene) throw new Error('镜头时间码不存在，请刷新搜索结果后重试');
    if (scene && requested.assetId && scene.assetId !== requested.assetId) throw new Error('镜头与原视频不匹配');
    const asset = data.assets.find(item => item.id === (scene?.assetId || requested.assetId));
    if (!searchableAsset(asset) || asset.type !== 'video') throw new Error('所选视频不存在或已被去重隐藏');
    const custom = requested.startTime !== undefined || requested.endTime !== undefined;
    if (!custom) return { asset, sceneId: scene?.id || null, startTime: scene?.startTime, endTime: scene?.endTime, query: body.query || requested.query || '' };
    const start = requested.startTime, end = requested.endTime;
    if (typeof start !== 'number' || typeof end !== 'number' || !Number.isFinite(start) || !Number.isFinite(end)) throw new Error('请选择有效的入点和出点');
    const bounds = clipBounds(asset, scene);
    const startFrame = Math.round(start * bounds.fps), endFrame = Math.round(end * bounds.fps);
    if (start < 0 || end > asset.duration + 1e-7 || startFrame < bounds.first || endFrame > bounds.last || endFrame <= startFrame || Math.abs(start * bounds.fps - startFrame) > 1e-4 || Math.abs(end * bounds.fps - endFrame) > 1e-4) {
      throw new Error('选片范围必须位于当前匹配片段内，至少保留一帧；请重新选点');
    }
    return { asset, sceneId: scene?.id || null, startTime: startFrame / bounds.fps, endTime: endFrame / bounds.fps,
      frameSelection: {startFrame, endFrame}, query: body.query || requested.query || '' };
  });
  return [...new Map(resolved.map(item => [`${item.asset.id}:${item.startTime ?? 0}:${item.endTime ?? item.asset.duration}`, item])).values()];
}
