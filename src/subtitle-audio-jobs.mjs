import {randomUUID,randomBytes,timingSafeEqual} from 'node:crypto';
import {SUBTITLE_RATES,subtitleTime} from '../public/subtitle-core.mjs';
import {mergeSubtitleXml} from './subtitle-xml.mjs';
import {fcpFolderKey} from './subtitle-audio-start.mjs';
const fail=(message,statusCode=400)=>{throw Object.assign(Error(message),{statusCode});};
export function audioBinding(input){
  if(input.confirmed!==true||typeof input.sourceName!=='string'||!input.sourceName.trim()||input.sourceName.length>300||!Object.hasOwn(SUBTITLE_RATES,input.fps))fail('请确认来源项目、帧率和音频范围');
  const rangeStart=subtitleTime(input.rangeStart),tcStart=subtitleTime(input.tcStart),duration=subtitleTime(input.duration);
  if(!duration||duration>2090)fail('本次范围需大于零且不超过约 34 分钟，请分段识别');
  return{sourceName:input.sourceName.trim(),fps:input.fps,rangeStart,tcStart,duration,confirmed:true,method:input.method==='fcp-range'?'fcp-range':'manual'};
}
// Tokens and state survive backend restarts in the film's own task directory.
// Only one exact task-bound audio file is read, never the newest file in Downloads.
export class SubtitleAudioJobs{
  constructor(studio,{now=Date.now,appRoot,readContext=mergeSubtitleXml}={}){this.studio=studio;this.now=now;this.appRoot=appRoot;this.readContext=readContext;this.locks=new Map();}
  async lock(key,fn){const prev=this.locks.get(key)||Promise.resolve(),next=prev.catch(()=>{}).then(fn);this.locks.set(key,next);try{return await next;}finally{if(this.locks.get(key)===next)this.locks.delete(key);}}
  public(j){return{...j,token:undefined};}
  async create(input){return this.lock(input.projectId,async()=>{
    const p=await this.studio.get(input.projectId);if(p.revision!==input.baseRevision)fail('字幕项目版本已变化，请重新打开',409);
    if(p.cues.length||p.audioAsset)fail('为避免将新音频套到旧字幕，请新建一个字幕工程接收；原工程保留');
    const id=randomUUID(),token=randomBytes(24).toString('hex'),j={id,token,projectId:p.id,projectName:p.name,baseRevision:p.revision,state:'waiting',created:this.now(),fps:p.fps,tcStart:p.tcStart,rangeStart:p.rangeStart,expectedProject:p.sourceName};
    if(input.expectedIdentity){if(!/^[a-f0-9]{64}$/.test(input.expectedIdentity))fail('来源身份无效');j.expectedIdentity=input.expectedIdentity;}
    if(input.mode==='manual')j.binding=audioBinding(input.binding);
    if(input.mode==='manual')j.state='manual';
    Object.assign(j,await this.studio.audioIntake(p.id,id,'prepare',j));await this.studio.audioIntake(p.id,id,'update',j);return{...j};
  });}
  async action(id,input){return this.lock(id,async()=>{
    const j=await this.studio.audioIntake(input.projectId,id,'load');
    if(typeof input.token!=='string'||!/^[a-f0-9]{48}$/.test(input.token)||!timingSafeEqual(Buffer.from(input.token),Buffer.from(j.token)))fail('音频任务令牌无效',403);
    if(j.id!==id||j.projectId!==input.projectId)fail('音频任务来源不匹配',403);
    const persist=()=>this.studio.audioIntake(j.projectId,id,'update',j);
    if(input.action==='status')return this.public(j);
    if(input.action==='check'&&j.state==='ready')return this.public(j); // Native and browser can observe the same completion.
    if(input.action==='cancel'){if(j.state==='ready')fail('音频已经接收，未删除文件',409);j.state='cancelled';j.finishedAt=this.now();await persist();return this.public(j);}
    if(['cancelled','ready'].includes(j.state))fail('音频任务已结束，未重复导出或导入',409);
    if(this.now()-j.created>86400000)fail('音频任务已超过一天，请新建任务；文件保留',409);
    if(input.action==='claim'){if(j.claimed)fail('任务已领取，未重复操作 FCP',409);j.claimed=true;j.state='exporting';await persist();return this.public(j);}
    if(input.action==='progress'){
      const stages=['source','range','share','encode'];
      if(j.state!=='exporting'||!j.claimed||!stages.includes(input.phase))fail('音频进度状态无效',409);
      if(!j.progress||stages.indexOf(input.phase)>=stages.indexOf(j.progress.phase)){j.progress={phase:input.phase,updatedAt:this.now()};await persist();}
      return this.public(j);
    }
    if(input.action==='source-exported'){
      if(j.state!=='exporting'||typeof input.sourceName!=='string'||!input.sourceName.trim())fail('未开始音频来源核验',409);
      if(j.expectedProject&&input.sourceName!==j.expectedProject)fail('FCP 来源项目不一致');
      const source=await this.studio.audioIntake(j.projectId,id,'source'),meta=await this.readContext(this.appRoot,{operation:'audio-context',source,expectedName:input.sourceName});
      if(j.expectedIdentity&&fcpFolderKey(meta)!==j.expectedIdentity)fail('FCP 项目身份已变化，未将音频接入其他项目');
      const parse=tc=>{const m=/^(\d{2,3}):([0-5]\d):([0-5]\d):(\d{2})$/.exec(tc||'');if(!m||Number(m[4])>=Number(meta.fps))fail('选区时间码不匹配项目帧率');return Number(m[1])*3600+Number(m[2])*60+Number(m[3])+Number(m[4])/Number(meta.fps);};
      const start=parse(input.startTC)-meta.tcStart,end=Math.min(parse(input.endTC)-meta.tcStart,meta.projectDuration);
      if(start<0||start>=meta.projectDuration||end<=start)fail('选区超出当前项目，未猜测位置');
      j.binding=audioBinding({sourceName:input.sourceName,fps:meta.fps,rangeStart:Math.round(start*1e6)/1e6,tcStart:meta.tcStart,duration:Math.round((end-start)*1e6)/1e6,confirmed:true,method:'fcp-range'});j.width=meta.width;j.height=meta.height;j.progress={phase:'range',updatedAt:this.now()};await persist();return this.public(j);
    }
    if(input.action==='fallback'){j.state='manual';j.error=String(input.error||'请手动导出到本次路径').slice(0,500);await persist();return this.public(j);}
    if(input.action==='confirm-binding'){if(j.claimed&&j.state==='exporting')fail('请先等待自动导出完成或切换手动',409);j.binding=audioBinding(input.binding);j.state='manual';await persist();return this.public(j);}
    if(input.action!=='check')fail('未知音频任务操作');
    if(!j.binding)return this.public({...j,message:'请先确认选区起点、项目起始时间码和时长'});
    const probe=await this.studio.audioIntake(j.projectId,id,'probe');
    if(!probe||probe.bytes<44)return this.public({...j,message:'等待本次指定音频文件，不扫描其他目录'});
    if(!j.probe||probe.bytes!==j.probe.bytes||probe.mtime!==j.probe.mtime){j.probe={...probe,seen:this.now()};await persist();return this.public({...j,message:'文件已出现，等待写入稳定'});}
    if(this.now()-j.probe.seen<2500)return this.public({...j,message:'等待音频导出完成'});
    const p=await this.studio.get(j.projectId);
    if(p.audioBinding?.taskId===id&&p.audioAsset?.id===id){j.state='ready';j.revision=p.revision;j.audio=p.audioAsset;await persist();return this.public(j);}
    if(p.revision!==j.baseRevision)fail('接收期间工程已修改，未覆盖；请保留文件并新建接收工程',409);
    const audio=await this.studio.audioIntake(j.projectId,id,'import',probe);
    const rate=SUBTITLE_RATES[j.binding.fps],tolerance=Math.max(.05,rate[1]/rate[0]*1.1);
    if(Math.abs(audio.duration-j.binding.duration)>tolerance)fail(`音频时长 ${audio.duration} 秒与选区 ${j.binding.duration} 秒不符，未绑定工程，请核对导出范围`);
    const b=j.binding,saved=await this.studio.save(p.id,{baseRevision:p.revision,project:{...p,width:j.width||p.width,height:j.height||p.height,sourceName:b.sourceName,rangeStart:b.rangeStart,tcStart:b.tcStart,fps:b.fps,duration:audio.duration,audioName:`${b.sourceName} · 本次选区`,audioAsset:audio,audioBinding:{...b,taskId:id,audioId:audio.id,sha256:audio.sha256}}});
    j.state='ready';j.finishedAt=this.now();delete j.error;j.revision=saved.revision;j.audio=audio;j.message='本次音频已接收并绑定范围；未上传听悟';await persist();return this.public(j);
  });}
}
