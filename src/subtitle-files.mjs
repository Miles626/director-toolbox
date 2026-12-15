import {spawn} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
export class IsolatedSubtitleStudio{
  constructor(root,{timeout=7000}={}){this.root=path.resolve(root);this.timeout=timeout;this.locks=new Map();}
  call(method,args=[],root=this.root){return new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,[fileURLToPath(new URL('./subtitle-files-worker.mjs',import.meta.url))],{stdio:['pipe','pipe','ignore']});let output='',done=false;
    const finish=(error,value)=>{if(done)return;done=true;clearTimeout(timer);error?reject(error):resolve(value);};
    const timer=setTimeout(()=>{child.kill('SIGKILL');finish(Object.assign(new Error('项目目录读取超时，请检查 macOS 文件夹权限或磁盘连接；未停止其他工作台'),{statusCode:503}));},(method==='audioFile'&&args[2]==='finish')||(method==='audioIntake'&&args[2]==='import')?120000:this.timeout);
    child.on('error',()=>finish(new Error('字幕文件辅助进程无法启动')));
    // Pipe chunks may split a multibyte UTF-8 character; decode as a stream.
    child.stdout.setEncoding('utf8');
    child.stdout.on('data',c=>{output+=c;if(output.length>1800000){child.kill();finish(new Error('字幕响应过大'));}});
    child.on('close',()=>{if(done)return;try{const data=JSON.parse(output);finish(data.error?Object.assign(new Error(data.error),{statusCode:data.statusCode}):null,data.result);}catch{finish(new Error('字幕文件辅助进程响应无效'));}});
    child.stdin.on('error',()=>{});child.stdin.end(JSON.stringify({root,method,args}));
  });}
  async list(){
    const base=await this.call('listOnlyRoot'),workspaces=await this.call('workspaces');
    const results=await Promise.all(workspaces.map(async folder=>{try{return await this.call('listOnlyRoot',[],path.join(folder,'字幕/工程/字幕工程'));}catch(error){return{projects:[],warnings:[`${folder}：${error.message}`]};}}));
    const projects=[...base.projects],warnings=[...base.warnings];
    for(const result of results){warnings.push(...result.warnings);for(const p of result.projects)if(projects.some(old=>old.id===p.id))warnings.push(`项目编号重复 ${p.id}，请保留文件并检查目录`);else projects.push(p);}
    return{projects:projects.sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)),warnings,workspaces};
  }
  async locked(key,work){const prev=this.locks.get(key)||Promise.resolve(),next=prev.catch(()=>{}).then(work);this.locks.set(key,next);try{return await next;}finally{if(this.locks.get(key)===next)this.locks.delete(key);}}
  get(id){return this.call('get',[id]);}folder(id){return this.call('folder',[id]);}
  workspaces(){return this.call('workspaces');}
  create(input){return this.call('create',[input]);}
  save(id,input){return this.locked(id,()=>this.call('save',[id,input]));}
  setLifecycle(id,input){return this.locked(id,()=>this.call('setLifecycle',[id,input]));}
  saveDocument(id,file,base64,baseRevision){return this.locked(id,()=>this.call('saveDocument',[id,file,base64,baseRevision]));}
  audioFile(id,asset,operation,input){return this.locked(`audio:${id}:${asset}`,()=>this.call('audioFile',[id,asset,operation,input]));}
  audioIntake(id,ticket,operation,input){return this.locked(`intake:${id}:${ticket}`,()=>this.call('audioIntake',[id,ticket,operation,input]));}
  registerWorkspace(folder){return this.locked('registry',()=>this.call('registerWorkspace',[folder]));}
  forgetWorkspace(folder){return this.locked('registry',()=>this.call('forgetWorkspace',[folder]));}
  startFiles(id,operation,input){return this.locked('registry',()=>this.call('startFiles',[id,operation,input]));}
  saveReferenceFrame(id,frame,data){return this.call('saveReferenceFrame',[id,frame,data]);}
  readReferenceFrame(id){return this.call('readReferenceFrame',[id]);}
  frameExportPath(id,ticket){return this.call('frameExportPath',[id,ticket]);}
  handoffPaths(id,ticket){return this.call('handoffPaths',[id,ticket]);}
  handoffFile(id,ticket,operation,contents){return this.call('handoffFile',[id,ticket,operation,contents]);}
}
