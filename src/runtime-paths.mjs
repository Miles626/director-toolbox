import {existsSync} from 'node:fs';
import {homedir} from 'node:os';
import path from 'node:path';

// App code is read-only; Python environments and models stay in the existing data root.
export function runtimePython(appRoot, environment = process.env) {
  if (environment.DIRECTOR_PYTHON_PATH) return environment.DIRECTOR_PYTHON_PATH;
  const development = path.join(appRoot, '.venv/bin/python');
  if (existsSync(development)) return development;
  const data = environment.DIRECTOR_DATA_ROOT || path.join(homedir(), 'Library/Application Support/DirectorToolbox');
  return path.join(data, 'DirectorMediaAssistant/.venv/bin/python');
}
