export function elapsedLabel(start,now=Date.now()){
  const seconds=Math.max(0,Math.floor((now-Number(start))/1000))||0;
  return seconds<60?`${seconds} 秒`:`${Math.floor(seconds/60)} 分 ${seconds%60} 秒`;
}
export function fileIntakeState(document){
  if(document?.transient)return{saved:false,name:document.name,label:'仅本次选择，尚未保存',detail:'请点击“保存音频到字幕工程”，重新打开才能继续使用'};
  return document?{saved:true,name:document.name,label:'已保存',detail:document.file?'原件已存档，可直接使用；重新打开无需再选':'正文已保存在字幕工程中'}:
    {saved:false,name:'尚未导入',label:'待导入',detail:'选择文件后会保存在本字幕工程中'};
}
export function relayProgressInfo(job,now=Date.now()){
  const states={queued:'等待扩展／准备音轨',prepared:'音轨就绪，准备提交',submitted:'听悟接力进行中','result-ready':'字幕已取回，等待确认导入',completed:'字幕已确认导入',paused:'接力已暂停',cancelled:'接力已取消'};
  const phases={transfer:'本机音轨传送到浏览器',upload:'听悟网页上传',recognition:'听悟识别',download:'字幕下载'};
  const p=job.progress;let percent=null;
  if(p?.basis==='bytes'&&Number.isSafeInteger(p.completed)&&Number.isSafeInteger(p.total)&&p.total>0&&p.completed>=0&&p.completed<=p.total)percent=Math.floor(p.completed/p.total*100);
  if(['result-ready','completed'].includes(job.state))percent=100;
  const terminal=['result-ready','completed','paused','cancelled'].includes(job.state);
  const state=job.resumeState||job.state,unlocated=state==='submitted'&&!job.resultURL&&p?.phase!=='download';
  const done=['result-ready','completed'].includes(state)?4:p?.phase==='download'?3:state==='submitted'?(unlocated?1:2):state==='prepared'||p?.phase==='upload'?1:0;
  const checkpoint=Date.parse(p?.phase==='recognition'?(job.submitIntentAt||job.createdAt):(job.progressUpdatedAt||job.createdAt)),stageElapsed=elapsedLabel(checkpoint,terminal?Date.parse(job.updatedAt):now);
  return{phase:states[job.state]||'等待状态',label:terminal?states[job.state]:unlocated?'查找本次听悟原记录':state==='submitted'&&p?.phase!=='download'?'原记录已定位，等待正文／准备导出':phases[p?.phase]||states[job.state],percent,active:!terminal,
    overallPercent:done*25,detail:`总流程 ${done}/4 步（${done*25}%）：传送音轨 → 定位原记录 → 正文可导出 → 取回字幕`,
    note:terminal?'':percent===null?`本阶段等待 ${stageElapsed}。${unlocated?'尚未确认云端识别状态；不是已经识别了 50%。':'云端未提供可核验百分比，不估算识别速度。'} 浏览器会定期检查原任务，不会重新上传。`:p?.phase==='transfer'?'按实际已传字节计算，不代表听悟识别进度。':'按实际已下载字节计算。',
    elapsed:elapsedLabel(Date.parse(job.createdAt),terminal?Date.parse(job.updatedAt):now),
    slow:!terminal&&now-checkpoint>120000};
}
export function audioExportProgressInfo(job,now=Date.now()){
  const ready=job.state==='ready',manual=job.state==='manual',cancelled=job.state==='cancelled';
  const stage=ready?5:job.probe?.bytes?4:({source:0,range:2,share:2,encode:3}[job.progress?.phase]??(job.binding?2:0));
  const labels={source:'核对来源并导出范围信息',range:'已核对范围，准备音频共享',share:'设置纯音频 MP3 与保存位置',encode:'FCP 编码／等待指定文件',receive:'校验音轨与时长'};
  const stalled=!ready&&!cancelled&&now-(job.progress?.updatedAt||job.created)>120000;
  return{percent:stage*20,active:!ready&&!manual&&!cancelled,label:ready?'音频已接收，下一步可提交听悟':manual?'自动导出已停止，可重试或手动接续':cancelled?'接收已取消':job.probe?.bytes?'文件已出现，稳定后校验接收':labels[job.progress?.phase]||'等待确认导出／辅助功能授权',
    detail:`音频流程 ${stage}/5 步：来源 → 范围 → 共享设置 → 导出文件 → 校验接收`,elapsed:elapsedLabel(job.created,job.finishedAt||((ready||cancelled)&&job.probe?.seen)||now),
    note:manual?(job.error||'请按本次路径手动导出，文件保留'):stalled?'超过 2 分钟没有新步骤，请检查 FCP 弹窗或授权；可按原任务手动接续，不要重复新建。':'百分比按已完成步骤计算，不代表 FCP 编码速度；未上传听悟。',slow:stalled&&!manual};
}
export function localProgressInfo(progress,now=Date.now()){
 const total=progress.total||4,done=progress.completed||0;
 return{percent:Math.floor(done/total*100),active:!['completed','failed','waiting'].includes(progress.state),label:progress.label,
 detail:`已完成 ${done}/${total} ${progress.unit||'步'}`,elapsed:elapsedLabel(progress.startedAt,progress.finishedAt||now),note:progress.error||progress.note||'百分比按实际完成步骤计算；文稿只在本机处理。'};
}
export function cloudProgressInfo(progress,now=Date.now()){
  const total=progress?.total||0,done=progress?.completed||0;
  return{percent:total>0?Math.floor(done/total*100):null,active:!['completed','failed'].includes(progress?.phase),
    label:({preparing:'正在准备模型请求',requesting:'等待云端模型响应',completed:'模型建议已返回，尚未应用',failed:'模型请求未完成，原字幕未改动'}[progress?.phase]||'正在连接云端模型'),
    detail:total?`已完成 ${done}/${total} 句 · 第 ${progress.batch||1}/${progress.batches||1} 批`:'正在读取任务状态',
    elapsed:elapsedLabel(progress?.startedAt,progress?.finishedAt||now),
    note:progress?.phase==='requesting'?'百分比按已完整返回的批次句数计算；当前批次没有逐字进度，不会伪造增长。':''};
}
