import {searchableAsset} from './media-exclusions.mjs';
import { fuseResults } from './local-retrieval.mjs';
import { scoreMetadataAsset } from './metadata-search.mjs';

export async function searchLocal({ query, mode, precision = false, limit = 100, data, aiEngine, localRetrieval, publicScene, evidenceScenes }) {
  if (!query || !['visual', 'hybrid', 'dialogue', 'subtitle'].includes(mode)) throw new Error('请输入有效查询和搜索模式');
  const warnings = [], lists = [];
  const byId = new Map(data.scenes.map(scene => [scene.id, scene]));
  const assets = new Map(data.assets.filter(asset => searchableAsset(asset)).map(asset => [asset.id, asset]));
  function evidence(asset, id, start, end, extra) {
    const scene = { id, assetId: asset.id, sourceId: asset.sourceId, startTime: Math.max(0, start), endTime: Math.min(asset.duration, end),
      duration: end - start, thumbnail: false, expiresAt: Date.now() + 3600000,
      originalModifiedAt: asset.modifiedAt, originalSize: asset.size, originalPath: asset.path };
    evidenceScenes.set(id, scene);
    return { ...publicScene(scene), ...extra };
  }
  if (['visual', 'hybrid'].includes(mode)) {
    try {
      const result = await aiEngine.search(query, limit);
      lists.push({ rows: result.results.map(match => {
        const scene = byId.get(match.scene_id);
        return scene && assets.has(scene.assetId) ? { ...publicScene(scene, match.similarity), matchKind: 'visual' } : null;
      }).filter(Boolean) });
    } catch (error) {
      if (mode === 'visual') throw error;
      warnings.push(`画面检索暂不可用：${error.message}`);
    }
  }
  if (mode !== 'visual') {
    try {
      const result = await localRetrieval.request('/search', { query, kind: mode === 'dialogue' ? 'asr' : mode === 'subtitle' ? 'ocr' : null, limit });
      const rows = result.results.map(hit => {
        const asset = assets.get(hit.asset_id);
        return asset ? evidence(asset, `text-${hit.id}`, hit.start, hit.end, { matchKind: hit.kind, matchedText: hit.text, exactText: hit.exact }) : null;
      }).filter(Boolean);
      lists.push({ rows, weight: 1.3 });
    } catch (error) { warnings.push(`台词/字幕检索暂不可用：${error.message}`); }
    if (mode === 'hybrid') {
      const rows = [...assets.values()].filter(asset => asset.type === 'video')
        .map(asset => ({ asset, score: scoreMetadataAsset(asset, query) })).filter(row => row.score > 0)
        .sort((a, b) => b.score - a.score).slice(0, 20).map(({ asset }) =>
          evidence(asset, `file-${asset.id}`, 0, asset.duration, { matchKind: 'metadata', matchedText: asset.name }));
      lists.push({ rows, weight: 1.2 });
    }
  }
  while (evidenceScenes.size > 2000) evidenceScenes.delete(evidenceScenes.keys().next().value);
  let scenes = fuseResults(lists, limit), ranked = false;
  if (precision && scenes.length) {
    try {
      const candidates = scenes.filter(scene => scene.matchKind !== 'metadata').slice(0, 12);
      if (candidates.length) {
        const result = await localRetrieval.request('/rerank', { query, candidates: candidates.map(scene => ({
          id: scene.sceneId, assetId: scene.assetId, startTime: scene.startTime, endTime: scene.endTime, text: scene.matchedText || ''
        })) }, 10 * 60 * 1000);
        const scores = new Map(result.results.map(row => [row.id, row.rerankScore]));
        if (scores.size !== candidates.length) throw new Error('精排结果不完整');
        if (candidates.some(scene => !Number.isFinite(scores.get(scene.sceneId)) || scores.get(scene.sceneId) < 0 || scores.get(scene.sceneId) > 1)) throw new Error('精排评分无效');
        const top = candidates.map(scene => ({ ...scene, rerankScore: scores.get(scene.sceneId) })).sort((a, b) => b.rerankScore - a.rerankScore);
        scenes = [...top, ...scenes.filter(scene => !scores.has(scene.sceneId))]; ranked = true;
      }
    } catch (error) { warnings.push(`精准排序未完成，保留快速结果：${error.message}`); }
  }
  return { query, mode, precision: ranked, offline: true, total: scenes.length, scenes, warnings };
}
