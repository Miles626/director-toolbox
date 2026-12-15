import {randomUUID,randomBytes,timingSafeEqual} from 'node:crypto';
const fail=(s,c=400)=>{throw Object.assign(Error(s),{statusCode:c});};
export class SubtitleAudioUploads{
 constructor(studio){this.studio=studio;this.sessions=new Map();}
 async create(input){const p=await this.studio.get(input.projectId);if(p.revision!==input.baseRevision)fail('字幕版本已变化',409);if(!Number.isSafeInteger(input.bytes)||input.bytes<1||input.bytes>512*1024*1024)fail('本机音频需小于 512 MiB');
  for(const [id,s] of this.sessions)if(Date.now()-s.created>1800000)this.sessions.delete(id);if(this.sessions.size>=8)fail('音频任务过多，请稍候',429);
  const id=randomUUID(),token=randomBytes(24).toString('hex');this.sessions.set(id,{id,token,projectId:p.id,baseRevision:p.revision,bytes:input.bytes,offset:0,created:Date.now(),busy:true});try{await this.studio.audioFile(p.id,id,'start');this.sessions.get(id).busy=false;return{id,token};}catch(error){this.sessions.delete(id);throw error;}
 }
 async action(id,input){const s=this.sessions.get(id);if(!s||Date.now()-s.created>1800000)fail('音频接收已过期，请重新选择',404);if(typeof input.token!=='string'||!/^[a-f0-9]{48}$/.test(input.token)||!timingSafeEqual(Buffer.from(input.token),Buffer.from(s.token)))fail('音频接收令牌无效',403);if(s.busy||s.done)fail('音频接收正在处理或已结束',409);s.busy=true;try{
  if(input.action==='chunk'){if(input.offset!==s.offset)fail('音频分块顺序错误',409);const bytes=Buffer.from(String(input.base64||''),'base64').length;if(s.offset+bytes>s.bytes)fail('音频超出申报大小');const r=await this.studio.audioFile(s.projectId,id,'chunk',input);s.offset=r.offset;return r;}
  if(input.action==='finish'){if(s.offset!==s.bytes)fail('音频尚未传输完成');const p=await this.studio.get(s.projectId);if(p.revision!==s.baseRevision)fail('接收期间字幕版本已变化，音频暂存保留，请重新选择',409);const audio=await this.studio.audioFile(s.projectId,id,'finish',{bytes:s.bytes});s.done=true;return{audio};}fail('未知音频接收操作');
 }finally{s.busy=false;}}
}
