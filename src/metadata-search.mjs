function normalize(value) {
  return String(value || "").normalize("NFKC").toLocaleLowerCase("zh-CN").trim();
}

export function tokenizeMetadataQuery(value) {
  const normalized = normalize(value);
  if (!normalized) return [];

  // Metadata search must only match meaningful terms. Splitting Chinese into
  // individual characters makes descriptive queries such as “科技感、炫酷、抽象”
  // match almost every filename containing 科/技/感 and produces false results.
  return [...new Set(
    normalized
      .split(/[\s,，、。；;\/\\|]+/u)
      .map((token) => token.trim())
      .filter(Boolean)
  )];
}

export function scoreMetadataAsset(asset, query) {
  const normalizedQuery = normalize(query);
  if (!normalizedQuery) return 1;

  const haystack = normalize(asset.searchText || `${asset.name || ""} ${asset.relativePath || ""}`);
  const name = normalize(asset.name);
  const tokens = tokenizeMetadataQuery(normalizedQuery);
  let score = haystack.includes(normalizedQuery) ? 100 : 0;

  for (const token of tokens) {
    if (!haystack.includes(token)) continue;
    score += 12 + Math.min(token.length, 12);
    if (name.includes(token)) score += 8;
  }
  return score;
}
