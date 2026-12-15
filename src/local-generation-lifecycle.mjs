import {readFile} from 'node:fs/promises';import path from 'node:path';import {execFile} from 'node:child_process';import {promisify} from 'node:util';
const run=promisify(execFile);
// This only controls the existing local H3 launch service. Models, output files,
// cloud instances and all cloud credentials are outside this controller.
export function localGenerationLifecycle({home,dataRoot,fetchImpl=fetch,exec=run,uid=process.getuid?.()}={}){
 const label='com.directortoolbox.h3',root=path.join(dataRoot,'H3'),plist=path.join(home,'Library/LaunchAgents',label+'.plist'),target=`gui/${uid}/${label}`;
 async function config(){let p;try{p=JSON.parse((await exec('/usr/bin/plutil',['-convert','json','-o','-',plist])).stdout);}catch(e){try{await readFile(plist);}catch(f){if(f.code==='ENOENT')return null;}throw Error('H3启动记录不可读，未操作');}
  const args=p.ProgramArguments||[];if(p.Label!==label||!(typeof args[1]==='string'&&path.resolve(args[1])===args[1]&&args[1].startsWith(root+'/'))||!args[1].endsWith('/service.py')||args[2]!=='--config'||args[3]!==path.join(root,'config.json'))throw Error('H3启动身份不符，未操作');const c=JSON.parse(await readFile(args[3],'utf8'));if(!Number.isInteger(c.port)||c.port<1024||c.port>65535||typeof c.token_file!=='string'||path.resolve(c.token_file)!==c.token_file||!c.token_file.startsWith(root+'/'))throw Error('H3本机配置身份无效');return c;
 }
 async function health(c){const token=(await readFile(c.token_file,'utf8')).trim();const r=await fetchImpl(`http://127.0.0.1:${c.port}/v1/health`,{headers:{'X-Director-H3':token,Connection:'close'},redirect:'error',signal:AbortSignal.timeout(1500)});if(!r.ok)throw Error('H3本机身份核验未通过');const h=await r.json();if(h.output_root!==c.output_root||!Number.isInteger(h.pid))throw Error('H3本机运行身份不符');return h;}
 async function loaded(){try{await exec('/bin/launchctl',['print',target]);return true;}catch{return false;}}
 // bootout may return before the old Python listener has closed its socket.
 // Never treat a successful probe of that retiring process as a fresh start.
 let retiringPid=null;
 const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 async function ensureStarted(){
  const c=await config();
  if(!c)return;
  const deadline=Date.now()+3600;
  for(;;){
   try{
    const h=await health(c);
    if(h.pid!==retiringPid){retiringPid=null;return;}
   }catch(e){
    if(e.cause?.code==='ECONNREFUSED'){
     if(!await loaded())await exec('/bin/launchctl',['bootstrap',`gui/${uid}`,plist]);
     retiringPid=null;
     return;
    }
    if(!['ECONNRESET','UND_ERR_SOCKET','EPIPE','ECONNABORTED'].includes(e.cause?.code))throw e;
   }
   if(Date.now()>=deadline)throw Error('本机 H3 仍在退出，请稍后重试');
   await delay(150);
  }
 }
 let queue=Promise.resolve();
 function serialize(operation){
  const task=queue.then(operation);
  queue=task.catch(()=>{});
  return task;
 }
 return {
  async check(){const c=await config();if(!c||!await loaded())return;try{await health(c);}catch(e){if(e.cause?.code!=='ECONNREFUSED')throw e;}},
  start(){return serialize(ensureStarted);},
  stop(){return serialize(async()=>{
   const c=await config();if(!c||!await loaded())return;
   let h;
   try{h=await health(c);}catch(e){if(e.cause?.code!=='ECONNREFUSED')throw e;}
   await exec('/bin/launchctl',['bootout',target]);
   retiringPid=h?.pid??null;
  });}
 };
}
