import {resolveComponent,componentUpdateLocked} from './component-runtime.mjs';
import {spawn} from 'node:child_process';
import {access,mkdir,open,readFile} from 'node:fs/promises';
import path from 'node:path';
import {request as httpRequest} from 'node:http';
import {homedir} from 'node:os';
import {SERVICE_IDS,readRecord,alive,atomicJson} from './workbench-service.mjs';

export const WORKBENCHES=[
  {id:'media',name:'素材检索',description:'本机素材目录、镜头与文字索引',entry:'media-server.mjs'},
  {id:'subtitles',name:'Final Cut 字幕',description:'音频识别接力、逐句校对与字幕回传',entry:'subtitle-server.mjs'},
  {id:'copywriting',name:'宣传片文案',description:'文案项目、草稿、对话与版本',entry:'copy-server.mjs'},
  {id:'visual',name:'可视化导演',description:'剧本、分镜与制作任务'},
  {id:'tts',name:'TTS 配音',description:'本机声音克隆与配音'},
  {id:'replication',name:'视频分镜复刻',description:'Gemini网页分析、镜头设计与Codex项目文件互通'},
  {id:'qwen',name:'Qwen3 配音',description:'独立本机 Qwen3 声音克隆与配音'},
  {id:'storyboard',name:'分镜创作',description:'独立后台，工具箱内编辑分镜、故事板与拍摄计划'}
];
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
export class WorkbenchManager {
  constructor({appRoot,dataRoot=process.env.DIRECTOR_DATA_ROOT||path.join(homedir(),'Library/Application Support/DirectorToolbox'),port=4312,env=process.env}={}){
    this.appRoot=appRoot;this.dataRoot=dataRoot;this.env=env;this.port=port;
    this.directory=env.DIRECTOR_SERVICE_DIR||path.join(dataRoot,'Services');
    this.file=path.join(dataRoot,'workbenches.json');this.starting=new Map();this.configChain=Promise.resolve();this.readyRecords=new Map();this.disabling=new Set();
  }
  async configuration(){
    try{const c=JSON.parse(await readFile(this.file,'utf8'));if(c.version!==1||!Array.isArray(c.installed)||c.installed.some(id=>!WORKBENCHES.some(w=>w.id===id)))throw Error('工作台安装配置无效');return this.env.DIRECTOR_AVAILABLE_COMPONENTS?{...c,available:[...new Set([...this.env.DIRECTOR_AVAILABLE_COMPONENTS.split(','),...c.installed])]}:c;}
    catch(e){if(e.code!=='ENOENT')throw e;}
    if(this.env.DIRECTOR_INSTALLED_WORKBENCHES!==undefined){const ids=this.env.DIRECTOR_INSTALLED_WORKBENCHES.split(',').filter(Boolean);if(ids.some(id=>!WORKBENCHES.some(w=>w.id===id)))throw Error('工作台选项无效');return {version:1,installed:ids,configured:true};}
    // Upgrade in place retains all workbenches; a clean computer enters the
    // selection screen without initializing a media catalogue or any model.
    let existing=false;try{await access(this.env.DIRECTOR_CACHE_ROOT?path.join(this.env.DIRECTOR_CACHE_ROOT,'library.json'):path.join(this.dataRoot,'DirectorMediaAssistant/cache/library.json'));existing=true;}catch(e){if(e.code!=='ENOENT')throw e;}
    return {version:1,installed:existing?WORKBENCHES.map(w=>w.id):[],configured:existing};
  }
  async configure(ids,{canRemoveExternal=async()=>false}={}){
    if(!Array.isArray(ids)||ids.some(id=>!WORKBENCHES.some(w=>w.id===id)))throw Object.assign(Error('请选择有效工作台'),{statusCode:400});
    const work=this.configChain.catch(()=>{}).then(async()=>{
      const previous=await this.configuration();if(previous.available&&ids.some(id=>!previous.available.includes(id)))throw Object.assign(Error('此安装包尚未包含该工作台的模型环境，请安装对应组件包后启用'),{statusCode:409});const removed=previous.installed.filter(id=>!ids.includes(id));
      for(const id of removed){
        if(!SERVICE_IDS.includes(id)){if(!await canRemoveExternal(id))throw Object.assign(Error('请先保存并停止该工作台，再修改选择'),{statusCode:409});}
        else {const s=await this.state(id);if(s.phase!=='stopped'&&!s.stoppable)throw Object.assign(Error('此工作台仍有任务，请先保存编辑并完成安全暂停'),{statusCode:409});}
      }
      const stopped=[];for(const id of removed)this.disabling.add(id);
      try{
        for(const id of removed.filter(id=>SERVICE_IDS.includes(id))){await this.stop(id);stopped.push(id);}
        const next={version:1,installed:[...new Set(ids)],configured:true};await mkdir(this.dataRoot,{recursive:true});await atomicJson(this.file,next);return next;
      }catch(e){for(const id of removed)this.disabling.delete(id);for(const id of stopped)await this.ensure(id).catch(()=>{});throw e;}
      finally{for(const id of removed)this.disabling.delete(id);}
    });this.configChain=work;return work;
  }
  async health(record){
    const response=await fetch(`http://127.0.0.1:${record.port}/__service/health`,{headers:{'X-Director-Service':record.token},signal:AbortSignal.timeout(1500)});
    if(!response.ok)throw Error('工作台身份核验失败');const h=await response.json();if(h.id!==record.id||h.pid!==record.pid)throw Error('工作台身份不符');return h;
  }
  async state(id){
    if(!SERVICE_IDS.includes(id))return null;
    const r=await readRecord(this.directory,id);if(!r||!alive(r.pid))return {id,running:false,phase:'stopped'};
    try{const h=await this.health(r);return {...h,running:h.phase==='ready'};}catch(e){return {id,running:false,phase:'unknown',error:e.message};}
  }
  async ensure(id){
    if(await componentUpdateLocked(this.dataRoot,id))throw Object.assign(Error('此工作台正在独立升级，请稍后重试；其他工作台继续运行'),{statusCode:503});
    if(this.disabling.has(id))throw Object.assign(Error('此工作台正在停用，请稍后重试'),{statusCode:409});
    if(!(await this.configuration()).installed.includes(id))throw Object.assign(Error('此工作台未安装，请到设置中选择工作台'),{statusCode:404});
    if(!SERVICE_IDS.includes(id))throw Error('此工作台使用独立启动器');
    if(this.starting.has(id))return this.starting.get(id);
    const task=this.start(id);this.starting.set(id,task);try{return await task;}finally{this.starting.delete(id);}
  }
  async start(id){
    let record=await readRecord(this.directory,id);
    if(record&&alive(record.pid)){
      const cached=this.readyRecords.get(id);
      if(cached?.token===record.token&&cached.pid===record.pid&&Date.now()-cached.checked<30000)return record;
      const h=await this.health(record);if(h.phase==='ready'){this.readyRecords.set(id,{...record,checked:Date.now()});return record;}if(h.phase!=='starting')throw Error(h.error||'工作台需要重试启动');
    }else{
      const component=await resolveComponent(this.appRoot,this.dataRoot,id);
      await mkdir(this.directory,{recursive:true,mode:0o700});
      const log=await open(path.join(this.directory,`${id}.log`),'a',0o600);
      try{
        const definition=WORKBENCHES.find(w=>w.id===id),child=spawn(process.execPath,[path.join(component.root,'src',definition.entry)],{
          cwd:this.env.DIRECTOR_WORKER_CWD||process.cwd(),detached:true,stdio:['ignore',log.fd,log.fd],
          env:{...this.env,DIRECTOR_SERVICE_DIR:this.directory,DIRECTOR_DATA_ROOT:this.dataRoot,DIRECTOR_PUBLIC_PORT:String(this.port),DIRECTOR_COMPONENT_ROOT:component.root,DIRECTOR_COMPONENT_ID:id,PYTHONDONTWRITEBYTECODE:'1'}
        });await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject);});child.unref();
      }finally{await log.close();}
    }
    const until=Date.now()+45000;
    while(Date.now()<until){
      record=await readRecord(this.directory,id);if(record&&alive(record.pid)){try{const h=await this.health(record);if(h.phase==='ready'){this.readyRecords.set(id,{...record,checked:Date.now()});return record;}if(h.phase==='error')throw Error(h.error);}catch(e){if(!['ECONNREFUSED','UND_ERR_CONNECT_TIMEOUT'].includes(e.cause?.code)&&e.message!=='fetch failed')throw e;}}
      await delay(100);
    }
    throw Object.assign(Error('此工作台启动超时；其他工作台继续运行，请查看该模块日志'),{statusCode:503});
  }
  async stop(id){
    this.readyRecords.delete(id);
    if(!SERVICE_IDS.includes(id))throw Error('未知独立后台');
    const r=await readRecord(this.directory,id);if(!r||!alive(r.pid))return {stopped:true};await this.health(r);
    const response=await fetch(`http://127.0.0.1:${r.port}/__service/stop`,{method:'POST',headers:{'X-Director-Service':r.token},signal:AbortSignal.timeout(5000)});
    const data=await response.json();if(!response.ok)throw Object.assign(Error(data.error),{statusCode:response.status});
    for(let i=0;i<100;i++){const current=await readRecord(this.directory,id);if(!current||current.pid!==r.pid||!alive(r.pid))return {stopped:true};await delay(50);}
    throw Error('工作台仍在安全退出，未强制结束');
  }
  async proxy(request,response,id){
    const r=await this.ensure(id);
    return new Promise((resolve,reject)=>{
      const headers={...request.headers,'x-director-service':r.token};delete headers.connection;delete headers['proxy-connection'];delete headers.upgrade;
      const upstream=httpRequest({hostname:'127.0.0.1',port:r.port,path:request.url,method:request.method,headers,agent:false},incoming=>{
        response.writeHead(incoming.statusCode,incoming.headers);incoming.pipe(response);incoming.on('end',resolve);incoming.on('error',reject);
      });
      upstream.on('error',reject);upstream.setTimeout(35*60*1000,()=>upstream.destroy(Error('工作台请求超时')));
      response.on('close',()=>upstream.destroy());request.on('aborted',()=>upstream.destroy());request.pipe(upstream);
    });
  }
  async json(id,endpoint){
    const r=await this.ensure(id);const response=await fetch(`http://127.0.0.1:${r.port}${endpoint}`,{headers:{'Host':`127.0.0.1:${this.port}`,'X-Director-Service':r.token},signal:AbortSignal.timeout(8000)});
    const result=await response.json();if(!response.ok)throw Error(result.error||'后台请求失败');return result;
  }
}
