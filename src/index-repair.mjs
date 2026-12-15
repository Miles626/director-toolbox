import {searchableAsset} from './media-exclusions.mjs';
import {stat} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const execute = promisify(execFile);
const now = () => new Date().toISOString();
const kinds = ['visual', 'asr', 'ocr'];

export function failureAdvice(error = '') {
  const value = String(error);
  if (/ENOENT|No such file|不存在|离线/i.test(value)) return {code:'missing', title:'找不到原视频', action:'连接素材硬盘，或把完整视频放回下方原路径，再点“重新检测并重试”。'};
  if (/EACCES|EPERM|Permission denied|Operation not permitted/i.test(value)) return {code:'permission', title:'没有读取权限', action:'在 macOS 设置中允许导演工具箱访问这个素材文件夹，然后重新检测。'};
  if (/moov atom|partial file|Invalid NAL|Invalid data found|视频时长无效|不是有效视频/i.test(value)) return {code:'invalid', title:'视频不完整或无法解析', action:'先用播放器检查原视频；重新下载或替换完整版本后，再重新检测。重复索引不能修复原视频。'};
  if (/未安装|模型缺失|模型不存在|model.*(?:missing|not found)/i.test(value)) return {code:'environment', title:'本机识别环境不完整', action:'检查对应模型和运行环境是否在线。恢复后，只重试这条视频的失败步骤。'};
  if (/已变化|changed/i.test(value)) return {code:'changed', title:'原视频已被替换', action:'点“重新检测并重试”，系统会重新读取这一条视频的信息并重建相应索引。'};
  if (/未能解码|decode|Invalid argument/i.test(value)) return {code:'decode', title:'某个时间段无法解码', action:'先重新检测并重试该段；仍失败时在播放器中检查这一时间段，必要时换用完整的视频文件。'};
  if (/timeout|timed out|超时|内存|memory/i.test(value)) return {code:'resource', title:'处理超时或资源不足', action:'等待当前任务完成或释放内存后，重新检测并重试；已完成的结果保留。'};
  return {code:'processing', title:'这一步没有完成', action:'点“重新检测并重试”，从该视频的失败位置继续；可展开技术详情查看原始错误。'};
}

// This is a bounded readability check, not a promise that every frame is valid.
export async function inspectVideo(asset, {cursors=[]}={}) {
  const checkedAt = now();
  try {
    const before = await stat(asset.path);
    if (!before.isFile()) throw Error('不是有效视频文件');
    const {stdout} = await execute('ffprobe', ['-v','error','-show_format','-show_streams','-of','json',asset.path], {timeout:20000,maxBuffer:2*1024*1024});
    const info = JSON.parse(stdout), video = info.streams?.find(s=>s.codec_type==='video');
    const duration = Number(info.format?.duration || video?.duration);
    if (!video || !Number.isFinite(duration) || duration<=0) throw Error('不是有效视频，或视频时长无效');
    const frame = await execute('ffmpeg', ['-v','error','-i',asset.path,'-frames:v','1','-an','-vf','scale=64:-2,format=yuvj420p','-color_range','pc','-f','image2pipe','-c:v','mjpeg','pipe:1'], {encoding:'buffer',timeout:20000,maxBuffer:1024*1024});
    if (!frame.stdout.length) throw Error('未能解码视频首帧');
    for(const cursor of [...new Set(cursors)].filter(t=>Number.isFinite(t)&&t>0).slice(0,2)) {
      const sample=await execute('ffmpeg',['-v','error','-i',asset.path,'-ss',String(cursor),'-frames:v','1','-an','-vf','scale=64:-2,format=yuvj420p','-color_range','pc','-c:v','mjpeg','-f','image2pipe','pipe:1'],{encoding:'buffer',timeout:20000,maxBuffer:1024*1024});
      if(/partial file|Invalid NAL|Invalid data found/i.test(sample.stderr.toString()))throw Error(`在 ${cursor} 秒检测到视频截断或损坏：${sample.stderr.toString().slice(-1200)}`);
    }
    const after = await stat(asset.path);
    if (before.size!==after.size || before.mtimeMs!==after.mtimeMs) throw Error('检测时素材已变化，请稍后重试');
    const [n,d=1] = String(video.avg_frame_rate || video.r_frame_rate || '').split('/').map(Number);
    return {ok:true,checkedAt,title:'原视频可读取',action:'已通过文件信息与首帧检查，可只重试该视频的失败步骤；后续仍可能遇到局部坏帧。',
      changed:asset.size!==after.size || Math.abs(Date.parse(asset.modifiedAt)-after.mtimeMs)>2,
      metadata:{size:after.size,modifiedMs:after.mtimeMs,modifiedAt:after.mtime.toISOString(),duration,width:Number(video.width),height:Number(video.height),fps:n/d||null,codec:video.codec_name,hasAudio:info.streams.some(s=>s.codec_type==='audio')}};
  } catch(error) {
    const detail = error.stderr?.toString() || error.message;
    return {ok:false,checkedAt,...failureAdvice(detail),detail:String(detail).slice(-1800)};
  }
}

export class IndexRepair {
  constructor({store,indexer,retrieval,scanner,inspect=inspectVideo}) {
    Object.assign(this,{store,indexer,retrieval,scanner,inspect});
    this.active = new Set(); this.checking = false;
    this.job = {running:false,total:0,completed:0,percent:0,current:'',error:null};
  }
  async list() {
    let text, unavailable = null;
    try { text=await this.retrieval.request('/tasks/failures',{assetIds:this.store.data.assets.filter(a=>a.indexRetry).map(a=>a.id)}); }
    catch(error) { unavailable=`文字识别状态暂不可用：${error.message}。可刷新重试，不能据此认为没有失败任务。`; }
    const errors = new Map((text?.tasks||[]).map(t=>[t.asset_id,t]));
    const rows=[];
    for (const asset of this.store.data.assets) {
      if (asset.type!=='video'||!searchableAsset(asset)) continue;
      const task=errors.get(asset.id), failures=[];
      if (asset.aiStatus==='error') failures.push({kind:'visual',error:asset.aiError||'部分镜头未完成，请重试失败镜头'});
      for (const kind of ['asr','ocr']) if (task?.[`${kind}_status`]==='error') failures.push({kind,error:task[`${kind}_error`]||'处理未完成',cursor:task[`${kind}_cursor`]||0});
      if (!failures.length && !asset.indexRetry) continue;
      const retry=asset.indexRetry ? {...asset.indexRetry,states:Object.fromEntries(asset.indexRetry.steps.map(k=>[k,k==='visual' ? (asset.aiStatus==='ready'?'ready':asset.aiStatus==='error'?'error':this.indexer.job.currentAssetId===asset.id?'running':'pending') : task?.[`${k}_status`]||'unknown']))} : null;
      rows.push({id:asset.id,name:asset.name,path:asset.path,failures:failures.map(f=>({...f,...failureAdvice(f.error)})),check:asset.indexCheck||null,retry});
    }
    return {rows,job:{...this.job},unavailable};
  }
  async check(ids) {
    if (this.checking || this.active.size) return this.job;
    const rows=(await this.list()).rows;
    const targets=rows.filter(r=>r.failures.length && (!ids || ids.includes(r.id)));
    this.checking=true;
    this.job={running:true,total:targets.length,completed:0,percent:targets.length?0:100,current:'',error:null};
    queueMicrotask(async()=>{
      try {
        for(const row of targets) {
          const asset=this.store.data.assets.find(a=>a.id===row.id);
          if(!searchableAsset(asset))continue;
          this.job.current=asset.name;
          asset.indexCheck=await this.inspect(asset,{cursors:row.failures.map(f=>f.cursor)});
          await this.store.save();
          this.job.completed++;this.job.percent=Math.round(this.job.completed/Math.max(1,this.job.total)*100);
        }
      } catch(error) {this.job.error=error.message;}
      finally {this.job.running=false;this.job.current='';this.checking=false;}
    });
    return {...this.job};
  }
  async retry(id) {
    if (!id || typeof id!=='string') throw Error('必须选择一条视频');
    if (this.checking || this.active.has(id)) throw Error('正在检测或处理这条视频，请等待当前操作完成');
    this.active.add(id);
    try {
      const listing=await this.list(),row=listing.rows.find(r=>r.id===id);
      if (!row || !row.failures.length) throw Error('这条视频没有可重试的失败步骤，请刷新状态');
      if (listing.unavailable) throw Error(listing.unavailable);
      if(this.scanner.status().running)throw Error('素材扫描正在进行，完成后可重试这一条视频');
      if(this.indexer.job.currentAssetId===id)throw Error('这条视频已在处理中，不会重复提交');
      const asset=this.store.data.assets.find(a=>a.id===id);
      const identity=JSON.stringify([asset.path,asset.size,asset.modifiedAt]);
      const check=await this.inspect(asset,{cursors:row.failures.map(f=>f.cursor)});
      if(this.scanner.status().running || this.indexer.job.currentAssetId===id || !this.store.data.assets.includes(asset) || identity!==JSON.stringify([asset.path,asset.size,asset.modifiedAt]))throw Error('扫描或索引状态已变化，请刷新后重试这条视频');
      asset.indexCheck=check;await this.store.save();
      if(!check.ok)return {accepted:false,check};
      // Refresh only this original. Never invoke the library scanner or erase
      // its old successful results before replacements have been produced.
      if(check.changed) {
        Object.assign(asset,check.metadata);
        asset.indexRepair ||= {requestedAt:now(),scenes:null};
        asset.aiStatus='error';asset.aiError='原视频已变化，等待单条重建';
      }
      const steps=check.changed ? [...kinds] : row.failures.map(f=>f.kind);
      asset.indexRetry={requestedAt:now(),steps};await this.store.save();
      if(steps.some(k=>k!=='visual')) {
        await this.retrieval.sync(this.store.data.assets);
        const result=await this.retrieval.request('/tasks/retry',{assetId:id,kinds:steps.filter(k=>k!=='visual')});
        if(result.paused)asset.indexRetry.textPaused=true;
      }
      if(steps.includes('visual')) {
        const result=await this.indexer.retryOne(id);
        if(result.paused)asset.indexRetry.visualPaused=true;
      }
      await this.store.save();return {accepted:true,retry:asset.indexRetry,check};
    } finally {this.active.delete(id);}
  }
}
