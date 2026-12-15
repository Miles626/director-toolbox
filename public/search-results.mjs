export function groupVisualScenes(scenes) {
  const videos = new Map();
  for (const scene of scenes) {
    const current = videos.get(scene.assetId);
    if (!current) videos.set(scene.assetId, { ...scene, matches: [scene] });
    else current.matches.push(scene);
  }
  return [...videos.values()].map((asset) => ({
    ...asset,
    matches: asset.matches.sort((left, right) => left.startTime - right.startTime)
  }));
}
