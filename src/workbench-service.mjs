import {createServer} from 'node:http';
import {mkdir,open,readFile,unlink,writeFile,rename} from 'node:fs/promises';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {APP_RELEASE} from './app-release.mjs';
import {sendJson,errorJson} from './workbench-http.mjs';

export const SERVICE_IDS=['media','subtitles','copywriting'];
export const alive=pid=>{if(!Number.isSafeInteger(pid)||pid<2)return false;try{process.kill(pid,0);return true;}catch(e){return e.code==='EPERM';}};
export async function atomicJson(file,value) {
  const temporary=`${file}.${process.pid}.${randomBytes(5).toString('hex')}.tmp`;
  await writeFile(temporary,JSON.stringify(value,null,2),{flag:'wx',mode:0o600});await rename(temporary,file);
}
export async function readRecord(directory,id) {
  if(!SERVICE_IDS.includes(id))throw Error('未知工作台');
  try {const r=JSON.parse(await readFile(path.join(directory,`${id}.json`),'utf8'));
    if(r.id!==id||!Number.isInteger(r.port)||r.port<1||r.port>65535||!/^[a-f0-9]{64}$/.test(r.token)||!Number.isSafeInteger(r.pid))throw Error('工作台运行记录无效');
    return r;
  }catch(e){if(e.code==='ENOENT')return null;throw e;}
}
function authorized(request,token) {
  const value=request.headers['x-director-service'];
  return typeof value==='string'&&/^[a-f0-9]{64}$/.test(value)&&timingSafeEqual(Buffer.from(value),Buffer.from(token));
}

// The lock is held before importing or initializing a data owner. Even two
// simultaneous launchers cannot construct a second media catalogue writer.
export async function serveWorkbench(id,initialize) {
  if(!SERVICE_IDS.includes(id)||!process.env.DIRECTOR_SERVICE_DIR)throw Error('独立后台必须由工作台管理器启动');
  const directory=path.resolve(process.env.DIRECTOR_SERVICE_DIR);
  await mkdir(directory,{recursive:true,mode:0o700});
  const lock=path.join(directory,`${id}.lock`);let handle;
  for(let attempt=0;attempt<2;attempt++){
    try{handle=await open(lock,'wx',0o600);await handle.writeFile(String(process.pid));break;}
    catch(e){if(e.code!=='EEXIST')throw e;const prior=await readFile(lock,'utf8');if(alive(Number(prior)))throw Error(`${id} 已有独立后台运行，拒绝第二个写入者`);if(await readFile(lock,'utf8')===prior)await unlink(lock);}
  }
  if(!handle)throw Error('工作台锁不可用');
  const programRoot=path.resolve(fileURLToPath(new URL('../',import.meta.url)));
  const token=randomBytes(32).toString('hex');let runtime,phase='starting',failure=null,active=0,closing=false;
  const server=createServer(async(request,response)=>{
    if(!authorized(request,token))return errorJson(response,403,'仅允许导演工具箱内部交接');
    const url=new URL(request.url,'http://127.0.0.1');
    if(url.pathname==='/__service/health')return sendJson(response,200,{id,pid:process.pid,version:APP_RELEASE.version,build:APP_RELEASE.build,phase,programRoot,componentId:id,error:failure,active,stoppable:['ready','error'].includes(phase)&&!active&&runtime?.canStop?.()!==false});
    if(url.pathname==='/__service/stop'&&request.method==='POST'){
      if(active||!['ready','error'].includes(phase)||runtime?.canStop?.()===false)return errorJson(response,409,'此工作台仍有任务，请先保存编辑并完成安全暂停');
      sendJson(response,200,{stopping:true});setImmediate(()=>shutdown());return;
    }
    if(phase!=='ready')return errorJson(response,503,failure||'此工作台正在启动，请稍后重试');
    active++;let done=false;const finish=()=>{if(!done){done=true;active--;}};response.once('close',finish);response.once('finish',finish);
    try{await runtime.handle(request,response,url);}catch(e){console.error(`[${id}]`,e.message);if(!response.headersSent)errorJson(response,e.statusCode||500,e.message||'工作台请求失败');else response.destroy(e);}
  });
  let record;
  async function cleanup(){
    if(record&&(await readRecord(directory,id).catch(()=>null))?.token===token)await unlink(path.join(directory,`${id}.json`)).catch(()=>{});
    await handle.close();if(await readFile(lock,'utf8').catch(()=>null)===String(process.pid))await unlink(lock).catch(()=>{});
  }
  async function shutdown(){if(closing)return;closing=true;phase='stopping';runtime?.close?.();server.close(async()=>{await cleanup();process.exit(0);});server.closeIdleConnections();}
  process.once('SIGTERM',()=>shutdown());process.once('SIGINT',()=>shutdown());process.once('exit',()=>runtime?.close?.());
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  record={id,pid:process.pid,port:server.address().port,token,programRoot,version:APP_RELEASE.version,build:APP_RELEASE.build};
  await atomicJson(path.join(directory,`${id}.json`),record);
  try {runtime=await initialize();phase='ready';runtime.ready?.();console.log(`${id} ready · PID ${process.pid} · v${APP_RELEASE.version}`);}
  // Keep an authenticated health endpoint on initialization failure. The shell
  // can show this owner's error immediately instead of waiting 45 seconds or
  // mistaking a failed owner for a missing module. No other owner is stopped.
  catch(e){phase='error';failure=e.message;console.error(`[${id}] 初始化失败：${e.message}`);}
}
