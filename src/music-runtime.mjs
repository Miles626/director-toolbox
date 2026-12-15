// Independent pipe child. The router never opens a catalogue or accepts paths from web requests.
import {projectService} from './music-project.mjs';
import {spawn,execFile} from 'node:child_process';
import {createInterface} from 'node:readline';
import {promisify} from 'node:util';
import {createReadStream} from 'node:fs';
import {mkdir,stat,readdir,rename,unlink,lstat,realpath,readFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {sendJson,readJson,errorJson} from './workbench-http.mjs';
const run=promisify(execFile);
const runtime=join(homedir(),'Library/Application Support/DirectorToolbox');
export async function consumeSelection(dir,op,ticket){
 if(typeof ticket!=='string'||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(ticket))throw Error('选择记录无效');
 const path=join(dir,'Selections',ticket),s=await lstat(path);
 if(!s.isFile()||s.size>16384||await realpath(path)!==path||s.uid!==process.getuid()||Date.now()-s.mtimeMs>120000)throw Error('选择已过期或不安全');
 const raw=await readFile(path,'utf8');await unlink(path);
 const value=JSON.parse(raw);
 if(op!==value.action||typeof value.path!=='string'||!value.path.startsWith('/'))throw Error('本次音乐选择类型不符');
 return value.path;
}
export function musicRuntime(app,data){
 const dir=join(data,'Music'),calls=new Map(),building=new Map();
 const projects=projectService(dir);
 let child,n=0,idle,retiring,restart;
 function background(){
   // Restart only registered automatic jobs. Manual shutdown does not re-enable them.
   clearTimeout(restart);
   restart=setTimeout(async()=>{
     if(await stat(join(dir,'watch.enabled')).catch(()=>null) && !child)launch();
   },60000).unref()
 }
 function launch(){
   if(child)return child;
   clearTimeout(restart);
   const bin=process.env.DIRECTOR_MUSIC_PYTHON||join(runtime,'DirectorMediaAssistant/.venv/bin/python');
   const proc=spawn(bin,['-B','-u',join(app,'engine/music_library.py')],{env:{...process.env,PATH:'/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin',DIRECTOR_MUSIC_ROOT:dir,HF_HUB_OFFLINE:'1',HF_HUB_DISABLE_PROGRESS_BARS:'1',PYTORCH_ENABLE_MPS_FALLBACK:'1',TOKENIZERS_PARALLELISM:'false'},stdio:['pipe','pipe','inherit']});
   child=proc;
   proc.once('exit',()=>{if(child===proc&&retiring!==proc)background()});
   createInterface({input:proc.stdout}).on('line',line=>{
     let msg;try{msg=JSON.parse(line)}catch{return}
     const c=calls.get(msg.n);if(!c)return;
     calls.delete(msg.n);clearTimeout(c.timer);
     if(msg.error)c.reject(Error(msg.error));else c.resolve(msg.value);
   });
   function fail(){
     if(child!==proc)return;child=null;retiring=null;
     for(const c of calls.values()){clearTimeout(c.timer);c.reject(Error('音乐后台已退出，请重新打开工作台并更新索引续建'))}calls.clear();
   }
   proc.stdin.on('error',()=>{});proc.once('error',fail);proc.once('exit',fail);
   return proc;
 }
 async function stop(){
   clearTimeout(restart);
   if(!child||retiring)return;
   if(calls.size||building.size)throw Object.assign(Error('音乐工作台正在处理请求，请稍后再停止'),{statusCode:409});
   const proc=child;
   retiring=proc;
   try{
     // The worker checks foreground jobs first. EOF then drains background writes.
     await rpc('prepare_stop');
     clearTimeout(idle);
     if(child===proc)proc.stdin.end();
   }catch(error){
     if(retiring===proc)retiring=null;
     throw error;
   }
 }
 function rpc(op,args={}){
   if(retiring&&op!=='prepare_stop')return Promise.reject(Error('音乐工作台正在停止，请稍后再打开'));
   clearTimeout(idle);
   idle=setTimeout(async()=>{
     if(!child)return;
     try{const state=await rpc('status');if(!state.job.busy&&!state.catalog.auto&&!state.catalog.working&&!state.catalog.scanning&&!calls.size&&child){const prev=child;child=null;prev.stdin.end()}}catch{}
   },300000);idle.unref();
   return new Promise((resolve,reject)=>{
     const c=launch(),seq=++n;
     const timer=setTimeout(()=>{calls.delete(seq);reject(Error('音乐后台响应超时，请稍后重试'))},120000);
     calls.set(seq,{resolve,reject,timer});c.stdin.write(JSON.stringify({n:seq,op,args})+'\n');
   })
 }
 async function select(folder){
   const {stdout}=await run('/usr/bin/osascript',['-e','try\n return POSIX path of (choose '+(folder?'folder':'file')+' with prompt "音乐工作台 · '+(folder?'选择本地音乐库':'选择参考音乐或视频')+'")\non error number -128\n return ""\nend try'],{timeout:180000,killSignal:"SIGKILL"});
   return stdout.replace(/\n$/,'');
 }
 async function render(fn,out){
   const temp=out+'.'+randomUUID()+'.m4a';
   try{
     await run('ffmpeg',['-v','error','-nostdin','-protocol_whitelist','file,pipe','-format_whitelist','wav,aiff,mp3,flac,mov,mp4,m4a,3gp,3g2,mj2,ogg,aac,caf,asf,matroska,webm,avi,mxf,mpegts,mpeg,ape,wv,ac3,au,rm','-i',fn,'-map','0:a:0','-vn','-ac','2','-c:a','aac','-b:a','192k','-movflags','+faststart',temp],{timeout:180000});
     await rename(temp,out);
   }finally{await unlink(temp).catch(()=>{})}
 }
 async function audio(req,res,i){
   const f=await rpc('file',{id:i}),cache=join(dir,'试听缓存');
   await mkdir(cache,{recursive:true});
   const key=createHash('sha256').update(i+f.stamp).digest('hex');
   const path=join(cache,key+'.m4a');
   if(!await stat(path).catch(()=>null)){
     if(!building.has(key))building.set(key,render(f.path,path).finally(()=>building.delete(key)));
     await building.get(key);
     const names=(await readdir(cache)).filter(s=>/^[0-9a-f]{64}\.m4a$/.test(s));
     if(names.length>32){
       const files=await Promise.all(names.map(async name=>({name,time:(await stat(join(cache,name)).catch(()=>({mtimeMs:0}))).mtimeMs})));
       for(const f of files.sort((a,b)=>b.time-a.time).slice(32))await unlink(join(cache,f.name)).catch(()=>{});
     }
   }
   const {size}=await stat(path),range=req.headers.range,match=/^bytes=(\d+)-(\d*)$/.exec(range);
   const start=match?Number(match[1]):0,end=match?.[2]?Math.min(+match[2],size-1):size-1;
   if(start>end||!Number.isSafeInteger(start)){res.writeHead(416,{'Content-Range':'bytes */'+size});res.end();return}
   res.writeHead(match?206:200,{'Cache-Control':'no-store','Content-Type':'audio/mp4','Accept-Ranges':'bytes','Content-Length':end-start+1,...(match?{'Content-Range':'bytes '+start+'-'+end+'/'+size}:{})});
   if(req.method==='HEAD')return res.end();
   const s=createReadStream(path,{start,end});s.on('error',e=>res.destroy(e));res.on('close',()=>s.destroy());s.pipe(res);
 }
 const handler=async(req,res,url)=>{
   const op=url.pathname.slice('/api/music/'.length);
   if(['GET','HEAD'].includes(req.method)&&/^audio\/[0-9a-f]{24}$/.test(op))return audio(req,res,op.slice(6));
   if(req.method!=='POST'||req.headers['x-director-music']!=='1')return errorJson(res,403,'请从音乐工作台操作');
   const args=await readJson(req);
   if(op==='project')return sendJson(res,200,await projects.handle(args));
   if(op==='stop'){
     if(projects.busy())throw Error('请先结束配乐对话');projects.close();
     await stop();
     return sendJson(res,200,handler.state());
   }
   if(!['collect','status','search','detail','scan','reference','match','split','edit','forget','pause','reveal','folder','export','fcpxml','watch','hold','retry'].includes(op))return errorJson(res,404,'未知音乐操作');
   if(op==='folder'||op==='reference'){
     const path=args.ticket?await consumeSelection(dir,op,args.ticket):await select(op==='folder');
     if(!path)return sendJson(res,200,{cancelled:true});
     return sendJson(res,200,await rpc(op==='folder'?'sync':'reference',{path}));
   }
   if(op==='reveal'){
     const f=await rpc('file',{id:args.id});
     await run('/usr/bin/open',['-R',f.path]);return sendJson(res,200,{});
   }
   if(op==='fcpxml'){
     const {musicXml}=await import('./music-fcpxml.mjs');
     const {writeFile}=await import('node:fs/promises');
     const track=await rpc('file',{id:args.id});
     const content=musicXml(track,args.start,args.end);
     const folder=join(dir,'剪辑交接');await mkdir(folder,{recursive:true});
     const file=join(folder,'配乐选段-'+randomUUID().slice(0,8)+'.fcpxml');
     await writeFile(file,content,{flag:'wx'});await run('/usr/bin/open',['-R',file]);return sendJson(res,200,{file});
   }
   if(op==='export'){
     const {writeFile}=await import('node:fs/promises');
     const folder=join(dir,'解析报告');await mkdir(folder,{recursive:true});
     const path=join(folder,'音乐报告-'+new Date().toISOString().replace(/[:.]/g,'-')+'.txt');
     await writeFile(path,String(args.text||''),{flag:'wx'});await run('/usr/bin/open',['-R',path]);return sendJson(res,200,{path});
   }
   sendJson(res,200,await rpc(op==='scan'?'sync':op,op==='scan'?{}:args));
 }
 handler.state=()=>({id:'music',running:!!child,phase:retiring?'stopping':child?'ready':'stopped'});
 handler.wake=()=>{if(!child)launch()};
 return handler
}
