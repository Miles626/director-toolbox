import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { stat, realpath, access } from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
const execute = promisify(execFile);

export function parseOpenLibraries(output) {
  // Ignore referenced media, thumbnails and render caches in other (closed) libraries.
  const paths = new Set();
  for (const line of output.split('\n')) {
    const match = line.match(/^n(\/.*\.fcpbundle)\/(?:CurrentVersion\.flexolibrary|\.lock)$/i);
    if (match) paths.add(match[1]);
  }
  return [...paths].sort().map(libraryPath => ({path: libraryPath, name: path.basename(libraryPath).replace(/\.fcpbundle$/i, '')}));
}

export function resolveCurrentLibrary(candidates, names = []) {
  const selected = [...new Set(names.map(name => name.normalize('NFC')))];
  if (selected.length === 1) {
    const matches = candidates.filter(item => item.name.normalize('NFC') === selected[0]);
    if (matches.length === 1) return {target: matches[0], method: 'sidebar'};
  }
  // Only a single OPEN library is unambiguous without accessibility permission.
  if (!selected.length && candidates.length === 1) return {target: candidates[0], method: 'only-open-library'};
  return {target: null, method: 'confirmation-required'};
}

export async function validateLibrary(libraryPath) {
  if (typeof libraryPath !== 'string' || !path.isAbsolute(libraryPath) || !/\.fcpbundle$/i.test(libraryPath)) throw new Error('目标必须是已存在的 Final Cut 资源库文件');
  const canonical = await realpath(libraryPath);
  if (!(await stat(canonical)).isDirectory()) throw new Error('资源库文件已失效');
  await access(path.join(canonical, 'CurrentVersion.flexolibrary'), constants.R_OK);
  return canonical;
}

export async function readFinalCutContext(appRoot, {run = execute, validate = validateLibrary} = {}) {
  if (process.platform !== 'darwin') throw new Error('此功能仅支持 macOS');
  let probe;
  try {
    const separated=path.join(process.env.DIRECTOR_DATA_ROOT||process.env.HOME+'/Library/Application Support/DirectorToolbox','FinalCutBridge/导演工具箱 FCP 交接.app/Contents/MacOS/final-cut-context');
    const program=process.env.DIRECTOR_COMPONENT_ID?separated:path.join(appRoot,'macos/build/final-cut-context');
    const {stdout} = await run(program, [], {timeout: 5000, maxBuffer: 128 * 1024});
    probe = JSON.parse(stdout);
  } catch {
    // The helper may not be built yet; still support the unambiguous one-library case.
    try {
      const {stdout} = await run('/usr/bin/pgrep', ['-x', 'Final Cut Pro'], {timeout: 2000});
      const pids = stdout.trim().split(/\s+/);
      if (pids.length !== 1 || !/^\d+$/.test(pids[0])) throw new Error('ambiguous');
      probe = {running: true, pid: Number(pids[0]), selectedLibraryNames: [], accessibilityAvailable: false};
    } catch { probe = {running: false, selectedLibraryNames: []}; }
  }
  if (!probe.running) return {running: false, candidates: [], target: null, method: 'not-running', message: '请先在 Final Cut Pro 中打开本次剪辑的资源库，再重新识别。'};
  if (!Number.isSafeInteger(probe.pid) || probe.pid <= 0) throw new Error('无法确认 Final Cut 进程');
  let stdout;
  try {
    // launchd often has no locale. Under C, lsof escapes Chinese path bytes as
    // literal \\xNN, producing nonexistent paths even though libraries are open.
    ({stdout} = await run('/usr/sbin/lsof', ['-a', '-p', String(probe.pid), '-Fn'], {
      timeout: 8000, maxBuffer: 16 * 1024 * 1024,
      env: {...process.env, LANG: 'en_US.UTF-8', LC_ALL: 'en_US.UTF-8'}
    }));
  } catch { throw new Error('无法读取 Final Cut 已打开的资源库，请检查权限后重试；未使用历史目标。'); }
  const candidates = [];
  for (const candidate of parseOpenLibraries(stdout)) {
    try {
      const canonical = await validate(candidate.path);
      if (!candidates.some(item => item.path === canonical)) candidates.push({...candidate, path: canonical});
    } catch { /* Offline or inaccessible libraries cannot be import destinations. */ }
  }
  const selection = resolveCurrentLibrary(candidates, probe.selectedLibraryNames);
  return {running: true, pid: probe.pid, candidates, ...selection, selectedLibraryNames: probe.selectedLibraryNames,
    accessibilityAvailable: Boolean(probe.accessibilityAvailable),
    message: selection.target ? '已读取本次发送的资源库；确认发送前会再次检查。' : candidates.length ? '无法唯一确认当前资源库，请从本次实际打开的资源库中确认。' : '未找到可读取的已打开资源库；请打开资源库、连接磁盘后重试。'};
}
