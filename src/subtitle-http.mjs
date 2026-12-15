import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {SubtitleAI} from './subtitle-ai.mjs';
import {SubtitleFrameJobs} from './subtitle-frame-jobs.mjs';
import {SubtitleHandoffJobs} from './subtitle-handoff-jobs.mjs';
import {buildSubtitleXml} from './subtitle-fcpxml.mjs';
import {readSubtitleDocument} from './subtitle-document.mjs';
import {SubtitleAudioUploads} from './subtitle-audio.mjs';
import {SubtitleAudioJobs} from './subtitle-audio-jobs.mjs';
import {SubtitleAudioStart} from './subtitle-audio-start.mjs';
import {SubtitleTingwu} from './subtitle-tingwu.mjs';
import {exportSubtitleSrt, subtitleOutputText} from '../public/subtitle-core.mjs';

export function subtitleRequestAllowed(request, port) {
  const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
  return hosts.includes(request.headers.host) && request.headers['sec-fetch-site'] !== 'cross-site' &&
    (!request.headers.origin || hosts.map(h => `http://${h}`).includes(request.headers.origin));
}
export function createSubtitleHandler({studio, appRoot, port, readJson, sendJson, run = promisify(execFile), ai=null}) {
  let fonts = null, fontsAt = 0;
  const frameJobs=new SubtitleFrameJobs(studio);
  const handoffJobs=new SubtitleHandoffJobs(studio,appRoot);
  const uploads=new SubtitleAudioUploads(studio),tingwu=new SubtitleTingwu(studio,appRoot);
  const audioJobs=new SubtitleAudioJobs(studio,{appRoot});
  const audioStart=new SubtitleAudioStart(studio,audioJobs,{appRoot});
  const handler = async (request, response, url) => {
    if (!subtitleRequestAllowed(request, port)) return sendJson(response, 403, {error: '仅允许从本机导演工具箱访问字幕项目'});
    const endpoint = url.pathname.slice('/api/subtitles'.length);
    if(endpoint==='/audio-starts'&&request.method==='POST')return sendJson(response,201,await audioStart.create());
    const start=/^\/audio-starts\/([a-f0-9-]{36})$/.exec(endpoint);
    if(start&&request.method==='POST')return sendJson(response,200,await audioStart.action(start[1],await readJson(request)));
    if(endpoint==='/audio-jobs'&&request.method==='POST')return sendJson(response,201,await audioJobs.create(await readJson(request)));
    const audioJob=/^\/audio-jobs\/([a-f0-9-]{36})$/.exec(endpoint);
    if(audioJob&&request.method==='POST')return sendJson(response,200,await audioJobs.action(audioJob[1],await readJson(request)));
    const currentAudioJob=/^\/projects\/([a-f0-9-]{36})\/audio-job$/.exec(endpoint);
    if(currentAudioJob&&request.method==='GET')return sendJson(response,200,await studio.audioIntake(currentAudioJob[1],null,'current'));
    if(endpoint==='/relay/native'&&request.method==='POST'){
      if(request.headers.origin)return sendJson(response,403,{error:'此入口仅供独立本机接力'});
      await tingwu.authenticate(request.headers.authorization);return sendJson(response,200,await tingwu.native(await readJson(request)));
    }
    if(endpoint==='/relay/jobs'&&request.method==='POST')return sendJson(response,201,await tingwu.create(await readJson(request)));
    if(endpoint==='/relay/status'&&request.method==='GET')return sendJson(response,200,await tingwu.status(url.searchParams.get('projectId')));
    const relay=/^\/relay\/jobs\/([a-f0-9-]{36})(?:\/(result))?$/.exec(endpoint);
    if(relay&&relay[2]&&request.method==='GET')return sendJson(response,200,await tingwu.result(relay[1]));
    if(relay&&!relay[2]&&request.method==='POST')return sendJson(response,200,await tingwu.control(relay[1],await readJson(request)));
    if(endpoint==='/audio-uploads'&&request.method==='POST')return sendJson(response,201,await uploads.create(await readJson(request)));
    const audioUpload=/^\/audio-uploads\/([a-f0-9-]{36})$/.exec(endpoint);
    if(audioUpload&&request.method==='POST')return sendJson(response,200,await uploads.action(audioUpload[1],await readJson(request)));
    const waveform=/^\/projects\/([a-f0-9-]{36})\/waveform$/.exec(endpoint);
    if(waveform&&request.method==='GET'){
      const p=await studio.get(waveform[1]);if(!p.audioAsset)return sendJson(response,404,{error:'未保存音频'});
      return sendJson(response,200,await studio.audioFile(p.id,p.audioAsset.id,'waveform'));
    }
    const audio=/^\/projects\/([a-f0-9-]{36})\/audio$/.exec(endpoint);
    if(audio&&['GET','HEAD'].includes(request.method)){
      const p=await studio.get(audio[1]);if(!p.audioAsset)return sendJson(response,404,{error:'未保存音频'});const info=await studio.audioFile(p.id,p.audioAsset.id,'info');
      let start=0,end=info.bytes-1;const range=request.headers.range;
      if(range){const m=/^bytes=(\d*)-(\d*)$/.exec(range);if(!m||(!m[1]&&!m[2])){response.writeHead(416,{'Content-Range':`bytes */${info.bytes}`});return response.end();}
        if(!m[1])start=Math.max(0,info.bytes-Number(m[2]));else{start=Number(m[1]);if(m[2])end=Math.min(end,Number(m[2]));}
        if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||start>end||start>=info.bytes){response.writeHead(416,{'Content-Range':`bytes */${info.bytes}`});return response.end();}}
      response.writeHead(range?206:200,{'Content-Type':info.format==='mp3'?'audio/mpeg':'audio/wav','Content-Length':end-start+1,'Accept-Ranges':'bytes',...(range?{'Content-Range':`bytes ${start}-${end}/${info.bytes}`} : {}),'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
      if(request.method==='HEAD')return response.end();
      for(let offset=start;offset<=end&&!response.destroyed;){const r=await studio.audioFile(p.id,p.audioAsset.id,'read',{offset,length:Math.min(393216,end-offset+1)});if(!r.bytes)throw Error('音频读取中断');offset+=r.bytes;if(!response.write(Buffer.from(r.base64,'base64'))&&!response.destroyed)await new Promise(resolve=>{const done=()=>{response.off('drain',done);response.off('close',done);resolve();};response.once('drain',done);response.once('close',done);});}
      return response.end();
    }
    if(endpoint==='/documents/read'&&request.method==='POST')return sendJson(response,200,await readSubtitleDocument(appRoot,await readJson(request)));
    if(endpoint==='/handoff-jobs'&&request.method==='POST')return sendJson(response,201,await handoffJobs.create(await readJson(request)));
    const handoff=/^\/handoff-jobs\/([a-f0-9-]{36})$/.exec(endpoint);
    if(handoff&&request.method==='POST')return sendJson(response,200,await handoffJobs.action(handoff[1],await readJson(request)));
    if(endpoint==='/frame-jobs'&&request.method==='POST')return sendJson(response,201,await frameJobs.create(await readJson(request)));
    const frameJob=/^\/frame-jobs\/([a-f0-9-]{36})$/.exec(endpoint);
    if(frameJob&&request.method==='POST')return sendJson(response,200,await frameJobs.action(frameJob[1],await readJson(request)));
    if(endpoint==='/workspaces'&&request.method==='POST')return sendJson(response,200,await studio.registerWorkspace((await readJson(request)).folder));
    if(endpoint==='/workspaces/forget'&&request.method==='POST'){
      const {folder}=await readJson(request),list=await studio.list(),ids=new Set(list.projects.filter(p=>p.folder===path.join(String(folder),'字幕/工程/字幕工程')).map(p=>p.id));
      if((await tingwu.all()).some(j=>ids.has(j.projectId)&&!['completed','cancelled'].includes(j.state))||[...handoffJobs.jobs.values(),...frameJobs.jobs.values()].some(j=>ids.has(j.projectId)&&['waiting','exporting','importing'].includes(j.state)&&Date.now()-j.created<300000))return sendJson(response,409,{error:'此目录仍有未结束的字幕接力或 FCP 交接，请先完成或取消原任务'});
      for(const id of ids){const audio=await studio.audioIntake(id,null,'current');if(audio&&!['ready','cancelled'].includes(audio.state)&&Date.now()-audio.created<86400000)return sendJson(response,409,{error:'此目录仍有未结束的音频接收任务，请先完成或取消原任务'});}
      return sendJson(response,200,await studio.forgetWorkspace(folder));
    }
    if(endpoint==='/ai/progress'&&request.method==='GET'){
      return sendJson(response,200,ai?.status()||{running:false});
    }
    if(endpoint==='/ai/config'){
      ai ||= new SubtitleAI(studio.root,appRoot);
      if(request.method==='GET')return sendJson(response,200,await ai.config());
      if(request.method==='POST')return sendJson(response,200,await ai.configure(await readJson(request)));
    }
    if (request.method === 'GET' && endpoint === '/fonts') {
      try {
        if (!fonts || Date.now() - fontsAt > 300000 || url.searchParams.has('refresh')) {
          const {stdout} = await run(path.join(appRoot, 'macos/build/subtitle-fonts'), [], {timeout: 15000, maxBuffer: 8 * 1024 * 1024});
          const data = JSON.parse(stdout);
          if (!Array.isArray(data.families) || !data.families.length) throw new Error('系统未返回可用字体');
          fonts = data; fontsAt = Date.now();
        }
        return sendJson(response, 200, fonts);
      } catch {return sendJson(response, 503, {error: '系统字体读取尚不可用，请构建字幕字体辅助程序后刷新；未用固定字体列表代替'});}
    }
    if (endpoint === '/projects') {
      if (request.method === 'GET') return sendJson(response, 200, await studio.list());
      if (request.method === 'POST') return sendJson(response, 201, await studio.create(await readJson(request)));
    }
    const match = /^\/projects\/([a-f0-9-]{36})(?:\/(export|cleanup|reference-frame|lifecycle|documents))?$/.exec(endpoint);
    if (!match) return sendJson(response, 404, {error: '字幕接口不存在'});
    const id = match[1];
    if(match[2]==='documents'&&request.method==='POST'){
      const input=await readJson(request),p=await studio.get(id);if(p.revision!==input.baseRevision)return sendJson(response,409,{error:'项目已变化，请重新导入文档'});
      const result=await readSubtitleDocument(appRoot,input),file=`${randomUUID()}${path.extname(result.name).toLowerCase()}`;await studio.saveDocument(id,file,input.base64,input.baseRevision);return sendJson(response,201,{...result,file});
    }
    if(match[2]==='lifecycle'&&request.method==='POST'){
      // Lifecycle restoration must not call status(), whose active-project
      // guard deliberately rejects trashed projects before they can be restored.
      if((await tingwu.all()).some(j=>j.projectId===id&&!['completed','cancelled'].includes(j.state)))return sendJson(response,409,{error:'此项目还有听悟接力，请先完成或取消任务，再归档或移到回收站'});
      if([...handoffJobs.jobs.values(),...frameJobs.jobs.values()].some(j=>j.projectId===id&&['waiting','exporting','importing'].includes(j.state)&&Date.now()-j.created<300000))return sendJson(response,409,{error:'项目正在与 FCP 交接，请完成后再归档或移到回收站'});
      const audio=await studio.audioIntake(id,null,'current');if(audio&&!['ready','cancelled'].includes(audio.state)&&Date.now()-audio.created<86400000)return sendJson(response,409,{error:'项目还有未结束的音频接收，请完成或取消后再归档或移到回收站'});
      return sendJson(response,200,await studio.setLifecycle(id,await readJson(request)));
    }
    if(match[2]==='cleanup'&&request.method==='POST'){
      ai ||= new SubtitleAI(studio.root,appRoot);
      const input=await readJson(request),p=await studio.get(id);
      if(input.baseRevision!==p.revision)return sendJson(response,409,{error:'项目版本已变化，请重新载入后再净化'});
      return sendJson(response,200,input.task==='comparison'?await ai.compare(p,input):await ai.cleanup(p,input));
    }
    if(match[2]==='reference-frame'){
      if(request.method==='POST'){
        const input=await readJson(request);
        if(typeof input.dataUrl!=='string'||!input.dataUrl.startsWith('data:image/png;base64,')||input.dataUrl.length>700000)throw new Error('参考画面必须是小于 500 KB 的 PNG，请先在页面缩放');
        const bytes=Buffer.from(input.dataUrl.slice(22),'base64');
        if(!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||bytes.length<33||bytes.toString('ascii',12,16)!=='IHDR')throw new Error('参考画面不是有效 PNG');
        const width=bytes.readUInt32BE(16),height=bytes.readUInt32BE(20);if(width<100||height<100||width>3840||height>3840)throw new Error('参考画面尺寸不支持');
        const frame={file:`${randomUUID()}.png`,name:String(input.name||'参考画面').slice(0,300),width,height};
        await studio.saveReferenceFrame(id,frame,bytes.toString('base64'));return sendJson(response,201,frame);
      }
      if(request.method==='GET'){
        const image=Buffer.from(await studio.readReferenceFrame(id),'base64');response.writeHead(200,{'Content-Type':'image/png','Content-Length':image.length,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});return response.end(image);
      }
    }
    if (!match[2] && request.method === 'GET') return sendJson(response, 200, await studio.get(id));
    if (!match[2] && request.method === 'POST') return sendJson(response, 200, await studio.save(id, await readJson(request)));
    if (match[2] && request.method === 'GET') {
      const p = await studio.get(id);
      const format = url.searchParams.get('format');
      let data, type, extension;
      if (format === 'fcpxml') {data = buildSubtitleXml(p); type = 'application/xml; charset=utf-8'; extension = 'fcpxml';}
      else if (format === 'srt') {data = exportSubtitleSrt(p, url.searchParams.get('timeline') === '1'); type = 'text/plain; charset=utf-8'; extension = 'srt';}
      else if (format === 'txt') {data = p.cues.filter(c => c.text.trim()).map(c => subtitleOutputText(c, p.mode)).join('\n'); type = 'text/plain; charset=utf-8'; extension = 'txt';}
      else if (format === 'json') {data = JSON.stringify(p, null, 2); type = 'application/json; charset=utf-8'; extension = 'json';}
      else return sendJson(response, 400, {error: '不支持的字幕输出格式'});
      if (url.searchParams.get('payload') === '1' && format === 'fcpxml') return sendJson(response, 200, {xml: data, label: `${p.name} · ${p.cues.filter(c => c.text.trim()).length} 句独立标题（字幕副本）`});
      const filename = encodeURIComponent(`${p.name}-V${p.revision}.${extension}`).replace(/['()*]/g, c => `%${c.charCodeAt(0).toString(16)}`);
      response.writeHead(200, {'Content-Type': type, 'Content-Length': Buffer.byteLength(data), 'Content-Disposition': `attachment; filename="subtitles.${extension}"; filename*=UTF-8''${filename}`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'});
      return response.end(data);
    }
    return sendJson(response, 405, {error: '不支持此操作'});
  };
  handler.busy = () => Boolean(ai?.running || uploads.locks?.size || audioJobs.locks.size || audioStart.locks?.size ||
    [...frameJobs.jobs.values(),...handoffJobs.jobs.values()].some(j => ['waiting','exporting','importing'].includes(j.state) && Date.now()-j.created<300000));
  return handler;
}
