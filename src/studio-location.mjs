// One verified source for the shell and the two Finder commands.
import {homedir} from 'node:os';
import path from 'node:path';
import {readFile,realpath,access} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {probeModule} from './module-health.mjs';
export const workspace='AIGC 导演工作台';
export const studioRoot=path.resolve(process.env.DIRECTOR_VISUAL_ROOT || path.join(homedir(),'Desktop/灵感工厂・导演创作间',workspace));
export async function checkStudio(root=studioRoot, probe=probeModule) {
  let version;
  try {
    if(await realpath(root)!==root) throw Error('入口指向链接');
    version=(await readFile(path.join(root,'VERSION'),'utf8')).trim();
    const pkg=JSON.parse(await readFile(path.join(root,'studio/package.json')));
    if(!/^\d+\.\d+\.\d+$/.test(version)||pkg.version!==version||pkg.name!=='aigc-director-studio')throw Error('工作台版本或身份不一致');
    for(const name of ['启动可视化工作台.command','studio/server.mjs']){
      const f=path.join(root,name);if(await realpath(f)!==f)throw Error('启动文件指向链接');await access(f);
    }
  } catch(e){return {installed:false,running:false,phase:'missing',error:'请检查 '+root+' · '+e.message};}
  const state=await probe('http://127.0.0.1:43127/api/health',{json:true});
  const base={version,installed:true};
  if(!state.running)return {...base,phase:state.phase,running:state.running,error:state.error||null};
  const d=state.detail;
  if(d?.ok!==true||d.workspace!==workspace||d.engine_root!==root||d.version!==version||!Number.isSafeInteger(d.pid)||d.pid<2)
    return {...base,phase:'unknown',running:null,error:'运行来源或版本不一致，未接管服务。请核对工作台目录与版本。'};
  return {...base,phase:'running',running:true,pid:d.pid,error:null};
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 const s=await checkStudio();
 if(s.error||!s.installed||s.running===null){console.error(s.error);process.exitCode=2;}
 else console.log(process.argv[2]==='root'?studioRoot:s.pid||'stopped');
}
