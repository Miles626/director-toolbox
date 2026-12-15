// Explicit FCP entry point. Never identifies a film by its display name alone.
import {randomUUID,randomBytes,createHash,timingSafeEqual} from 'node:crypto';
import {mergeSubtitleXml} from './subtitle-xml.mjs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const fail=(message,statusCode=400)=>{throw Object.assign(Error(message),{statusCode});};
export function fcpFolderKey(meta){
  if(typeof meta.projectUID!=='string'||!meta.projectUID.trim()||meta.projectUID.length>300)return null;
  try{const url=new URL(meta.libraryURL);if(url.protocol!=='file:'||url.hostname&&url.hostname!=='localhost'||!decodeURIComponent(url.pathname).replace(/\/$/,'').endsWith('.fcpbundle'))return null;
    return createHash('sha256').update(JSON.stringify([url.href.replace(/\/$/,''),meta.projectUID])).digest('hex');
  }catch{return null;}
}
export class SubtitleAudioStart{
  constructor(studio,audioJobs,{appRoot,readContext=mergeSubtitleXml,now=Date.now}={}){Object.assign(this,{studio,audioJobs,appRoot,readContext,now});this.jobs=new Map();}
  async create(){
    for(const [id,j] of this.jobs)if(!j.busy&&this.now()-j.created>1800000){await this.studio.startFiles(id,'cleanup').catch(()=>{});this.jobs.delete(id);}
    if(this.jobs.size>=32)fail('启动任务过多，请稍后重试',429);
    const j={id:randomUUID(),token:randomBytes(24).toString('hex'),created:this.now(),state:'waiting'};
    Object.assign(j,await this.studio.startFiles(j.id,'prepare'));this.jobs.set(j.id,j);return{id:j.id,token:j.token};
  }
  async action(id,input){
    const j=this.jobs.get(id);if(!j||this.now()-j.created>1800000)fail('启动任务已过期，请重新发送',410);
    if(typeof input.token!=='string'||!/^[a-f0-9]{48}$/.test(input.token)||!timingSafeEqual(Buffer.from(input.token),Buffer.from(j.token)))fail('启动令牌无效',403);
    if(input.action==='status')return{state:j.state,sourceName:j.sourceName,automaticFolder:j.automaticFolder,boundFolder:j.boundFolder,message:j.message,error:j.error,...(j.audio?{audio:j.audio,workspace:j.workspace}:{})};
    if(j.busy)fail('启动任务正在处理，请勿重复点击',409);j.busy=true;
    try{
      if(input.action==='cancel'||input.action==='failed'){if(j.audio)fail('已建立音频接收任务，请在工作台取消该任务',409);await this.studio.startFiles(id,'cleanup');j.state=input.action==='cancel'?'cancelled':'failed';j.error=String(input.error||'已取消本次发送').slice(0,500);return{cancelled:true};}
      if(input.action==='claim'){if(j.state!=='waiting')fail('启动已领取，不重复操作 FCP',409);j.state='claimed';return{source:j.source};}
      if(input.action==='source'){
        if(j.state!=='claimed'||typeof input.sourceName!=='string'||!input.sourceName.trim()||input.sourceName.length>300)fail('启动来源无效');
        const source=await this.studio.startFiles(j.id,'source');j.meta=await this.readContext(this.appRoot,{operation:'project-identity',source,expectedName:input.sourceName});j.sourceName=input.sourceName;j.key=fcpFolderKey(j.meta);j.state='folder';
        j.boundFolder=j.key?await this.studio.startFiles(j.id,'binding',{key:j.key}):null;
        // Preview only: no registerWorkspace or directory/project creation before the choice.
        j.automaticFolder=j.boundFolder||(j.key?path.dirname(fileURLToPath(j.meta.libraryURL)):null);
        if(j.automaticFolder===path.parse(j.automaticFolder||'').root)j.automaticFolder=null;
        j.message=j.boundFolder?'这是当前 FCP 项目上次选择的目录，可继续使用或重新选择':j.automaticFolder?'自动方案使用当前资源库所在文件夹；若它不是你的影片总目录，请手动选择':'未取得完整项目位置，请手动选择影片文件夹';
        return{needsFolder:true,sourceName:j.sourceName,automaticFolder:j.automaticFolder,boundFolder:j.boundFolder,message:j.message};
      }
      if(input.action==='folder'){
        if(j.state!=='folder')fail('请先核对 FCP 来源',409);
        if(!['auto','manual'].includes(input.mode))fail('请选择自动创建或手动选择目录');
        const folder=input.mode==='auto'?j.automaticFolder:input.folder;
        if(!folder)fail('无法自动确定影片目录，请手动选择');
        await this.studio.registerWorkspace(folder);return await this.finish(j,folder);
      }
      if(input.action==='forget-folder'){
        if(j.state!=='folder'||!j.key||!j.boundFolder)fail('当前没有可清除的项目目录记忆');
        await this.studio.startFiles(j.id,'unbind',{key:j.key});j.boundFolder=null;j.automaticFolder=path.dirname(fileURLToPath(j.meta.libraryURL));
        if(j.automaticFolder===path.parse(j.automaticFolder).root)j.automaticFolder=null;
        j.message='已清除本项目的上次目录记忆，磁盘文件未删除；请重新确认自动方案或手动选择';
        return{forgotten:true,filesDeleted:false};
      }
      fail('未知启动操作');
    }finally{j.busy=false;}
  }
  async finish(j,workspace){
    // A new range gets an independent blank project, preserving old subtitles.
    if(j.project&&j.workspace!==workspace)fail('目录已用于本次工程，请先继续原任务',409);
    j.workspace=workspace;j.project ||= await this.studio.create({workspace,name:`${j.sourceName.slice(0,70)} · ${new Date(this.now()).toLocaleString('zh-CN',{hour12:false})}`,sourceName:j.sourceName,fps:'25',titleTemplate:'fade',fadeMode:'group',cues:[]});
    j.audio ||= await this.audioJobs.create({projectId:j.project.id,baseRevision:j.project.revision,expectedIdentity:j.key});
    if(j.key)await this.studio.startFiles(j.id,'bind',{key:j.key,folder:workspace});j.state='done';await this.studio.startFiles(j.id,'cleanup').catch(()=>{});return{audio:j.audio,workspace,sourceName:j.sourceName};
  }
}
