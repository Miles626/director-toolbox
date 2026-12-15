import {mkdir, readdir, readFile, writeFile, realpath, lstat, rename,open,stat,unlink,rm} from 'node:fs/promises';
import {constants} from 'node:fs';
import {execFile} from 'node:child_process';import {promisify} from 'node:util';import {createHash} from 'node:crypto';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {normalizeSubtitleProject} from '../public/subtitle-core.mjs';
import {readPcmWaveform,readCompressedWaveform} from './subtitle-waveform.mjs';
import {normalizeAppleMp3} from './subtitle-mp3.mjs';

const fail = (message, statusCode = 400) => {throw Object.assign(new Error(message), {statusCode});};
export class SubtitleStudio {
  constructor(root) {this.root = path.resolve(root); this.locks = new Map();}
  async workspaces(){
    try{const result=JSON.parse(await readFile(path.join(this.root,'_workspaces.json'),'utf8'));if(!Array.isArray(result)||result.some(p=>typeof p!=='string'||!path.isAbsolute(p)))throw new Error();return result;}
    catch(error){if(error.code==='ENOENT')return [];throw new Error('项目目录登记不可读，原记录未覆盖');}
  }
  async registerWorkspace(folder){
    if(typeof folder!=='string'||!path.isAbsolute(folder)||folder===path.parse(folder).root)fail('请选择明确的项目文件夹，不能选择磁盘根目录');
    const base=path.resolve(folder);
    if(base.split(path.sep).some(part=>/\.fcpbundle$/i.test(part)))fail('请选择影片文件夹，不要选择 Final Cut 资源库包内部');
    if(await realpath(base)!==base||(await lstat(base)).isSymbolicLink()||!(await lstat(base)).isDirectory())fail('项目文件夹不可用或包含符号链接');
    for(const relative of ['字幕','字幕/工程','字幕/识别原稿','字幕/成品输出','字幕/临时缓存','字幕/工程/字幕工程']){
      const target=path.join(base,relative);await mkdir(target,{recursive:true,mode:0o700});
      if(await realpath(target)!==target||(await lstat(target)).isSymbolicLink())fail('项目子目录包含符号链接，未登记');
    }
    return this.locked('workspace-registry',async()=>{
      await mkdir(this.root,{recursive:true,mode:0o700});const roots=await this.workspaces();if(!roots.includes(base))roots.push(base);
      const temp=path.join(this.root,`_workspaces-${randomUUID()}.tmp`);await writeFile(temp,JSON.stringify(roots),{flag:'wx',mode:0o600});await rename(temp,path.join(this.root,'_workspaces.json'));
      return{folder:base};
    });
  }
  async forgetWorkspace(folder){
    // Registry-only removal. Never traverse or delete the chosen directory;
    // works when an external drive is offline, and can be undone by re-registering.
    return this.locked('workspace-registry',async()=>{
      const roots=await this.workspaces();if(typeof folder!=='string'||!roots.includes(folder))fail('此目录不在已登记记录中',404);
      const bindingsFile=path.join(this.root,'_fcp-folders.json');
      try{if((await lstat(bindingsFile)).isSymbolicLink())fail('目录绑定记录不安全',403);const bindings=JSON.parse(await readFile(bindingsFile,'utf8'));
        for(const key of Object.keys(bindings))if(bindings[key]===folder)delete bindings[key];
        const temp=path.join(this.root,`_fcp-folders-${randomUUID()}.tmp`);await writeFile(temp,JSON.stringify(bindings),{flag:'wx',mode:0o600});await rename(temp,bindingsFile);
      }catch(error){if(error.code!=='ENOENT')throw error;}
      const temp=path.join(this.root,`_workspaces-${randomUUID()}.tmp`);await writeFile(temp,JSON.stringify(roots.filter(p=>p!==folder)),{flag:'wx',mode:0o600});await rename(temp,path.join(this.root,'_workspaces.json'));
      return{forgotten:folder,filesDeleted:false};
    });
  }
  async storageRoot(workspace){
    if(!workspace)return this.root;
    if(!(await this.workspaces()).includes(workspace))fail('此项目文件夹尚未登记',403);
    const target=path.join(workspace,'字幕/工程/字幕工程');if(await realpath(target)!==target)fail('已登记项目文件夹的位置发生变化',403);return target;
  }
  async startFiles(id,operation,input={}){
    if(!/^[a-f0-9-]{36}$/.test(id))fail('启动任务编号无效');
    const base=path.join(this.root,'_audio-starts'),dir=path.join(base,id);
    if(operation==='prepare'){
      await mkdir(base,{recursive:true,mode:0o700});if(await realpath(base)!==base)fail('启动目录不安全');
      await mkdir(dir,{mode:0o700});return{source:path.join(dir,'来源.fcpxmld')};
    }
    if(await realpath(dir)!==dir)fail('启动目录不安全');
    if(operation==='cleanup'){await rm(dir,{recursive:true});return true;}
    if(operation==='source'){
      const file=path.join(dir,'来源.fcpxmld/Info.fcpxml');if(await realpath(file)!==file)fail('来源 XML 路径不安全');
      if((await stat(file)).size>1500000)fail('来源 XML 过大');return readFile(file,'utf8');
    }
    if(!['binding','bind','unbind'].includes(operation)||!/^[a-f0-9]{64}$/.test(input.key))fail('目录绑定无效');
    const file=path.join(this.root,'_fcp-folders.json');
    let bindings={};try{if(await realpath(file)!==file)fail('目录绑定记录不安全');bindings=JSON.parse(await readFile(file,'utf8'));if(!bindings||Array.isArray(bindings)||typeof bindings!=='object')throw Error('目录绑定记录损坏');}catch(error){if(error.code!=='ENOENT')throw error;}
    if(operation==='binding')return bindings[input.key]||null;
    if(operation==='unbind'){
      delete bindings[input.key];const temp=path.join(this.root,`_fcp-folders-${randomUUID()}.tmp`);await writeFile(temp,JSON.stringify(bindings),{flag:'wx',mode:0o600});await rename(temp,file);return{forgotten:true,filesDeleted:false};
    }
    if(!(await this.workspaces()).includes(input.folder))fail('影片文件夹未登记');
    bindings[input.key]=input.folder;const temp=path.join(this.root,`_fcp-folders-${randomUUID()}.tmp`);
    await writeFile(temp,JSON.stringify(bindings),{flag:'wx',mode:0o600});await rename(temp,file);return input.folder;
  }
  async locked(id, work) {
    const previous = this.locks.get(id) || Promise.resolve();
    const next = previous.catch(() => {}).then(work); this.locks.set(id, next);
    try {return await next;} finally {if (this.locks.get(id) === next) this.locks.delete(id);}
  }
  async folder(id) {
    if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) fail('无效项目编号');
    let root=this.root;
    if(!(await readdir(root)).includes(id)){
      const matches=[];
      for(const workspace of await this.workspaces())try{const candidate=await this.storageRoot(workspace);if((await readdir(candidate)).includes(id))matches.push(candidate);}catch{/* 离线目录不猜测其他项目 */}
      if(matches.length!==1)fail('项目不可用，可能未登记项目目录或磁盘未连接',404);root=matches[0];
    }
    const folder = path.join(root, id);
    const base = await realpath(root);
    const resolved = await realpath(folder);
    if (resolved !== path.join(base, id) || (await lstat(folder)).isSymbolicLink()) fail('项目路径不安全', 403);
    return resolved;
  }
  async lifecycle(id){
    const dir=await this.folder(id),file=path.join(dir,'_lifecycle.json');
    try{if((await lstat(file)).isSymbolicLink())fail('项目状态文件不安全',403);const state=JSON.parse(await readFile(file,'utf8'));if(!['active','archived','trashed'].includes(state.state))throw Error('项目状态损坏');return state;}catch(error){if(error.code==='ENOENT')return{state:'active'};throw error;}
  }
  async setLifecycle(id,input){
    if(!['active','archived','trashed'].includes(input.state))fail('未知项目状态');
    return this.locked(id,async()=>{const p=await this.get(id,true);if(p.revision!==input.baseRevision)fail('项目已有新版本，请刷新后再操作',409);
      const dir=await this.folder(id);await this.lifecycle(id);const temp=path.join(dir,`_lifecycle-${randomUUID()}.tmp`),result={state:input.state,updatedAt:new Date().toISOString()};
      await writeFile(temp,JSON.stringify(result),{flag:'wx',mode:0o600});await rename(temp,path.join(dir,'_lifecycle.json'));return result;
    });
  }
  async get(id,includeTrashed=false) {
    const dir = await this.folder(id);
    if(!includeTrashed&&(await this.lifecycle(id)).state==='trashed')fail('项目已移到回收站，请先恢复；原片和 FCP 工程未删除',410);
    const names = (await readdir(dir)).filter(n => /^\d{8}\.json$/.test(n)).sort().reverse();
    // A snapshot is the source of truth. Partial writes are ignored after a crash;
    // the previous complete revision survives and is never overwritten.
    for (const name of names) {
      try {
        const file = path.join(dir, name);
        if ((await lstat(file)).isSymbolicLink()) fail('版本文件不安全', 403);
        const p = JSON.parse(await readFile(file, 'utf8'));
        if (p.id !== id || p.revision !== Number(name.slice(0, 8))) fail('项目版本不一致', 409);
        normalizeSubtitleProject(p);
        return p;
      } catch (error) {if (!(error instanceof SyntaxError)) throw error;}
    }
    fail('没有可恢复的字幕项目版本', 409);
  }
  async saveReferenceFrame(id,frame,base64){
    if(!/^[a-f0-9-]{36}\.png$/.test(frame.file))fail('参考画面编号无效');
    await writeFile(path.join(await this.folder(id),frame.file),Buffer.from(base64,'base64'),{flag:'wx',mode:0o600});return frame;
  }
  async saveDocument(id,file,base64,baseRevision){
    if(!/^[a-f0-9-]{36}\.(srt|vtt|txt|docx)$/.test(file)||typeof base64!=='string'||base64.length>800000)fail('文档原件无效');
    return this.locked(id,async()=>{const p=await this.get(id);if(p.revision!==baseRevision)fail('文档读取期间项目已更新，请重新导入',409);
      const dir=path.join(await this.folder(id),'文档原件');await mkdir(dir,{recursive:true,mode:0o700});if(await realpath(dir)!==dir)fail('文档目录不安全',403);
      await writeFile(path.join(dir,file),Buffer.from(base64,'base64'),{flag:'wx',mode:0o600});return file;
    });
  }
  async audioFile(id,asset,operation,input={}){
    return this.locked(`audio:${id}:${asset}`,()=>this.audioFileOperation(id,asset,operation,input));
  }
  async audioIntake(id,ticket,operation,input={}){
    if(operation==='current'){
      const marker=path.join(await this.folder(id),'_audio-intake.json');try{if(await realpath(marker)!==marker)fail('音频任务指针不安全',403);const current=JSON.parse(await readFile(marker,'utf8'));if(!/^[a-f0-9-]{36}$/.test(current.id))fail('音频任务指针无效');return this.audioIntake(id,current.id,'load');}catch(error){if(error.code==='ENOENT')return null;throw error;}
    }
    if(!/^[a-f0-9-]{36}$/.test(ticket))fail('音频任务编号无效');
    const projectDir=await this.folder(id),workspace=(await this.workspaces()).find(p=>path.join(p,'字幕/工程/字幕工程')===path.dirname(projectDir));
    if(!workspace)fail('请先在影片文件夹内建立字幕工程，再接收 FCP 音频；不会写入 Codex 或资源库包');
    const dir=path.join(workspace,'字幕/音频导入',id,ticket),record=path.join(dir,'任务.json');
    // Existing tasks retain their exact WAV target; only new tasks use MP3.
    if(operation!=='prepare'&&(await realpath(dir)!==dir||await realpath(record)!==record))fail('音频任务路径已变化',403);
    const legacy=operation==='prepare'?null:JSON.parse(await readFile(record,'utf8'));
    const file=path.join(dir,legacy?.exportPath?.endsWith('/本次音频.wav')?'本次音频.wav':'本次音频.mp3');
    if(operation==='prepare'){
      const current=await this.audioIntake(id,null,'current');if(current&&!['ready','cancelled'].includes(current.state)&&Date.now()-current.created<86400000)fail('此字幕工程已有音频接收任务，请继续或取消原任务',409);
      for(const target of [path.join(workspace,'字幕/音频导入'),path.dirname(dir),dir]){await mkdir(target,{recursive:true,mode:0o700});if(await realpath(target)!==target)fail('音频接收目录不安全',403);}
      await writeFile(record,JSON.stringify({...input,directory:dir,exportPath:file}),{flag:'wx',mode:0o600});
      const marker=path.join(projectDir,'_audio-intake.json'),temp=path.join(projectDir,`_audio-intake-${randomUUID()}.tmp`);await writeFile(temp,JSON.stringify({id:ticket}),{flag:'wx',mode:0o600});await rename(temp,marker);return{directory:dir,exportPath:file};
    }
    if(await realpath(dir)!==dir||await realpath(record)!==record)fail('音频任务路径已变化',403);
    if(operation==='load')return JSON.parse(await readFile(record,'utf8'));
    if(operation==='source'){
      const source=path.join(dir,'source.fcpxmld/Info.fcpxml');if(await realpath(source)!==source||(await lstat(source)).size>1500000)fail('来源 XML 不安全或过大',403);return readFile(source,'utf8');
    }
    if(operation==='update'){const temp=path.join(dir,`${randomUUID()}.tmp`);await writeFile(temp,JSON.stringify(input),{flag:'wx',mode:0o600});await rename(temp,record);return true;}
    if(operation==='probe'){
      try{const info=await lstat(file);if(!info.isFile()||await realpath(file)!==file||info.size>512*1024*1024)fail('本次音频不是普通文件或大于 512 MiB');return{bytes:info.size,mtime:info.mtimeMs};}catch(error){if(error.code==='ENOENT')return null;throw error;}
    }
    if(operation==='import'){
      const probe=await this.audioIntake(id,ticket,'probe');if(!probe||probe.bytes!==input.bytes||probe.mtime!==input.mtime)fail('音频仍在写入，请稍候',409);
      const asset=ticket; // One immutable local asset per export task; retry cannot mix files.
      try{await this.audioFile(id,asset,'start');}catch(error){if(error.code!=='EEXIST')throw error;}
      const raw=path.join(projectDir,'音频',asset,'原始音频');
      const source=await open(file,constants.O_RDONLY|constants.O_NOFOLLOW),handle=await open(raw,constants.O_RDWR|constants.O_NOFOLLOW);
      try{const info=await source.stat();if(!info.isFile()||info.size!==probe.bytes||info.mtimeMs!==probe.mtime)fail('音频文件仍在变化，未接收');
        const previous=await handle.stat();if(!previous.isFile())fail('音频目标不是普通文件');
        if(previous.size===0){const buffer=Buffer.alloc(393216);for(let offset=0;offset<probe.bytes;){const {bytesRead}=await source.read(buffer,0,Math.min(buffer.length,probe.bytes-offset),offset);if(!bytesRead)fail('读取导出音频中断');let written=0;while(written<bytesRead){const r=await handle.write(buffer,written,bytesRead-written,offset+written);if(!r.bytesWritten)fail('保存导出音频中断');written+=r.bytesWritten;}offset+=bytesRead;}await handle.sync();}
        else if(previous.size!==probe.bytes)fail('暂存音频不完整，请保留文件并重新准备任务');
      }finally{await source.close();await handle.close();}
      const after=await this.audioIntake(id,ticket,'probe');if(!after||after.bytes!==probe.bytes||after.mtime!==probe.mtime)fail('导出文件发生变化，请重新准备任务',409);
      return this.audioFile(id,asset,'finish',{bytes:probe.bytes});
    }
    fail('未知音频任务文件操作');
  }
  async audioFileOperation(id,asset,operation,input={}){
    if(!/^[a-f0-9-]{36}$/.test(asset))fail('音频编号无效');
    await this.get(id);
    const dir=path.join(await this.folder(id),'音频',asset),raw=path.join(dir,'原始音频'),wav=path.join(dir,'听悟音轨.wav');
    if(operation==='start'){await this.get(id);await mkdir(path.dirname(dir),{recursive:true,mode:0o700});if(await realpath(path.dirname(dir))!==path.dirname(dir))fail('音频目录不安全',403);await mkdir(dir,{mode:0o700});await writeFile(raw,Buffer.alloc(0),{flag:'wx',mode:0o600});return true;}
    if(await realpath(dir)!==dir)fail('音频目录已变化',403);
    const safe=async file=>{if(await realpath(file)!==file||(await lstat(file)).isSymbolicLink())fail('音频文件路径不安全',403);};
    if(operation==='chunk'){
      if(!Number.isSafeInteger(input.offset)||input.offset<0||typeof input.base64!=='string'||input.base64.length>524288)fail('音频分块无效');await safe(raw);
      const bytes=Buffer.from(input.base64,'base64');if(bytes.toString('base64')!==input.base64||!bytes.length||input.offset+bytes.length>512*1024*1024)fail('音频分块过大或无效');
      const handle=await open(raw,'r+');try{if((await handle.stat()).size!==input.offset)fail('音频分块顺序不匹配',409);let written=0;while(written<bytes.length){const r=await handle.write(bytes,written,bytes.length-written,input.offset+written);if(!r.bytesWritten)fail('音频写入中断',503);written+=r.bytesWritten;}}finally{await handle.close();}return{offset:input.offset+bytes.length};
    }
    if(operation==='finish'){
      await safe(raw);if((await stat(raw)).size!==input.bytes)fail('音频传输不完整');const run=promisify(execFile);
      try{await lstat(path.join(dir,'信息.json'));return await this.audioFileOperation(id,asset,'info');}catch(error){if(error.code!=='ENOENT')throw error;}
      const inputSafety=['-protocol_whitelist','file','-format_whitelist','wav,mp3,mov,aac,aiff,flac'];
      const {stdout}=await run((process.env.DIRECTOR_FFPROBE || '/opt/homebrew/bin/ffprobe'),['-v','error',...inputSafety,'-show_entries','format=duration,format_name:format_tags:stream=codec_type','-of','json',raw],{timeout:15000,maxBuffer:100000});const info=JSON.parse(stdout),duration=Number(info.format?.duration);
      if(!Number.isFinite(duration)||duration<=0||duration>21600||!info.streams?.some(s=>s.codec_type==='audio')||info.streams?.some(s=>s.codec_type==='video'))fail('请选择纯音频文件，最长 6 小时，不上传视频');
      const mp3=info.format?.format_name==='mp3';let track=mp3?raw:wav,mp3Metadata;
      if(mp3){
        if((await stat(raw)).size>67108864)fail('MP3 超过 64 MiB，请分段导出');
        mp3Metadata=normalizeAppleMp3(await readFile(raw),info);
        if(mp3Metadata.changed){track=path.join(dir,'听悟音轨.mp3');const temp=path.join(dir,`${randomUUID()}.mp3`);await writeFile(temp,mp3Metadata.bytes,{flag:'wx',mode:0o600});await rename(temp,track);}
      }
      if(!mp3&&duration*32000>67108864)fail('兼容音轨超过 64 MiB，请分段导入或选择 MP3');
      const temp=path.join(dir,`${randomUUID()}.wav`);
      try{if(!mp3)await run((process.env.DIRECTOR_FFMPEG || '/opt/homebrew/bin/ffmpeg'),['-v','error','-nostdin','-n',...inputSafety,'-i',raw,'-map','0:a:0','-vn','-ac','1','-ar','16000','-c:a','pcm_s16le','-fs','67108865',temp],{timeout:90000,maxBuffer:100000});
        if(!mp3){if((await stat(temp)).size>67108864)fail('识别音轨过大');await rename(temp,track);}
      }catch(error){await unlink(temp).catch(()=>{});throw error;}
      await safe(track);if((await stat(track)).size>64*1024*1024)fail('识别音轨过大');const bytes=await readFile(track);
      const {stdout:waveProbe}=await run((process.env.DIRECTOR_FFPROBE || '/opt/homebrew/bin/ffprobe'),['-v','error','-show_entries','format=duration','-of','json',track],{timeout:15000,maxBuffer:100000});const actual=Number(JSON.parse(waveProbe).format?.duration);if(!Number.isFinite(actual)||actual<=0||Math.abs(actual-duration)>.15)fail('音轨时长不一致，未提交识别');
      const waveform=mp3?await readCompressedWaveform(track,actual):null;
      const result={id:asset,bytes:bytes.length,duration:waveform?.duration??actual,sha256:createHash('sha256').update(bytes).digest('hex'),...(mp3?{format:'mp3',metadataNormalized:mp3Metadata.changed}:{})};
      if(mp3Metadata?.changed&&Math.abs(waveform.duration-mp3Metadata.duration)>.002)fail('MP3 定位头校验失败，未绑定字幕工程');
      if(waveform)await writeFile(path.join(dir,'波形.json'),JSON.stringify({sha256:result.sha256,...waveform}),{flag:'wx',mode:0o600});
      await writeFile(path.join(dir,'信息.json'),JSON.stringify(result),{flag:'wx',mode:0o600});return result;
    }
    await safe(path.join(dir,'信息.json'));const info=JSON.parse(await readFile(path.join(dir,'信息.json'),'utf8'));
    const track=info.format==='mp3'?(info.metadataNormalized?path.join(dir,'听悟音轨.mp3'):raw):wav;await safe(track);
    if(info.id!==asset||!Number.isSafeInteger(info.bytes)||info.bytes<44||info.bytes>67108864||!Number.isFinite(info.duration)||info.duration<=0||!/^[a-f0-9]{64}$/.test(info.sha256)||(await stat(track)).size!==info.bytes)fail('音频信息损坏',409);
    if(operation==='info')return info;
    if(operation==='waveform'){
      if(info.format==='mp3'){
        const cache=path.join(dir,'波形.json');
        try{await safe(cache);if((await stat(cache)).size>100000)fail('波形缓存过大');const wave=JSON.parse(await readFile(cache,'utf8'));if(wave.sha256!==info.sha256||Math.abs(wave.duration-info.duration)>.001||wave.peaks?.length!==1200||!wave.peaks.every(v=>Number.isFinite(v)&&v>=0&&v<=1))fail('波形缓存无效');return{assetId:asset,...wave};}
        catch(error){if(error.code!=='ENOENT')throw error;return{assetId:asset,...await readCompressedWaveform(track,info.duration)};}
      }
      const handle=await open(wav,constants.O_RDONLY|constants.O_NOFOLLOW);
      try{if(!(await handle.stat()).isFile())fail('音轨不是普通文件',403);return{assetId:asset,...await readPcmWaveform(handle)};}finally{await handle.close();}
    }
    if(operation==='read'){
      if(!Number.isSafeInteger(input.offset)||input.offset<0||input.offset>=info.bytes||!Number.isSafeInteger(input.length)||input.length<1||input.length>393216)fail('音频读取范围无效');
      const handle=await open(track,'r');try{const bytes=Buffer.alloc(Math.min(input.length,info.bytes-input.offset));const {bytesRead}=await handle.read(bytes,0,bytes.length,input.offset);return{base64:bytes.subarray(0,bytesRead).toString('base64'),bytes:bytesRead};}finally{await handle.close();}
    }
    fail('未知音频操作');
  }
  async frameExportPath(id,ticket){
    if(!/^[a-f0-9-]{36}$/.test(ticket))fail('取帧编号无效');
    const projectDir=await this.folder(id),root=path.dirname(projectDir);
    const registered=await this.workspaces();
    const workspace=registered.find(p=>path.join(p,'字幕/工程/字幕工程')===root);
    const folder=workspace?path.join(workspace,'字幕/工程/参考画面'):path.join(projectDir,'参考画面');
    await mkdir(folder,{recursive:true,mode:0o700});if(await realpath(folder)!==folder)fail('参考画面目录不安全',403);
    const target=path.join(folder,`${ticket}.png`);try{await lstat(target);fail('取帧目标已存在，未覆盖',409);}catch(error){if(error.code!=='ENOENT')throw error;}
    return target;
  }
  async readReferenceFrame(id){
    const p=await this.get(id);if(!p.referenceFrame)fail('尚未保存参考画面',404);
    const file=path.join(await this.folder(id),p.referenceFrame.file);if((await lstat(file)).isSymbolicLink())fail('参考画面路径不安全',403);
    return (await readFile(file)).toString('base64');
  }
  async handoffPaths(id,ticket){
    if(!/^[a-f0-9-]{36}$/.test(ticket))fail('交接编号无效');
    const dir=await this.folder(id),root=path.dirname(dir),workspace=(await this.workspaces()).find(p=>path.join(p,'字幕/工程/字幕工程')===root);
    const base=workspace?path.join(workspace,'字幕/工程/交接'):path.join(dir,'交接');
    await mkdir(base,{recursive:true,mode:0o700});if(await realpath(base)!==base)fail('字幕交接目录不安全',403);
    const folder=path.join(base,ticket);await mkdir(folder,{mode:0o700});
    return{folder,sourcePath:path.join(folder,'源项目.fcpxmld'),verifyPath:path.join(folder,'交回核验.fcpxmld'),repairVerifyPath:path.join(folder,'修正核验.fcpxmld'),outputPath:path.join(folder,'字幕项目副本.fcpxml'),renderPath:path.join(folder,'FCP实效.png')};
  }
  async handoffFile(id,ticket,operation,contents){
    if(!/^[a-f0-9-]{36}$/.test(ticket))fail('交接编号无效');
    const dir=await this.folder(id),root=path.dirname(dir),workspace=(await this.workspaces()).find(p=>path.join(p,'字幕/工程/字幕工程')===root);
    const base=workspace?path.join(workspace,'字幕/工程/交接'):path.join(dir,'交接'),folder=path.join(base,ticket);
    if(await realpath(folder)!==folder)fail('交接目录已变化',403);
    if(['read-source','read-verification','read-repair-verification'].includes(operation)){
      const source=path.join(folder,operation==='read-source'?'源项目.fcpxmld':operation==='read-verification'?'交回核验.fcpxmld':'修正核验.fcpxmld','Info.fcpxml');if(await realpath(source)!==source||(await lstat(source)).isSymbolicLink())fail('源项目 XML 不安全',403);
      const xml=await readFile(source,'utf8');if(Buffer.byteLength(xml)>1500000)fail('源项目 XML 过大，请先导出单个项目');return xml;
    }
    if(operation==='write-output'){
      if(typeof contents!=='string'||Buffer.byteLength(contents)>4000000)fail('字幕 XML 输出无效');
      await writeFile(path.join(folder,'字幕项目副本.fcpxml'),contents,{flag:'wx',mode:0o600});return true;
    }
    fail('未知字幕交接文件操作');
  }
  async list() {
    await mkdir(this.root, {recursive: true, mode: 0o700});
    const projects = [], warnings = [];
    const roots=[this.root];const workspaces=await this.workspaces();
    for(const workspace of workspaces)try{roots.push(await this.storageRoot(workspace));}catch{warnings.push(`项目目录不可读：${workspace}，原文件已保留`);}
    for(const root of roots)for (const entry of await readdir(root, {withFileTypes: true})) {
      if (!entry.isDirectory() || !/^[a-f0-9-]{36}$/.test(entry.name)) continue;
      try {const p = await this.get(entry.name,true),lifecycle=await this.lifecycle(entry.name); if(projects.some(item=>item.id===p.id))throw new Error('项目编号重复');projects.push({id: p.id, name: p.name, revision: p.revision, updatedAt: p.updatedAt, cueCount: p.cues.length,folder:root,state:lifecycle.state});}
      catch {warnings.push(`项目 ${entry.name} 暂不可读，原文件已保留`);}
    }
    return {projects: projects.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), warnings, workspaces};
  }
  async create(input) {
    const data = normalizeSubtitleProject(input);
    await mkdir(this.root, {recursive: true, mode: 0o700});
    const root=await this.storageRoot(input.workspace);
    const id = randomUUID(); const dir = path.join(root, id);
    await mkdir(dir, {mode: 0o700});
    const p = {...data, id, revision: 1, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()};
    await writeFile(path.join(dir, '00000001.json'), JSON.stringify(p), {flag: 'wx', mode: 0o600});
    return p;
  }
  async save(id, input) {
    return this.locked(id, async () => {
      const p = await this.get(id);
      if (input.baseRevision !== p.revision) fail('另一个窗口已保存新版本，请先保留当前输入，再重新打开项目核对；未覆盖任何版本', 409);
      const data = normalizeSubtitleProject(input.project);
      const dir = await this.folder(id);
      const names = (await readdir(dir)).filter(n => /^\d{8}\.json$/.test(n));
      const revision = Math.max(p.revision, ...names.map(n => Number(n.slice(0, 8)))) + 1;
      const next = {...data, id, revision, createdAt: p.createdAt, updatedAt: new Date().toISOString()};
      await writeFile(path.join(dir, `${String(revision).padStart(8, '0')}.json`), JSON.stringify(next), {flag: 'wx', mode: 0o600});
      return next;
    });
  }
}
