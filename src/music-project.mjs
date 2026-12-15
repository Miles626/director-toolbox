import {mkdir,readFile,writeFile,rename,readdir,realpath} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {CodexRPC,readOnlyConfig} from './music-rpc.mjs';
import {desktop,manual} from './desktop-gate.mjs';

function requireThat(ok,message){if(!ok)throw Object.assign(Error(message),{statusCode:409})}
const uuid=x=>typeof x==='string'&&/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(x);
const safe=t=>['idle','notLoaded'].includes(t.status?.type??t.status);
export function projectService(dir,make=opts=>new CodexRPC(opts),probe=desktop){
 const root=join(dir,'配乐项目');
 let client,session,working,expiry,lock=false;
 const location=id=>join(root,id);
 async function save(p){
   const folder=location(p.id);
   await mkdir(folder,{recursive:true,mode:0o700});
   requireThat(await realpath(folder)===folder,'项目路径无效');
   const tmp=join(folder,randomUUID()+'.tmp');
   p.revision++;p.updated=Date.now();
   await writeFile(tmp,JSON.stringify(p),{mode:0o600,flag:'wx'});
   await rename(tmp,join(folder,'project.json'));return p;
 }
 async function read(id){
   requireThat(uuid(id),'请先选择配乐项目');
   const file=join(location(id),'project.json');
   requireThat(await realpath(file)===file,'项目记录不可用');
   const p=JSON.parse(await readFile(file,'utf8'));requireThat(p.id===id,'项目编号不符');return p;
 }
 async function list(){
   await mkdir(root,{recursive:true,mode:0o700});const rows=[];
   for(const id of (await readdir(root)).filter(uuid)){
     try{const {title,updated,thread}=await read(id);rows.push({id,title,updated,thread:thread?.id})}catch{}
   }
   return rows.sort((a,b)=>b.updated-a.updated);
 }
 function close(){
   clearTimeout(expiry);
   const old=client;client=null;session=null;working=null;old?.stop();
 }
 function lease(){
   clearTimeout(expiry);expiry=setTimeout(close,300000);expiry.unref();
 }
 function verify(args){
   if(!session||probe(session.pid)!==session.pid){close();throw Error(manual)}
   requireThat(args.key===session.key&&args.id===session.id,'请手动重新连接当前配乐项目');
   lease();
 }
 async function connect(p){
   requireThat(!working,'请先结束当前对话回合');close();
   const pid=probe();requireThat(pid,manual);
   const rpc=make({cwd:location(p.id)});
   client=rpc;session={pid,key:randomUUID(),id:p.id};
   rpc.listeners.add((method,data)=>{
     if(client!==rpc)return;
     if(method==='disconnected'){close();return}
     if(!working||data.threadId!==working.thread)return;
     if(method==='item/agentMessage/delta')working.text+=data.delta||'';
     if(method==='turn/completed')working=null;
   });
   try{
     await rpc.start();
     const a=await rpc.call('account/read',{refreshToken:false});
     requireThat(a.account?.type==='chatgpt','请在 ChatGPT 中登录。不会使用 API 密钥。');
     requireThat(probe(pid)===pid&&client===rpc,manual);lease();
     return {key:session.key};
   }catch(err){close();throw err}
 }
 async function chat(a,p){
   if(a.action==='connect')return connect(p);
   verify(a);
   const rpc=client;
   const call=(op,params)=>{verify(a);return rpc.call(op,params)};
   if(a.action==='listen'){
     if(!p.thread)return {messages:[]};
     const result=await call('thread/turns/list',{threadId:p.thread.id,limit:20,sortDirection:'desc',itemsView:'full'});
     const rows=result.data||[];
     const messages=rows.slice().reverse().flatMap(t=>(t.items||[]).filter(i=>['userMessage','agentMessage'].includes(i.type)).map(i=>({
       role:i.type==='userMessage'?'你':'Codex',text:(i.text||(i.content||[]).map(x=>x.text||'').join('\n')).slice(0,22000)
     })));
     return {messages,live:working?.text,busy:!!working||rows[0]?.status==='inProgress',last:rows[0]?.id||'',error:rows[0]?.error?.message};
   }
   if(a.action==='stopChat'){
     requireThat(working?.turn,'当前没有从这里发起的回合');
     return call('turn/interrupt',{threadId:working.thread,turnId:working.turn});
   }
   requireThat(!working,'已有对话正在处理，请等待');
   if(a.action==='find'){
     const q=String(a.term||'').trim();requireThat(q.length>=2,'请输入项目或对话关键词');
     const r=await call('thread/list',{searchTerm:q.slice(0,100),archived:false,limit:30,sourceKinds:['cli','vscode','appServer','exec']});
     const options=r.data.filter(t=>!t.ephemeral&&uuid(t.id)).map(t=>({id:t.id,title:t.name||t.preview?.slice(0,45)||'未命名对话',ready:safe(t)}));
     session.options=options;return {options};
   }
   if(a.action==='newChat'||a.action==='bind'){
     requireThat(!p.thread,'请先解除当前绑定');
     if(a.action==='bind'){
       const t=session.options?.find(x=>x.id===a.thread);
       requireThat(t?.ready,'请在搜索结果中选择空闲对话');
       requireThat(!(await list()).some(x=>x.thread===t.id),'此会话已绑定其他配乐项目');
       const r=await call('thread/read',{threadId:t.id,includeTurns:false});
       requireThat(safe(r.thread),'该对话正在运行');p.thread={id:t.id,title:t.title};
     }else{
       const r=await call('thread/start',{cwd:location(p.id),...readOnlyConfig(),approvalPolicy:'never',ephemeral:false});
       const title='配乐 · '+p.title;
       p.thread={id:r.thread.id,title};
       await call('thread/name/set',{threadId:p.thread.id,name:title});
     }
     return save(p);
   }
   requireThat(a.action==='send'&&p.thread&&a.thread===p.thread.id,'请先绑定对话');
   const text=String(a.text||'').trim();requireThat(text&&text.length<=24000,'消息应在 1 到 24000 字以内');
   const threadId=p.thread.id;
   const meta=await call('thread/read',{threadId,includeTurns:false});
   requireThat(safe(meta.thread),'请等另一个窗口的对话结束');
   const last=(await call('thread/turns/list',{threadId,limit:1,sortDirection:'desc',itemsView:'full'})).data[0];
   requireThat(last?.status!=='inProgress'&&(last?.id||'')===a.last,'对话已变化或正在进行，请先刷新再核对内容');
   requireThat(uuid(a.token)&&p.lastRequest!==a.token,'该消息已提交，请刷新对话');
   await call('thread/resume',{threadId,...readOnlyConfig(),approvalPolicy:'never'});
   p.lastRequest=a.token;await save(p);
   const w=working={thread:threadId,text:''};
   try{
     const r=await call('turn/start',{threadId,approvalPolicy:'never',sandboxPolicy:{type:'readOnly',networkAccess:false},input:[{type:'text',text:'配乐创作讨论。仅根据这条对话中的文字答复，不调用工具、不访问文件、不上传或生成音频。\n'+text}]});
     w.turn=r.turn.id;return {accepted:true,revision:p.revision};
   }catch(e){working=null;close();throw e}
 }
 async function handle(a){
   if(a.action==='list')return {projects:await list(),available:!!probe()};
   if(a.action==='get')return read(a.id);
   requireThat(!lock,'项目正在同步，请稍后重试');lock=true;
   try{
     if(a.action==='create'){
       const title=String(a.title||'').trim();
       requireThat(title.length&&title.length<81,'请输入 1 到 80 字的片名');
       return save({id:randomUUID(),title,revision:0,notes:{},thread:null});
     }
     const p=await read(a.id);
     if(a.action==='disconnect'){if(session?.id===p.id&&session.key===a.key)close();return {}}
     if(a.action==='save'||a.action==='unbind'){
       requireThat(a.revision===p.revision,'项目已在别处更新，请重新载入');
       if(a.action==='unbind'){requireThat(!working,'请等待本轮结束');p.thread=null;if(session?.id===p.id)close()}
       else{requireThat(a.notes&&JSON.stringify(a.notes).length<300000,'项目记录过长');p.notes=a.notes}
       return save(p);
     }
     return await chat(a,p);
   }finally{lock=false}
 }
 return {handle,close,busy:()=>!!working};
}
