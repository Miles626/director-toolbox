import {randomUUID,randomBytes,timingSafeEqual} from 'node:crypto';
import {buildSubtitleXml} from './subtitle-fcpxml.mjs';
import {mergeSubtitleXml} from './subtitle-xml.mjs';
import {pngFrame} from './subtitle-frame-jobs.mjs';
const fail=(message,statusCode=400)=>{throw Object.assign(Error(message),{statusCode});};
export class SubtitleHandoffJobs{
  constructor(studio,appRoot,{now=Date.now,merge=mergeSubtitleXml}={}){Object.assign(this,{studio,appRoot,now,merge});this.jobs=new Map();}
  async create(input){
    if(this.creating)fail('正在准备字幕交接',409);this.creating=true;
    try{
      for(const [id,j] of this.jobs)if(this.now()-j.created>900000)this.jobs.delete(id);
      if(this.jobs.size>=20)fail('交接任务过多，请稍后重试',429);
      if([...this.jobs.values()].some(j=>['waiting','exporting','importing'].includes(j.state)&&this.now()-j.created<300000))fail('已有字幕交接正在进行',409);
      const p=await this.studio.get(input.projectId);
      if(p.revision!==input.baseRevision)fail('字幕版本已变化，请重新载入',409);
      if(!p.sourceName?.trim())fail('请先填写 Final Cut 原项目的完整名称');
      if(!['titles','copy','return','preview'].includes(input.mode))fail('未知交接方式');
      buildSubtitleXml(p); // Validate before allocating any destination.
      const cue=p.cues.find(c=>c.id===input.cueId)||p.cues.find(c=>c.text.trim());if(!cue)fail('没有可交回字幕');
      const id=randomUUID(),token=randomBytes(24).toString('hex'),paths=await this.studio.handoffPaths(p.id,id);
      const mode=input.mode==='return'?'copy':input.mode;
      if(mode==='titles'&&!/^\d+$/.test(p.fps))fail('自动发送到现有工程目前仅验证了整数帧率；可使用高级选项导出独立标题 XML');
      const j={id,token,...paths,protocolVersion:2,projectId:p.id,baseRevision:p.revision,expectedProject:p.sourceName,mode,width:p.width,height:p.height,fps:p.fps,created:this.now(),state:'waiting',previewSeconds:p.tcStart+p.rangeStart+(cue.start+cue.end)/2,projectName:`${p.sourceName} · ${mode==='preview'?'字幕实效':mode==='titles'?'仅字幕接力':'带字幕项目副本'} V${p.revision} · ${id.slice(0,6)}`};
      this.jobs.set(id,j);return{id,token,state:j.state};
    }finally{this.creating=false;}
  }
  find(id,token){const j=this.jobs.get(id);if(!j)fail('交接任务不存在，请重新发送',404);if(typeof token!=='string'||!/^[a-f0-9]{48}$/.test(token)||!timingSafeEqual(Buffer.from(token),Buffer.from(j.token)))fail('交接令牌无效',403);if(this.now()-j.created>300000&&['waiting','exporting','importing'].includes(j.state)){j.state='failed';j.error='交接超时；字幕可能已粘贴，请先核对 FCP，不要直接重复发送';}return j;}
  async action(id,input){
    const j=this.find(id,input.token);
    if(input.action==='claim'){
      // Protocol 3 treats a replay as a no-op, never a second FCP operation.
      if(j.state!=='waiting'){if(input.protocolVersion===3)return{state:j.state,replay:true};fail('交接已被领取',409);}
      if(j.mode==='titles'&&![2,3].includes(input.protocolVersion)){j.state='failed';j.error='请更新并重新打开正式版导演工具箱后发送字幕；旧版不能向原工程插入独立字幕';fail(j.error,409);}
      j.nativeProtocol=input.protocolVersion;j.state='exporting';return{...j,token:undefined};
    }
    if(input.action==='cancel'){if(j.working||!['waiting','exporting'].includes(j.state))fail('正在导入或已结束，不能取消；请先检查 FCP，不要重复发送',409);j.state='cancelled';}
    else if(input.action==='fail'){if(j.working||!['exporting','importing'].includes(j.state))fail('交接状态已变化',409);j.state='failed';j.error=String(input.error||'FCP 交接未完成').slice(0,500);}
    else if(input.action==='source-exported'){
      if(j.state!=='exporting'||j.working)fail('不能重复合并',409);j.working=true;
      try{
        const p=await this.studio.get(j.projectId);if(p.revision!==j.baseRevision)fail('交接期间字幕已更新，未交回旧版',409);
        const source=await this.studio.handoffFile(j.projectId,j.id,'read-source');
        const result=await this.merge(this.appRoot,{source,subtitles:buildSubtitleXml(p),expectedName:j.expectedProject,outputName:j.projectName,mode:j.mode,inspectExisting:j.nativeProtocol===3});
        if(result.blocked){j.state='needs-review';j.reason=result.reason;j.message=result.message;j.existingCount=result.existingCount;return{state:j.state,reason:j.reason,message:j.message,existingCount:j.existingCount};}
        await this.studio.handoffFile(j.projectId,j.id,'write-output',result.xml);j.state='importing';j.cueCount=result.cueCount;
        return{state:j.state,outputPath:j.outputPath,projectName:j.projectName,previewSeconds:j.previewSeconds,sourceLibrary:result.sourceLibrary,firstSeconds:result.firstSeconds,cueCount:result.cueCount};
      }finally{j.working=false;}
    }else if(input.action==='audit'){
      if(j.mode!=='titles'||j.state!=='importing'||j.working||j.audited)fail('不能重复修正字幕，请先核对 FCP',409);
      j.working=true;j.audited=true;
      try{
        const p=await this.studio.get(j.projectId);if(p.revision!==j.baseRevision)fail('交接期间字幕已更新，未修正旧版',409);
        const source=await this.studio.handoffFile(j.projectId,j.id,'read-source'),actual=await this.studio.handoffFile(j.projectId,j.id,'read-verification');
        const result=await this.merge(this.appRoot,{operation:'audit',source,actual,subtitles:buildSubtitleXml(p),expectedName:j.expectedProject});
        j.repairRequired=result.repairable===true;
        return{state:j.state,repairs:result.repairs||[],repairVerifyPath:j.repairVerifyPath};
      }finally{j.working=false;}
    }else if(input.action==='complete'){
      if(j.state!=='importing')fail('交接状态已变化',409);
      if(input.importedProject!==(j.mode==='titles'?j.expectedProject:j.projectName))fail('尚未确认 FCP 打开了本次交接目标',409);
      if(j.mode==='titles'){
        if(j.working)fail('正在核验字幕，请勿重复提交',409);j.working=true;
        try{
          const p=await this.studio.get(j.projectId);
          if(p.revision!==j.baseRevision)fail('字幕版本已变化，请核对已发送的字幕，不要重复发送',409);
          const source=await this.studio.handoffFile(j.projectId,j.id,'read-source'),actual=await this.studio.handoffFile(j.projectId,j.id,j.repairRequired?'read-repair-verification':'read-verification');
          j.verification=await this.merge(this.appRoot,{operation:'verify',source,actual,subtitles:buildSubtitleXml(p),expectedName:j.expectedProject,...(j.repairRequired?{timingEvidence:input.timingEvidence}:{} )});
        }finally{j.working=false;}
      }
      if(j.mode==='preview'){
        const p=await this.studio.get(j.projectId);if(p.revision!==j.baseRevision)fail('样式已变化，请重新生成实效图',409);
        pngFrame(input.dataUrl,p);if(typeof input.timecode!=='string'||!/^\d{2,3}:[0-5]\d:[0-5]\d[:;]\d{2}$/.test(input.timecode))fail('实效帧时间码无效');
        j.proof={dataUrl:input.dataUrl,timecode:input.timecode,project:j.projectName,baseRevision:j.baseRevision};
      }
      j.state='ready';
    }else if(input.action!=='status'&&input.action!=='proof')fail('未知字幕交接操作');
    return{state:j.state,error:j.error,reason:j.reason,message:j.message,existingCount:j.existingCount,projectId:j.projectId,projectName:j.projectName,targetProject:j.expectedProject,mode:j.mode,verification:j.verification,cueCount:j.cueCount,baseRevision:j.baseRevision,...(input.action==='proof'?{proof:j.proof}:{} )};
  }
}
