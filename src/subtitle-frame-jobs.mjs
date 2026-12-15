import {randomUUID,randomBytes,timingSafeEqual} from 'node:crypto';
const fail=(message,statusCode=400)=>{throw Object.assign(new Error(message),{statusCode});};
export function pngFrame(dataUrl,project){
  if(typeof dataUrl!=='string'||!/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(dataUrl)||dataUrl.length>700000)fail('参考帧必须为小于 500 KB 的 PNG');
  const bytes=Buffer.from(dataUrl.slice(22),'base64');
  if(bytes.length<33||!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||bytes.toString('ascii',12,16)!=='IHDR')fail('参考帧 PNG 无效');
  const width=bytes.readUInt32BE(16),height=bytes.readUInt32BE(20);
  if(width<100||height<100||width>3840||height>3840||Math.abs(width/height-project.width/project.height)>.02)fail('参考帧宽高比与字幕项目不一致，未替换原图');
  return{bytes,width,height};
}
export class SubtitleFrameJobs{
  constructor(studio,{now=Date.now}={}){this.studio=studio;this.now=now;this.jobs=new Map();}
  async create(input){
    if(this.creating)fail('正在准备取帧任务，请稍后',409);this.creating=true;try{
    for(const [id,j]of this.jobs)if(this.now()-j.created>600000)this.jobs.delete(id);
    if(this.jobs.size>30)fail('取帧任务过多，请稍后再试',429);
    if([...this.jobs.values()].some(j=>['waiting','exporting'].includes(j.state)&&this.now()-j.created<180000))fail('已有取帧任务，请完成或取消后再发送',409);
    const p=await this.studio.get(input.projectId);if(p.revision!==input.baseRevision)fail('字幕项目已变化，请重新打开再取帧',409);
    const id=randomUUID(),token=randomBytes(24).toString('hex');
    const j={id,token,projectId:p.id,projectName:p.name,expectedProject:p.sourceName,baseRevision:p.revision,width:p.width,height:p.height,created:this.now(),state:'waiting',exportPath:await this.studio.frameExportPath(p.id,id)};
    this.jobs.set(id,j);return{id,token,state:j.state};
    }finally{this.creating=false;}
  }
  find(id,token){const j=this.jobs.get(id);if(!j)fail('取帧任务不存在或服务已重启，请重新发送',404);if(typeof token!=='string'||!/^[a-f0-9]{48}$/.test(token)||!timingSafeEqual(Buffer.from(token),Buffer.from(j.token)))fail('取帧令牌无效',403);if(this.now()-j.created>180000&&['waiting','exporting'].includes(j.state)){j.state='failed';j.error='取帧超时，原参考图未改动；请重新发送';}return j;}
  async action(id,input){
    const j=this.find(id,input.token);
    if(input.action==='claim'){if(j.state!=='waiting')fail('任务已被处理，未重复导出',409);j.state='exporting';return{...j,token:undefined};}
    if(input.action==='cancel'){if(j.state==='ready'||j.completing)fail('参考帧已接收或正在保存，不能取消',409);j.state='cancelled';return{state:j.state};}
    if(input.action==='fail'){if(j.state!=='exporting'||j.completing)fail('取帧状态已变化或正在保存',409);j.state='failed';j.error=String(input.error||'FCP 导出未完成').slice(0,400);}
    if(input.action==='complete'){
      if(j.state!=='exporting')fail('取帧状态已变化，未替换原图',409);
      if(j.completing)fail('参考帧正在保存，请等待',409);j.completing=true;try{
      if(input.confirmed!==true||typeof input.sourceProject!=='string'||!input.sourceProject.trim()||input.sourceProject.length>300||!/^\d{2,3}:[0-5]\d:[0-5]\d[:;]\d{2}$/.test(input.timecode))fail('请确认当前时间线项目和播放头时间码');
      const p=await this.studio.get(j.projectId);if(p.revision!==j.baseRevision)fail('取帧期间字幕工程已更新，请保留图片并重新发送；未覆盖新版本',409);
      const {bytes,width,height}=pngFrame(input.dataUrl,p);
      const frame={file:`${randomUUID()}.png`,name:`${input.sourceProject} · ${input.timecode}`,width,height,provenance:{kind:'fcp-project',project:input.sourceProject,timecode:input.timecode,capturedAt:new Date(this.now()).toISOString(),confirmed:true}};
      await this.studio.saveReferenceFrame(p.id,frame,bytes.toString('base64'));
      const saved=await this.studio.save(p.id,{baseRevision:j.baseRevision,project:{...p,referenceFrame:frame}});j.state='ready';j.revision=saved.revision;
      }finally{j.completing=false;}
    }
    if(!['status','fail','complete'].includes(input.action))fail('未知取帧操作');
    return{state:j.state,error:j.error,projectId:j.projectId,revision:j.revision};
  }
}
