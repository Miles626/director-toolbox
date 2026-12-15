import {homedir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {IsolatedSubtitleStudio} from './subtitle-files.mjs';
import {createSubtitleHandler} from './subtitle-http.mjs';
import {readJson,sendJson} from './workbench-http.mjs';
export async function createSubtitleRuntime() {
  const root=process.env.DIRECTOR_DATA_ROOT||path.join(homedir(),'Library/Application Support/DirectorToolbox');
  const studio=new IsolatedSubtitleStudio(process.env.DIRECTOR_SUBTITLE_DATA||path.join(root,'SubtitleStudio'));
  const handle=createSubtitleHandler({studio,appRoot:fileURLToPath(new URL('../',import.meta.url)),port:Number(process.env.DIRECTOR_PUBLIC_PORT||4312),readJson,sendJson});
  // File workers and relay task state retain their original project locations.
  return {handle,canStop:()=>studio.locks.size===0&&!handle.busy?.()};
}
