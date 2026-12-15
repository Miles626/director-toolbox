import path from 'node:path';

export function normalizedDirectory(value) {
  if (typeof value !== 'string' || !path.isAbsolute(value) || value.includes('\0')) throw Error('请输入完整的目录路径');
  return path.resolve(value).normalize('NFC');
}

export function isExcludedPath(file, directories = []) {
  if (!file) return false;
  const resolved = path.resolve(file).normalize('NFC');
  return directories.some(directory => {
    const parent = normalizedDirectory(directory);
    return resolved === parent || resolved.startsWith(parent + path.sep) || parent === path.sep;
  });
}

export function applyMediaExclusions(data) {
  const directories = data.settings?.excludedPaths || [];
  for (const asset of data.assets) {
    if (isExcludedPath(asset.path, directories)) asset.excluded = true;
    else delete asset.excluded;
  }
  return data.assets.filter(asset => asset.excluded).length;
}

export const searchableAsset = asset => Boolean(asset && !asset.duplicateOf && !asset.excluded);
