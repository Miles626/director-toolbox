// Independent, durable subtitle-only relay. No FilmVault, Notion or model APIs.
import {mkdir,readFile,writeFile,readdir,rename,lstat,realpath} from 'node:fs/promises';
import path from 'node:path';
import {randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import {readSubtitleDocument} from './subtitle-document.mjs';
const fail=(text,statusCode=400)=>{throw Object.assign(Error(text),{statusCode});};
const uuid=x=>typeof x==='string'&&/^[a-f0-9-]{36}$/.test(x);
const final=new Set(['completed','cancelled']);
const nextStates={queued:['prepared'],prepared:['submitted'],submitted:['result-ready'],'result-ready':['completed']};
export function validateRelayProgress(input,job){
  if(!input||!['transfer','upload','recognition','download'].includes(input.phase))fail('接力进度阶段无效');
  if(input.basis==='unknown')return{phase:input.phase,basis:'unknown'};
  if(input.basis!=='bytes'||!['transfer','download'].includes(input.phase)||!Number.isSafeInteger(input.completed)||!Number.isSafeInteger(input.total)||input.total<=0||input.completed<0||input.completed>input.total||input.total>(input.phase==='transfer'?67108864:600000))fail('接力字节进度无效');
  if(input.phase==='transfer'&&input.total!==job.audio.bytes)fail('接力音轨大小不一致');
  return{phase:input.phase,basis:'bytes',completed:input.completed,total:input.total};
}
export function tingwuResultURL(value){try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&u.hostname==='prod-new-tingwu-saas-common-shanghai-temp-resource.oss-cn-shanghai.aliyuncs.com'&&u.pathname.startsWith('/tingwu/prod/export_result/');}catch{return false;}}
export class SubtitleTingwu {
  constructor(studio,appRoot){this.studio=studio;this.appRoot=appRoot;this.root=studio?.root?path.join(studio.root,'_tingwu-relay'):null;this.locks=new Map();this.seen=0;}
  async locked(key,fn){const p=this.locks.get(key)||Promise.resolve(),n=p.catch(()=>{}).then(fn);this.locks.set(key,n);try{return await n;}finally{if(this.locks.get(key)===n)this.locks.delete(key);}}
  async init(){return this.locked('init',async()=>{await mkdir(this.root,{recursive:true,mode:0o700});if(await realpath(this.root)!==this.root)fail('接力目录不安全',403);const file=path.join(this.root,'secret');try{if((await lstat(file)).isSymbolicLink())fail('接力凭据不安全',403);const token=(await readFile(file,'utf8')).trim();if(!/^[a-f0-9]{64}$/.test(token))fail('接力凭据损坏',503);return token;}catch(error){if(error.code!=='ENOENT')throw error;const token=randomBytes(32).toString('hex');await writeFile(file,token,{flag:'wx',mode:0o600});return token;}});}
  async authenticate(header){const expected=await this.init(),token=String(header||'').replace(/^Bearer /,'');if(!/^[a-f0-9]{64}$/.test(token)||!timingSafeEqual(Buffer.from(token),Buffer.from(expected)))fail('独立接力身份校验失败',403);}
  async read(id){if(!uuid(id))fail('接力编号无效');await this.init();const file=path.join(this.root,`${id}.json`);if((await lstat(file)).isSymbolicLink())fail('接力文件不安全',403);const j=JSON.parse(await readFile(file,'utf8'));if(j.id!==id||!uuid(j.projectId)||!['queued','prepared','submitted','result-ready','completed','cancelled','paused'].includes(j.state))fail('接力记录损坏',409);return j;}
  async write(j){const temp=path.join(this.root,`${j.id}-${randomUUID()}.tmp`);j.updatedAt=new Date().toISOString();await writeFile(temp,JSON.stringify(j),{flag:'wx',mode:0o600});await rename(temp,path.join(this.root,`${j.id}.json`));return j;}
  async all(){await this.init();const jobs=[];for(const name of await readdir(this.root))if(/^[a-f0-9-]{36}\.json$/.test(name)){jobs.push(await this.read(name.slice(0,-5)));}return jobs.sort((a,b)=>b.createdAt.localeCompare(a.createdAt));}
  view(j){const {owner,result,...rest}=j;return{...rest,...(result?{resultSummary:{name:result.name,count:result.cues.length}}:{})};}
  async status(projectId){await this.studio.get(projectId);const jobs=(await this.all()).filter(j=>j.projectId===projectId).map(j=>this.view(j));return{connected:Date.now()-this.seen<90000,lastSeenAt:this.seen,jobs};}
  async create(input){return this.locked('create',async()=>{const p=await this.studio.get(input.projectId);if(p.revision!==input.baseRevision)fail('字幕版本已变化',409);if(input.confirmUpload!==true)fail('需要确认本次音频上传至通义听悟');if(!p.audioAsset)fail('请先保存本次对照音频');const audio=await this.studio.audioFile(p.id,p.audioAsset.id,'info');if(audio.sha256!==p.audioAsset.sha256)fail('音频校验不一致',409);
    if((await this.all()).some(j=>j.projectId===p.id&&!final.has(j.state)))fail('此字幕项目已有未结束接力；请继续或取消原任务',409);
    const id=randomUUID();return this.view(await this.write({id,projectId:p.id,projectName:p.name,baseRevision:p.revision,sourceName:p.sourceName,rangeStart:p.rangeStart,tcStart:p.tcStart,fps:p.fps,audioName:p.audioName,audio,remoteTitle:`director-subtitle-${id}`,state:'queued',createdAt:new Date().toISOString(),consentAt:new Date().toISOString(),message:'等待独立接力扩展接收'}));
  });}
  async control(id,input){return this.locked(id,async()=>{const j=await this.read(id);await this.studio.get(j.projectId);if(input.action==='cancel'){if(final.has(j.state))return this.view(j);j.state='cancelled';j.message='本机已停止；听悟端已提交的音频和任务不会自动删除';}
    else if(input.action==='resume'){if(j.state!=='paused')fail('任务没有暂停',409);j.state=j.resumeState;j.message='已恢复，仅接续原任务，不重新提交';delete j.resumeState;}
    else if(input.action==='consumed'){const p=await this.studio.get(j.projectId);if(j.state!=='result-ready'||!j.result||p.documents?.recognition?.file!==j.result.file||p.audioAsset?.id!==j.audio.id)fail('尚未确认导入此任务结果',409);j.state='completed';j.message='识别字幕已确认导入，FCP 尚需单独发送';}
    else fail('未知接力操作');return this.view(await this.write(j));});}
  async result(id){const j=await this.read(id);await this.studio.get(j.projectId);if(!j.result||!['result-ready','completed'].includes(j.state))fail('识别结果尚未取回',409);return{job:this.view(j),document:j.result};}
  async native(input){
    if(!input||!['ping','poll','claim','checkpoint','audio','result'].includes(input.action))fail('未知本机接力操作');
    if(input.action==='ping'||input.action==='poll'){this.seen=Date.now();if(input.action==='ping')return{ok:true};return{jobs:(await this.all()).filter(j=>!final.has(j.state)&&j.state!=='paused').map(j=>({id:j.id,projectId:j.projectId,state:j.state,remoteTitle:j.remoteTitle,owned:j.owner===input.clientId}))};}
    if(!uuid(input.clientId))fail('接力实例编号无效');
    return this.locked(input.id,async()=>{const j=await this.read(input.id);if(final.has(j.state)||j.state==='paused')fail('接力已停止或暂停',409);await this.studio.get(j.projectId);
      if(input.action==='claim'){if(j.owner&&j.owner!==input.clientId)fail('任务由另一个 Chrome 实例接收，请回到原实例',409);j.owner=input.clientId;await this.write(j);return this.view(j);}
      if(j.owner!==input.clientId)fail('未持有此任务',403);
      if(input.action==='audio'){if(!['queued','prepared'].includes(j.state))fail('任务已提交，不能再次读取上传音轨',409);return this.studio.audioFile(j.projectId,j.audio.id,'read',{offset:input.offset,length:393216});}
      if(input.action==='checkpoint'){
        if(input.expected!==j.state)fail('接力状态已变化',409);
        if(input.state==='paused'){j.resumeState=j.state;j.state='paused';}
        else if(input.state!==j.state){if(!nextStates[j.state]?.includes(input.state)||input.state==='result-ready'||input.state==='completed')fail('不允许跳过接力阶段',409);j.state=input.state;if(j.state==='submitted')j.submitIntentAt=new Date().toISOString();}
        if(input.resultURL!==undefined){const u=new URL(input.resultURL);if(u.origin!=='https://tingwu.aliyun.com'||!u.pathname.startsWith('/doc/transcripts/')||u.username||u.password)fail('听悟记录地址无效');j.resultURL=u.href;j.recordLocatedAt||=new Date().toISOString();}
        if(input.progress!==undefined){j.progress=validateRelayProgress(input.progress,j);j.progressUpdatedAt=new Date().toISOString();}
        j.message=String(input.message||'').slice(0,300);await this.write(j);return this.view(j);
      }
      if(input.action==='result'){
        if(j.state==='result-ready')return this.view(j);if(j.state!=='submitted')fail('识别任务尚未提交',409);
        if(input.filename!==`DirectorSubtitle/${j.remoteTitle}.srt`)fail('下载字幕与接力编号不匹配');
        const d=await readSubtitleDocument(this.appRoot,{name:`${j.remoteTitle}.srt`,base64:input.base64});if(!d.cues?.length||d.cues.some(c=>c.end>j.audio.duration+.1))fail('字幕时间超出本次音轨，请手动核对');
        const p=await this.studio.get(j.projectId),file=`${randomUUID()}.srt`;await this.studio.saveDocument(p.id,file,input.base64,p.revision);
        j.result={...d,file};j.state='result-ready';j.resultReadyAt=new Date().toISOString();j.message=`已取回 ${d.cues.length} 句，等待在工作台确认导入；未覆盖现有字幕`;return this.view(await this.write(j));
      }
    });
  }
}
