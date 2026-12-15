// Stable local entry point. It owns navigation and routing only: no catalogue,
// subtitle project store, Codex client, model, or indexing worker is created here.
import {studioRoot,checkStudio} from './studio-location.mjs';
import {isolatedStates} from './module-isolation.mjs';
import {createServer} from 'node:http';
import {resolveComponent,componentAssetOwner,componentUpdateLocked} from './component-runtime.mjs';
import {stat,readFile} from 'node:fs/promises';
import {stopCreativeWorkbenches} from './workbench-lifecycle.mjs';
import {passiveRelayMayConnect} from './workbench-wake-policy.mjs';
import {localGenerationLifecycle} from './local-generation-lifecycle.mjs';
import {execFile,spawn} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {homedir} from 'node:os';
import {WorkbenchManager,WORKBENCHES} from './workbench-manager.mjs';
import {SERVICE_IDS} from './workbench-service.mjs';
import {APP_RELEASE} from './app-release.mjs';
import {StoryboardRuntime} from './storyboard-runtime.mjs';
import {QwenRuntime} from './qwen-runtime.mjs';
import {ReplicationRuntime} from './replication-runtime.mjs';
import {probeModule} from './module-health.mjs';
import {readJson,sendJson,errorJson,sameOrigin,staticFile} from './workbench-http.mjs';
const APP_ROOT=fileURLToPath(new URL('../',import.meta.url));
const DATA_ROOT=process.env.DIRECTOR_DATA_ROOT||path.join(homedir(),'Library/Application Support/DirectorToolbox');
const PORT=Number(process.env.PORT||4312),HOST='127.0.0.1';
const manager=new WorkbenchManager({appRoot:APP_ROOT,dataRoot:DATA_ROOT,port:PORT,env:{
 ...process.env,DIRECTOR_COPY_ROOT:process.env.DIRECTOR_COPY_ROOT||path.join(homedir(),'Documents/Director Toolbox/Writing')
}});
const storyboardRuntime=new StoryboardRuntime({parentPort:PORT,...(process.env.DIRECTOR_STORYBOARD_PYTHON?{python:process.env.DIRECTOR_STORYBOARD_PYTHON}:{}),...(process.env.DIRECTOR_STORYBOARD_DEVELOPMENT==='1'?{development:true,root:process.env.DIRECTOR_STORYBOARD_ROOT,home:process.env.DIRECTOR_STORYBOARD_HOME,port:Number(process.env.DIRECTOR_STORYBOARD_PORT||43142),python:process.env.DIRECTOR_STORYBOARD_PYTHON}:{})});
const localGeneration=localGenerationLifecycle({home:homedir(),dataRoot:DATA_ROOT});
const qwenRuntime=new QwenRuntime({home:path.join(DATA_ROOT,'Qwen3TTS'),parentPort:PORT});
const replicationRuntime=new ReplicationRuntime({home:path.join(DATA_ROOT,'VideoReplication'),parentPort:PORT});
let lastMediaStatus=null;
let musicLoader, musicHost;
function musicRuntimeForHost(){
 if(!musicLoader)musicLoader=import('./music-runtime.mjs').then(m=>{musicHost=m.musicRuntime(APP_ROOT,DATA_ROOT);return musicHost}).catch(e=>{musicLoader=null;throw e});
 return musicLoader;
}
const TOOL_MODULES = {
  replication:{id:'replication',name:'视频分镜复刻',description:'独立视频分析、复刻设计与Codex项目互通',url:'http://127.0.0.1:43161/'},
  qwen:{id:'qwen',name:'Qwen3 配音',description:'独立本机声音克隆与配音',url:'http://127.0.0.1:43152/'},
  storyboard: {
    id:'storyboard',name:'分镜创作',description:'独立后台：分镜、故事板与拍摄计划',
    url:'http://127.0.0.1:43141/',healthUrl:'http://127.0.0.1:43141/api/health',
    root:'/Applications/影片分镜.app',embedded:true
  },
  visual: {
    id: "visual",
    name: "可视化导演工作台",
    description: "剧本、视觉设定、分镜与 AIGC 制作任务",
    url: "http://127.0.0.1:43127/",
    healthUrl: "http://127.0.0.1:43127/api/health",
    root: studioRoot,
    startProgram: "/bin/zsh",
    startArguments: [path.join(studioRoot,"启动可视化工作台.command")],
    stopProgram: "/bin/zsh",
    stopArguments: [process.env.DIRECTOR_VISUAL_STOP || path.join(APP_ROOT, "desktop-launcher/导演工具/01 AIGC 导演工作台/停止.command")]
  },
  tts: {
    id: "tts",
    name: "TTS 配音工作台",
    description: "IndexTTS 2.5 本机声音克隆与多语言配音",
    url: "http://127.0.0.1:7860/",
    healthUrl: "http://127.0.0.1:7860/",
    root: path.join(DATA_ROOT, "IndexTTS-2.5", "app"),
    startProgram: "/bin/bash",
    startArguments: [path.join(DATA_ROOT, "IndexTTS-2.5", "app", "start_webui.sh")],
    stopProgram: "/bin/bash",
    stopArguments: [path.join(DATA_ROOT, "IndexTTS-2.5", "app", "stop_webui.sh")]
  }
};

async function moduleState(module) {
  if(module.id==='replication')return {...module,...await replicationRuntime.state()};
  if(module.id==='qwen')return {...module,...await qwenRuntime.state()};
  if(module.id==='storyboard')return {...module,url:`http://127.0.0.1:${storyboardRuntime.port}/?embedded=1&parent=${encodeURIComponent('http://127.0.0.1:'+PORT)}`,...await storyboardRuntime.state()};
  if(module.id==='visual'){
    const {id,name,description,url}=module;
    const {pid,...checked}=await checkStudio(module.root);
    return {id,name,description,url,...checked};
  }
  let installed = false;
  try {
    installed = (await stat(module.root)).isDirectory();
  } catch { /* 模块未安装 */ }
  let ui=null;
  if(installed&&module.id==="tts"){
    try{
      const pkg=JSON.parse(await readFile(path.join(module.root,'package.json'),'utf8'));
      if(pkg.name==='director-indextts-workbench'&&/^\d+\.\d+\.\d+$/.test(pkg.version))ui=pkg;
    }catch{/* An older optional installation may not have a UI manifest. */}
  }
  const health = installed ? await probeModule(module.healthUrl, { json: ["visual","storyboard"].includes(module.id) }) : { running: false, phase: "missing" };
  return {
    id: module.id,
    name: module.name,
    description: module.description,
    url: module.url,
    installed,
    running: health.running,
    error: health.error || null,
    version: ui?.version||health.detail?.version||null, build:ui?.directorRelease?.build||null, modelVersion:ui?.modelVersion||null,
    phase: health.phase
  };
}

async function moduleStates() {
  const configuration=await manager.configuration();
  return isolatedStates(WORKBENCHES,async definition=>{
    if(!configuration.installed.includes(definition.id))return {...definition,installed:false,running:false,phase:'not-installed'};
    if(SERVICE_IDS.includes(definition.id)){
      if(await componentUpdateLocked(DATA_ROOT,definition.id))return {...definition,installed:true,running:null,phase:'unknown',error:'组件正在独立升级'};
      const component=await resolveComponent(APP_ROOT,DATA_ROOT,definition.id);return {...definition,installed:true,version:component.version||APP_RELEASE.version,build:component.build||APP_RELEASE.build,...await manager.state(definition.id),url:`http://127.0.0.1:${PORT}/`};}
    return moduleState(TOOL_MODULES[definition.id]);
  });
}

async function runModuleAction(module, action) {
  const program = action === "start" ? module.startProgram : module.stopProgram;
  const args = action === "start" ? module.startArguments : module.stopArguments;
  const options = {
    cwd: module.root,
    env: {
      ...process.env,
      AIGC_STUDIO_NO_OPEN: "1",
      NO_PROXY: [process.env.NO_PROXY, "127.0.0.1", "localhost"].filter(Boolean).join(","),
      no_proxy: [process.env.no_proxy, "127.0.0.1", "localhost"].filter(Boolean).join(",")
    }
  };
  if (action === "stop") {
    return new Promise((resolve, reject) => {
      execFile(program, args, { ...options, encoding: "utf8", timeout: 25000, maxBuffer: 1024 * 1024 }, (error, stdout, stderr) => {
        if (error) return reject(new Error((stderr || stdout || error.message).trim()));
        resolve({ stdout: stdout.trim(), stderr: stderr.trim() });
      });
    });
  }
  const child = spawn(program, args, { ...options, detached: true, stdio: "ignore" });
  await new Promise((resolve, reject) => {
    child.once("spawn", resolve);
    child.once("error", reject);
  });
  child.unref();
  return null;
}


async function creativeState(id){if(SERVICE_IDS.includes(id))return {...await manager.state(id),name:WORKBENCHES.find(w=>w.id===id).name};return moduleState(TOOL_MODULES[id]);}
async function creativePreflight(id,visualRunning=true){
 if(id==='tts'){
  try{const s=JSON.parse(await readFile(path.join(DATA_ROOT,'IndexTTS-2.5/runtime/generation-status.json'),'utf8'));if(s.phase==='running'&&Number.isInteger(s.pid)&&(()=>{try{process.kill(s.pid,0);return true;}catch{return false;}})())throw Error('配音正在生成，请完成后再退出');}catch(e){if(e.code!=='ENOENT')throw e;}
 }
 if(id==='visual'){
  if(visualRunning){const r=await fetch(TOOL_MODULES.visual.url+'api/project-kit/settings',{signal:AbortSignal.timeout(2000)});if(!r.ok)throw Error('无法确认可视化任务状态，请稍后重试');const d=await r.json();if(d.active_operations?.length)throw Error('可视化仍在归档或处理任务，请完成后再退出');}
  // Generation task metadata is checked without loading models or uploading data.
  const home=path.join(DATA_ROOT,'H3');let config;
  try{config=JSON.parse(await readFile(path.join(home,'config.json'),'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
  if(config){const registry=JSON.parse(await readFile(path.join(home,'h3-workspaces.json'),'utf8').catch(e=>{if(e.code==='ENOENT')return '{}';throw e;}));const roots=[config.output_root,...Object.values(registry).map(x=>x.output)];
   const {readdir}=await import('node:fs/promises');for(const root of roots.filter(Boolean)){let entries;try{entries=await readdir(root,{withFileTypes:true});}catch(e){if(e.code==='ENOENT')continue;throw e;}for(const entry of entries.filter(x=>x.isDirectory()&&x.name.startsWith('h3-'))){const raw=await readFile(path.join(root,entry.name,'job.json'),'utf8').catch(e=>{if(e.code==='ENOENT')return null;throw e;});if(!raw)continue;const j=JSON.parse(raw);if(['running','queued'].includes(j.status))throw Error('H3还有生成任务，请完成或取消后再退出');}}
  }
 }
}
async function stopCreative(id){if(id==='replication')return replicationRuntime.stop();if(id==='qwen')return qwenRuntime.stop();if(SERVICE_IDS.includes(id))return manager.stop(id);if(id==='storyboard')return storyboardRuntime.stop();return runModuleAction(TOOL_MODULES[id],'stop');}

function emptyStatus(configuration,error=null) {
  return {app:{...APP_RELEASE,platform:process.platform,arch:process.arch,backgroundService:process.env.XPC_SERVICE_NAME==='com.directormedia.assistant'},
    stats:{assetCount:0,videoCount:0,imageCount:0,sceneCount:0,vectorCount:0,totalDuration:0},sources:[],basket:[],settings:{},
    scan:{running:false},ai:{running:false,phase:configuration.installed.includes('media')?'unavailable':'not-installed',engine:{}},retrieval:{job:{running:false}},
    workbenches:configuration,mediaUnavailable:error};
}
async function handleApi(request,response,url){
  if(!sameOrigin(request,PORT))return errorJson(response,403,'仅允许从本机导演工具箱访问');
  if(url.pathname.startsWith('/api/music/')){
    return (await musicRuntimeForHost())(request,response,url);
  }
  if(request.method==='POST'&&url.pathname==='/api/lifecycle/stop-workbenches'){await localGeneration.check();await creativePreflight('visual',false);const result=await stopCreativeWorkbenches({state:creativeState,preflight:id=>creativePreflight(id),stop:stopCreative});await localGeneration.stop();return sendJson(response,200,result);}
  if(request.method==='POST'&&/^\/api\/modules\/(subtitles|copywriting)\/stop$/.test(url.pathname)){const id=url.pathname.split('/')[3];await manager.stop(id);return sendJson(response,200,{accepted:true,module:await manager.state(id)});}
  if(request.method==='GET'&&url.pathname==='/api/version')return sendJson(response,200,APP_RELEASE);
  if(url.pathname==='/api/workbenches'){
    if(request.method==='GET')return sendJson(response,200,{...await manager.configuration(),workbenches:await moduleStates()});
    if(request.method==='POST')return sendJson(response,200,await manager.configure((await readJson(request)).installed,{canRemoveExternal:async id=>(await moduleState(TOOL_MODULES[id])).running===false}));
    return errorJson(response,405,'不支持此操作');
  }
  if(request.method==='GET'&&url.pathname==='/api/status'){
    const configuration=await manager.configuration();
    if(!configuration.installed.includes('media'))return sendJson(response,200,emptyStatus(configuration));
    try{const media=await manager.json('media','/api/status');lastMediaStatus=media;return sendJson(response,200,{...media,app:{...media.app,version: APP_RELEASE.version,build: APP_RELEASE.build},workbenches:configuration});}
    catch(e){return sendJson(response,200,lastMediaStatus?{...lastMediaStatus,app:{...lastMediaStatus.app,...APP_RELEASE},workbenches:configuration,mediaUnavailable:e.message,mediaStatusStale:true}:emptyStatus(configuration,e.message));}
  }
  if(request.method==='GET'&&url.pathname==='/api/modules'){
    // Home polling must not import the optional music module or start its worker.
    const modules=await moduleStates();
    return sendJson(response,200,{modules,music:musicHost?.state() ?? {id:'music',running:false,phase:'stopped'}});
  }
  if(url.pathname==='/api/subtitles/relay/native'&&!passiveRelayMayConnect(await manager.state('subtitles')))return errorJson(response,503,'字幕工作台已停止；打开字幕工作台后接力会自动恢复');
  if(/^\/api\/subtitles(?:\/|$)/.test(url.pathname))return manager.proxy(request,response,'subtitles');
  if(/^\/api\/(?:copy-studio|copywriting)(?:\/|$)/.test(url.pathname))return manager.proxy(request,response,'copywriting');
  if(request.method==='POST'&&/^\/api\/modules\/storyboard\/(start|stop)$/.test(url.pathname)){
    if(!(await manager.configuration()).installed.includes('storyboard'))return errorJson(response,404,'请先在设置中启用分镜创作');
    const action=url.pathname.endsWith('/start')?'start':'stop';
    await storyboardRuntime[action]();return sendJson(response,200,{accepted:true,action,module:await moduleState(TOOL_MODULES.storyboard)});
  }
  if(request.method==='POST'&&/^\/api\/modules\/replication\/(start|stop)$/.test(url.pathname)){
    if(!(await manager.configuration()).installed.includes('replication'))return errorJson(response,404,'请先启用视频分镜复刻');
    const action=url.pathname.endsWith('/start')?'start':'stop';await replicationRuntime[action]();
    return sendJson(response,200,{accepted:true,action,module:await moduleState(TOOL_MODULES.replication)});
  }
  if(request.method==='POST'&&/^\/api\/modules\/qwen\/(start|stop)$/.test(url.pathname)){
    if(!(await manager.configuration()).installed.includes('qwen'))return errorJson(response,404,'请先启用Qwen3配音工作台');
    const action=url.pathname.endsWith('/start')?'start':'stop';await qwenRuntime[action]();
    return sendJson(response,200,{accepted:true,action,module:await moduleState(TOOL_MODULES.qwen)});
  }
  const moduleActionMatch = url.pathname.match(/^\/api\/modules\/(visual|tts)\/(start|stop)$/);
  if (request.method === "POST" && moduleActionMatch) {
    const module = TOOL_MODULES[moduleActionMatch[1]];
    const action = moduleActionMatch[2];
    const current = await moduleState(module);
    if (!current.installed) return errorJson(response, 404, `${module.name}未安装或路径已移动`);
    // TTS may be loading or wedged before its HTTP port is available. Its stop
    // script validates ownership of the supervisor PID; HTTP isn't a stop gate.
    if (current.phase === "unknown" && !(action === "stop" && module.id === "tts")) return errorJson(response, 503, "暂时无法确认服务状态，请稍后重试");
    if ((action === "start" && current.running === true) || (action === "stop" && current.running === false && module.id !== "tts")) {
      return sendJson(response, 200, { accepted: false, module: current });
    }
    if(action==='stop'){await creativePreflight(module.id);if(module.id==='visual')await localGeneration.check();}
    if(action==='start'&&module.id==='visual')await localGeneration.start();
    await runModuleAction(module, action);
    if(action==='stop'&&module.id==='visual')await localGeneration.stop();
    const updated = action === "stop" ? await moduleState(module) : { ...current, phase: "starting" };
    return sendJson(response, action === "stop" ? 200 : 202, { accepted: true, action, module: updated });
  }


  if(/^\/api\/(?:assets|sources|exclusions|scan|ai|retrieval|search|scenes|basket|final-cut|system|index-failures)(?:\/|$)/.test(url.pathname))return manager.proxy(request,response,'media');
  return errorJson(response,404,'接口不存在');
}
const server=createServer(async(request,response)=>{
  try{
    const url=new URL(request.url,`http://127.0.0.1:${PORT}`);
    if(url.pathname.startsWith('/api/'))return await handleApi(request,response,url);
    // Static program assets contain no user data. A normal top-level visit
    // from a browser/new tab may carry Sec-Fetch-Site: cross-site; API access
    // remains strictly same-origin above, including every proxied request.
    if(![`127.0.0.1:${PORT}`,`localhost:${PORT}`].includes(request.headers.host))return errorJson(response,403,'仅供本机使用');
    if(!['GET','HEAD'].includes(request.method))return errorJson(response,405,'不支持此操作');
    const name=decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname);
    if(!/^\/[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(name))return errorJson(response,404,'文件不存在');
    const owner=componentAssetOwner(name.slice(1));
    if(owner&&await componentUpdateLocked(DATA_ROOT,owner))return errorJson(response,503,'此工作台正在独立升级，请稍后重新载入');
    const component=owner?await resolveComponent(APP_ROOT,DATA_ROOT,owner):{root:APP_ROOT};
    await staticFile(response,path.join(component.root,'public',name),request.method);
  }catch(e){console.error(e.message);if(!response.headersSent)errorJson(response,e.statusCode||(e.code==='ENOENT'?404:500),e.message);else response.destroy(e);}
});
server.listen(PORT,HOST,()=>{
  stat(path.join(DATA_ROOT,'Music/watch.enabled')).then(async s=>{
    if(s.isFile())(await musicRuntimeForHost()).wake();
  }).catch(e=>{if(e.code!=='ENOENT')console.error('音乐目录续建暂不可用',e.message)});
  console.log(`导演工具箱入口 v${APP_RELEASE.version} · http://${HOST}:${PORT}`);
  manager.configuration().then(c=>{if(c.installed.includes('media'))return manager.ensure('media');}).catch(e=>console.error('素材后台未能启动，其他工作台可继续使用：'+e.message));
});
// Closing/reloading the shell never terminates the independent data owners.
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{server.close(()=>process.exit(0));server.closeIdleConnections();});
