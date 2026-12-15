import {SUBTITLE_RATES, subtitleTime, subtitleClock, parseSubtitleSrt, normalizeSubtitleProject, subtitleWarnings} from './subtitle-core.mjs';
import {cleanupEdits} from './subtitle-cleanup.mjs';
import {subtitlePosition} from './subtitle-position.mjs';
import {cueAtTime,playbackPosition} from './subtitle-playback.mjs';
import {matchNarration,narrationCues,splitSubtitleCue} from './subtitle-narration.mjs';
import {subtitleCueStyle,setSubtitlePosition,subtitlePositionGroups,subtitleSpeechRole} from './subtitle-core.mjs';
import {compareNarrationAsync,applyComparison,partitionComparison} from './subtitle-compare.mjs';
import {fileIntakeState,relayProgressInfo,cloudProgressInfo,elapsedLabel,audioExportProgressInfo,localProgressInfo} from './subtitle-feedback.mjs';
import {subtitleContinuityPlan,applySubtitleContinuity,subtitleDelivery} from './subtitle-timing.mjs';

const root = document.querySelector('#subtitle-app');
const e = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const s = {projects: [], project: null, fonts: [], fontsError: '', error: '', selected: null, undo: [], redo: [], dirty: false, sequence: 0, busy: false, conflict: false, confirmed: false, status: '', audioURL: null, audioTime: 0, audioDuration: 0, audioToken: 0, peaks: [], waveStatus: '', saveTimer: null};
s.workspaces=[];s.workspace='';s.ai={provider:'deepseek',model:'',configured:false};s.aiError='';s.aiBusy=false;s.fontSearch='';s.fontsLoaded=false;
s.followAudio=true;s.activeCueId=null;s.listening=false;s.playbackLinked=false;s.resumeAudio=false;
s.projectFilter='active';s.projectSearch='';s.documentBusy=false;s.speechFilter='all';s.cueSearch='';
s.audioFile=null;s.audioUploadBusy=false;s.relay=null;s.relayProject=null;
s.audioJob=null;s.audioJobChecking=false;
s.styleRole='dialogue';s.positionScope='all';s.cloudProgress=null;
s.documentProgress=null;s.comparisonProgress=null;s.compareBusy=false;
s.audioSaveProgress=null;
const speechLabels={narration:'旁白',dialogue:'人物对白',uncertain:'待确认'};
function editingStyle(p=s.project){
  if(s.styleRole==='base')return p.style;
  p.roleStyles||={};return p.roleStyles[s.styleRole]||=( {...p.style} );
}
function speechOptions(role){return Object.entries(speechLabels).map(([v,label])=>`<option value="${v}" ${role===v?'selected':''}>${label}</option>`).join('');}
function fileIntake(id,label,saved,accept,busy=false){
  const f=fileIntakeState(saved);
  return `<div class="file-intake ${f.saved?'is-saved':''}"><span class="badge">${e(f.label)}</span><strong>${e(f.name)}</strong><p class="caption">${e(f.detail)}</p><input hidden id="${id}" type="file" accept="${accept}" aria-label="${label}" ${busy?'disabled':''}><button type="button" data-action="choose-file" data-file-input="${id}" ${busy?'disabled':''}>${busy?'正在读取并保存…':f.saved?'更换文件':label}</button></div>`;
}
function progressMarkup(info){return `<div class="task-progress" role="status"><strong>${e(info.label)}${info.percent===null?'':` · ${info.percent}%`}</strong>${info.overallPercent!==undefined?`<p>总流程 ${info.overallPercent}%（按已完成步骤）</p><progress max="100" value="${info.overallPercent}" aria-label="接力总流程"></progress>`:''}${info.percent!==null||info.active?`<progress max="100" ${info.percent===null?'':`value="${info.percent}"`} aria-label="${e(info.label)}"></progress>`:''}<p class="caption">${info.detail?`${e(info.detail)} · `:''}已用 ${e(info.elapsed)}${info.note?` · ${e(info.note)}`:''}</p>${info.slow?'<p class="caption">此阶段长时间没有完成，请检查对应 App 的弹窗或连接；不要重复提交。</p>':''}</div>`;}
function cloudProgressPanel(location='cleanup'){return `<div data-cloud-progress="${location}">${s.cloudTask===location&&s.cloudProgress&&s.cloudProject===s.project?.id?progressMarkup(cloudProgressInfo(s.cloudProgress)):''}</div>`;}
function refreshCloudProgress(){for(const n of root.querySelectorAll('[data-cloud-progress]'))n.innerHTML=s.cloudTask===n.dataset.cloudProgress&&s.cloudProgress&&s.cloudProject===s.project?.id?progressMarkup(cloudProgressInfo(s.cloudProgress)):'';}
function localProgressContent(kind){const p=kind==='comparison'?s.comparisonProgress:s.documentProgress;if(p?.projectId===s.project?.id&&(kind==='comparison'||p.kind===kind))return progressMarkup(localProgressInfo(p));return s.project?.documents?.[kind]?`<div class="task-progress" role="status"><strong>本机文稿已保存 · 100%</strong><progress value="100" max="100" aria-label="文稿保存完成"></progress><p class="caption">重新打开可直接使用；对稿与云端识别是另一步，不会自动运行。</p></div>`:'';}
function localProgressPanel(kind){return `<div data-local-progress="${kind}">${localProgressContent(kind)}</div>`;}
function refreshLocalProgress(){for(const n of root.querySelectorAll('[data-local-progress]'))n.innerHTML=localProgressContent(n.dataset.localProgress);}
function documentStep(kind,completed,label,state='running',error){const previous=s.documentProgress;s.documentProgress={...previous,projectId:s.project.id,kind,total:4,completed,label,state,error,...(['completed','failed'].includes(state)?{finishedAt:Date.now()}:{} )};refreshLocalProgress();}
function relayIdleStatus(){
 const n=root.querySelector('#tingwu-relay');if(!n||!s.project)return;n.querySelector('.relay-idle-status')?.remove();
 n.querySelector('.audio-save-progress')?.remove();if(s.audioSaveProgress?.projectId===s.project.id)n.insertAdjacentHTML('beforeend',`<div class="audio-save-progress">${progressMarkup(localProgressInfo(s.audioSaveProgress))}</div>`);
 const jobs=s.relayProject===s.project.id?s.relay?.jobs||[]:[];if(jobs.length)return;
 const j=s.audioJob?.projectId===s.project.id?s.audioJob:null;
 const text=s.project.audioAsset?'总流程 0% · 尚未提交。音频已在本机就绪；点击“提交本次音频到听悟”并确认后开始，不会自动上传。':j?.state==='manual'?`总流程 0% · 听悟尚未开始：上方音频自动导出已停止。${j.error||'请先接续原音频任务'}。音频接收成功后才可提交听悟。`:'总流程 0% · 听悟尚未开始：等待上方音频导出并接收完成，不是在云端识别。';
 n.insertAdjacentHTML('beforeend',`<p class="caption relay-idle-status" role="status">${e(text)}</p>`);
}
async function cloudRequest(endpoint,body){
  let previousId;try{previousId=(await api('/ai/progress')).id;}catch{/* Progress failure must not duplicate a paid request. */}
  const startedAt=Date.now(),total=s.project?.cues.length||0;s.cloudTask=body.task==='comparison'?'comparison':'cleanup';s.cloudProject=s.project?.id;s.cloudProgress={startedAt,phase:'preparing',completed:0,total,batch:1,batches:body.task==='comparison'?Math.ceil(total/40):1};refreshCloudProgress();root.querySelector(`[data-cloud-progress="${s.cloudTask}"]`)?.scrollIntoView({block:'center'});
  let active=true,polling=false;
  const timer=setInterval(async()=>{if(!active||polling)return;polling=true;try{const p=await api('/ai/progress');if(active&&p.id&&p.id!==previousId){s.cloudProgress=p;refreshCloudProgress();}}catch{/* Elapsed time remains visible even if a status poll fails. */}finally{polling=false;if(active)refreshCloudProgress();}},1000);
  try{const result=await api(endpoint,body);s.cloudProgress={...s.cloudProgress,phase:'completed',completed:s.cloudProgress?.total||1,total:s.cloudProgress?.total||1,finishedAt:Date.now()};return result;}
  catch(error){s.cloudProgress={...s.cloudProgress,phase:'failed',finishedAt:Date.now()};throw error;}
  finally{active=false;clearInterval(timer);refreshCloudProgress();}
}
function positionSummary(){
  const groups=subtitlePositionGroups(s.project);
  return groups.length>1?`当前有 ${groups.length} 种字幕位置：${groups.map(g=>`${g.count} 句（X ${g.positionX} / Y ${g.positionY}）`).join('；')}。此前只调某一类型不会影响其他类型。`:`全片位置一致${groups.length?`：X ${groups[0].positionX} / Y ${groups[0].positionY}`:''}。`;
}
function updatePositionSummary(){const n=root.querySelector('#position-summary');if(n)n.textContent=positionSummary();}
function moveSubtitle(position,p=s.project){setSubtitlePosition(p,position,{scope:s.positionScope,role:s.styleRole});}
function workflowPanel(p){return `<section class="card" id="speech-workflow"><h2>影片流程与字幕类型</h2><label>这部片子<select data-project="workflow"><option value="interview" ${(p.workflow||'interview')==='interview'?'selected':''}>纯采访：听悟识别 → 人工校对</option><option value="mixed" ${p.workflow==='mixed'?'selected':''}>有旁白稿：旁白＋人物对白对照校对</option></select></label><p class="caption">导入识别结果后，在下方“逐句试听与字幕校对”的独立“字幕类型”列手动选择旁白／人物对白／待确认，也可以筛选后批量设置。类型决定使用哪套字体，不改变文字、时间或音频。纯采访无需文稿或大模型。</p></section>`;}
function speechReviewTools(p){
  const counts={narration:0,dialogue:0,uncertain:0};for(const cue of p.cues)counts[subtitleSpeechRole(p,cue)]++;
  return `<div class="speech-review-tools"><p class="caption">先试听，再在每行“字幕类型”中选择。旁白和人物对白使用各自的字体；拿不准时保留“待确认”。</p><div class="speech-counts">${Object.entries(speechLabels).map(([role,label])=>`<span class="speech-tag" data-role="${role}">${label} ${counts[role]} 句</span>`).join('')}</div><div class="toolbar"><label>按字幕类型筛选<select id="speech-filter"><option value="all" ${s.speechFilter==='all'?'selected':''}>全部类型</option>${speechOptions(s.speechFilter)}</select></label><label>批量改为<select id="batch-speech-role">${speechOptions('dialogue')}</select></label>${btn('batch-role','将当前筛选的字幕标为此类型')}</div></div>`;
}
function timingPanel(p){return `<section class="card" id="subtitle-timing"><h2>字幕模板与旁白衔接</h2><div class="style-grid"><label>Final Cut 字幕模板<select data-project="titleTemplate"><option value="basic" ${p.titleTemplate!=='fade'?'selected':''}>基础标题（无渐隐）</option><option value="fade" ${p.titleTemplate==='fade'?'selected':''}>基础渐隐（Final Cut 原生）</option></select></label><label>渐隐方式<select data-project="fadeMode"><option value="group" ${p.fadeMode!=='each'?'selected':''}>连续旁白：仅整组开头淡入、结尾淡出</option><option value="each" ${p.fadeMode==='each'?'selected':''}>每句分别淡入淡出</option></select></label><label>填补短停顿的范围<select id="continuity-scope"><option value="narration">只连接相邻旁白（推荐）</option><option value="all">连接所有相邻字幕</option></select></label><label>保留空白的间隔（秒）<input id="continuity-threshold" type="number" min="0.1" max="30" step="0.1" value="5"></label></div><div class="toolbar">${btn('connect-subtitles','预览短停顿衔接',!p.cues.length)}</div><p class="caption">把前一句的结束延长到下一句开始；默认间隔小于 5 秒才连接，5 秒及以上仍留空。只连接旁白时，不跨过人物对白或待确认字幕。先预览再确认，支持撤销；不移动任何开头，不修改听悟原始时间锚点。</p><p class="caption">基础渐隐仍输出逐句可编辑的独立紫色标题，不是复合片段。整组渐隐需先让旁白首尾相接；人物对白单句渐隐。上方静态画面用于对位，不模拟渐隐动画，动画以 FCP 为准。旧项目不会自动切换模板或改变时间。</p>${p.titleTemplate==='fade'?'<p class="caption">清晰文字建议：“文字本体模糊”设为 0。基础渐隐暂不输出未验证的文字模糊参数。</p>':''}</section>`;}
function applyCueFilters(){
  if(!s.project)return;const cues=new Map(s.project.cues.map(c=>[c.id,c]));let visible=0;
  for(const row of root.querySelectorAll('tr[data-cue]')){const cue=cues.get(row.dataset.cue);if(!cue)continue;row.hidden=!!s.cueSearch&&!`${cue.text}\n${cue.translation}`.includes(s.cueSearch)||s.speechFilter!=='all'&&subtitleSpeechRole(s.project,cue)!==s.speechFilter;if(!row.hidden)visible++;}
  const count=root.querySelector('#cue-filter-status');if(count)count.textContent=`当前显示 ${visible}/${s.project.cues.length} 句；批量设置仅影响这些可见字幕。`;
}
function reviewComparison(rows){
  const groups=partitionComparison(s.project,rows),indexed=new Map(rows.map((r,i)=>[r.id,i]));
  if(!groups.differences.length&&!groups.typeOnly.length){s.status=`对照完成：${rows.length} 句一致，无需逐条确认；未修改字幕。`;status();return Promise.resolve([]);}
  return new Promise(resolve=>{
    const dialog=document.createElement('dialog');dialog.className='subtitle-dialog comparison-dialog';
    const cueMap=new Map(s.project.cues.map((c,i)=>[c.id,{...c,number:i+1}]));
    dialog.innerHTML=`<form method="dialog"><h2>只看对稿差异</h2><p class="comparison-summary">文字差异／待核对 ${groups.differences.length} 句 · 仅类型建议 ${groups.typeOnly.length} 句 · 完全一致 ${groups.unchanged.length} 句</p><p class="caption">默认只展开有差异的句子，相同内容无需确认。模型没有听过音频，建议请试听后应用；不改时间或识别原文，未勾选不改。字幕类型可在工作台列表中手动选择。</p>${groups.differences.length?'':'<p class="comparison-empty">没有文字差异，无需逐句校对。下方类型建议可按需要展开。</p>'}${groups.differences.map(r=>{const c=cueMap.get(r.id);return `<section class="edit-suggestion" data-comparison="${indexed.get(r.id)}"><label class="check"><input type="checkbox" name="apply-row">应用本句文字 · 第 ${c.number} 句 · ${subtitleClock(c.start)}—${subtitleClock(c.end)}</label><span class="speech-tag" data-role="${r.currentRole}">${speechLabels[r.currentRole]}</span><p><strong>当前字幕：</strong>${e(r.before)}</p><label>建议字幕（可修改）<textarea maxlength="4000" name="suggestion">${e(r.after)}</textarea></label>${r.currentRole!==r.role?`<label class="check"><input type="checkbox" name="apply-type">同时采用类型建议：${speechLabels[r.currentRole]} → ${speechLabels[r.role]}（默认保留原类型）</label>`:''}<details class="comparison-evidence"><summary>${r.manuscriptDiff?'旁白稿存在差异，查看依据':'查看识别原文、旁白稿与原因'}</summary><p><strong>听悟原文：</strong>${e(c.original)}</p><p><strong>旁白稿：</strong>${e(r.manuscript||'无可靠匹配')}</p><p class="caption">${e(r.reason)}</p></details><button type="button" data-listen="${e(r.id)}">试听本句</button></section>`;}).join('')}${groups.typeOnly.length?`<details class="comparison-types"><summary>仅类型建议 ${groups.typeOnly.length} 句（文字相同，可选；不必逐条处理）</summary>${groups.typeOnly.map(r=>{const c=cueMap.get(r.id);return `<section class="edit-suggestion" data-comparison="${indexed.get(r.id)}" data-type-only="true"><label class="check"><input type="checkbox" name="apply-row">第 ${c.number} 句：${speechLabels[r.currentRole]} → ${speechLabels[r.role]}</label><p>${e(r.before)}</p><p class="caption">${e(r.reason)}</p><button type="button" data-listen="${e(r.id)}">试听本句</button></section>`;}).join('')}</details>`:''}${groups.unchanged.length?`<p class="caption">已省略 ${groups.unchanged.length} 句相同内容，不需勾选，也不会修改。</p>`:''}<div class="toolbar"><button value="cancel">关闭，不应用</button><button value="confirm" class="primary">应用勾选的差异</button></div></form>`;
    dialog.querySelectorAll('[data-listen]').forEach(b=>b.addEventListener('click',()=>{const c=s.project.cues.find(c=>c.id===b.dataset.listen),a=root.querySelector('audio');if(a&&s.audioURL){a.pause();a.currentTime=c.start;playEnd=c.end;a.play().catch(report);}else report(Error('请先接入本次音频再试听'));}));
    const close=value=>{root.querySelector('audio')?.pause();dialog.close();dialog.remove();resolve(value);};
    dialog.querySelector('form').addEventListener('submit',event=>{event.preventDefault();close(event.submitter.value==='confirm'?[...dialog.querySelectorAll('[data-comparison]')].filter(n=>n.querySelector('[name="apply-row"]').checked).map(n=>{const row=rows[Number(n.dataset.comparison)];return{...row,after:n.querySelector('textarea')?.value??row.after,role:n.dataset.typeOnly||n.querySelector('[name="apply-type"]')?.checked?row.role:subtitleSpeechRole(s.project,cueMap.get(row.id))};}).filter(r=>r.after!==r.before||r.role!==subtitleSpeechRole(s.project,cueMap.get(r.id))):[]);});
    dialog.addEventListener('cancel',event=>{event.preventDefault();close([]);});document.body.append(dialog);dialog.showModal();
  });
}
const DRAFT_KEY = 'director-subtitle-recovery-v1:';
let windowId;
try {windowId=sessionStorage.getItem('director-subtitle-window')||crypto.randomUUID();sessionStorage.setItem('director-subtitle-window',windowId);}catch{windowId=crypto.randomUUID();}
const draftKey=id=>`${DRAFT_KEY}${id}:${windowId}`;
function recoveryEntries() {
  const result=[];
  try {for(let i=0;i<localStorage.length;i++){const key=localStorage.key(i);if(!key?.startsWith(DRAFT_KEY))continue;try{const value=JSON.parse(localStorage.getItem(key));if(/^[a-f0-9-]{36}$/.test(value?.project?.id)){normalizeSubtitleProject(value.project);result.push({key,...value});}}catch{/* 保留无法读取的原始草稿 */}}}catch{/* 存储禁用时正式保存仍可使用 */}
  return result.sort((a,b)=>(b.updatedAt||'').localeCompare(a.updatedAt||''));
}
// HTML dialogs work in both the standalone app and FCP's WKWebView, including
// hosts that don't implement native JavaScript prompt/confirm delegates.
function ask(message, {input = false, multiline = false} = {}) {
  return new Promise(resolve => {
    const previous = document.activeElement, dialog = document.createElement('dialog');
    dialog.className = 'subtitle-dialog';
    dialog.innerHTML = `<form method="dialog"><h2>${multiline ? '粘贴带时间的 SRT 字幕' : input ? '确认拆分位置' : '请确认修改'}</h2><p style="white-space:pre-wrap">${e(message)}</p>${multiline ? '<label>SRT 字幕内容<textarea name="value" rows="12" maxlength="750000" required></textarea></label>' : input ? '<label>字符位置<input name="value" type="number" min="1" required></label>' : ''}<div class="toolbar"><button value="cancel" type="submit" formnovalidate>取消</button><button value="confirm" class="primary" type="submit">确定</button></div></form>`;
    const finish = result => {dialog.close(); dialog.remove(); if(previous?.isConnected)previous.focus(); resolve(result);};
    dialog.querySelector('form').addEventListener('submit', event => {event.preventDefault(); finish(event.submitter?.value === 'confirm' ? (input || multiline ? dialog.querySelector('input,textarea').value : true) : (input || multiline ? null : false));});
    dialog.addEventListener('cancel', event => {event.preventDefault();finish(input || multiline ? null : false);});
    document.body.append(dialog); dialog.showModal();
    (dialog.querySelector('input,textarea') || dialog.querySelector('button')).focus();
  });
}
function reviewEdits(edits,label){
  return new Promise(resolve=>{
    const dialog=document.createElement('dialog');dialog.className='subtitle-dialog';
    dialog.innerHTML=`<form method="dialog"><h2>${e(label)} · ${edits.length} 句建议</h2><p>逐句核对后选择应用；不改识别原文、时间或音视频。可撤销，保存另建版本。空串表示仅隐藏该句字幕。</p>${edits.map((x,i)=>`<section class="edit-suggestion"><label class="check"><input type="checkbox" name="edit" value="${i}" checked>应用这条建议</label><del>${e(x.before)}</del><ins>${e(x.after||'（隐藏显示，保留时间）')}</ins></section>`).join('')}<div class="toolbar"><button value="cancel">取消</button><button value="confirm" class="primary">应用勾选修改</button></div></form>`;
    const close=value=>{dialog.close();dialog.remove();resolve(value);};
    dialog.querySelector('form').addEventListener('submit',event=>{event.preventDefault();close(event.submitter.value==='confirm'?[...dialog.querySelectorAll('input:checked')].map(n=>edits[Number(n.value)]):[]);});dialog.addEventListener('cancel',event=>{event.preventDefault();close([]);});document.body.append(dialog);dialog.showModal();
  });
}
function fontOptions(){
  const query=s.fontSearch.toLocaleLowerCase();
  const matches=s.fonts.filter(f=>!query||JSON.stringify([f.family,f.displayName,f.aliases]).toLocaleLowerCase().includes(query));
  const current=s.fonts.find(f=>f.family===(s.project?editingStyle().font:undefined));
  if(current&&!matches.includes(current))matches.unshift(current);
  if(!current&&s.project)matches.unshift({family:editingStyle().font,displayName:`${editingStyle().font}（${s.fontsLoaded?'当前不可用':'正在读取系统字体'}）`});
  return matches.map(f=>`<option value="${e(f.family)}" ${f.family===(s.project?editingStyle().font:undefined)?'selected':''}>${e(f.displayName||f.family)}${f.displayName&&f.displayName!==f.family?` · ${e(f.family)}`:''}</option>`).join('');
}
const cloudProviders={deepseek:{name:'DeepSeek 官方',host:'api.deepseek.com',endpoint:'https://api.deepseek.com/chat/completions',model:''},baishan:{name:'白山智算',host:'api.edgefn.net',endpoint:'https://api.edgefn.net/v1/chat/completions',model:'DeepSeek-V4-Flash'}};
function cloudInfo(){return cloudProviders[s.ai.provider]||cloudProviders.deepseek;}
function cloudSettings(){return `<details class="card"><summary>大模型 API 设置（可选）</summary><p class="caption">可以暂不配置，不影响字幕编辑、字体、画面对位和导出。支持 DeepSeek 官方与白山智算，两家密钥分开保存在 Mac 钥匙串。净化、旁白／对白对照均先预览再应用。</p><p class="caption">只在点击云端功能并确认时发送字幕文字；对照还会发送旁白稿；不发送视频、音频、参考画面。可能产生 API 费用。密钥不进入工程、配置文件或浏览器草稿。</p><label>服务商<select id="ai-provider">${Object.entries(cloudProviders).map(([v,x])=>`<option value="${v}" ${s.ai.provider===v?'selected':''}>${e(x.name)}</option>`).join('')}</select></label><p class="caption" id="ai-endpoint">固定服务地址：${e(cloudInfo().endpoint)}</p><label>模型 ID<input id="ai-model" value="${e(s.ai.model)}" placeholder="填写控制台当前可用模型 ID" maxlength="120"></label><label>API 密钥<input id="ai-key" type="password" autocomplete="off" placeholder="${s.ai.configured?'已存入该服务商钥匙串；留空保留':'尚未配置该服务商密钥'}" maxlength="512"></label><label class="check"><input id="ai-keychain-consent" type="checkbox">同意将本次填写的密钥保存到 Mac 钥匙串</label><div class="toolbar">${btn('ai-config','保存模型设置',s.aiBusy)}</div><p class="caption" id="ai-config-status">${e(s.aiError||`当前保存：${cloudInfo().name}；密钥${s.ai.configured?'已配置':'未配置'}。更换服务商后需保存才生效，不会自动调用。`)}</p></details>`;}
function theme() {try{document.documentElement.dataset.theme = window.parent !== window ? window.parent.document.documentElement.dataset.theme : (localStorage.getItem('director-media-theme') || 'dark');}catch{document.documentElement.dataset.theme='dark';}}
theme();
const btn = (action, text, disabled = false, primary = false) => `<button type="button" data-action="${action}" ${disabled ? 'disabled' : ''} ${primary ? 'class="primary"' : ''}>${text}</button>`;
async function api(endpoint, body) {
  const timeout=endpoint.endsWith('/cleanup')?600000:endpoint.startsWith('/audio-jobs/')||endpoint.startsWith('/audio-uploads/')?180000:30000;
  let response;try{response=await fetch(`/api/subtitles${endpoint}`, {...(body === undefined ? {} : {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)}),signal:AbortSignal.timeout(timeout)});}catch(error){if(['TimeoutError','AbortError'].includes(error.name))throw Error('本次请求等待超时；后台可能仍在完成原任务，请刷新状态，不要重复提交。文件与原字幕保留。');throw error;}
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || `操作失败 ${response.status}`);
  return result;
}
function report(error) {s.error = error.message || String(error); status();}
function status() {
  const node = document.querySelector('#subtitle-status');
  if (node) {node.textContent = s.error || s.status; node.className = `status ${s.error ? 'error' : ''}`;}
  const undo = root.querySelector('[data-action="undo"]'), redo = root.querySelector('[data-action="redo"]');
  if (undo) undo.disabled = !s.undo.length; if (redo) redo.disabled = !s.redo.length;
  window.parent.postMessage({type: 'director-subtitle-dirty', dirty: s.dirty}, window.location.origin);
}
function stash() {try {if (s.project && s.dirty) localStorage.setItem(draftKey(s.project.id), JSON.stringify({project: s.project, savedRevision: s.project.revision, updatedAt:new Date().toISOString()}));} catch {s.status = '本机恢复草稿不可写，请立即保存或导出备份';}}
function undoPoint() {s.undo.push(structuredClone(s.project)); if (s.undo.length > 20) s.undo.shift(); s.redo = [];}
function projectButtons() {
  return s.projects.filter(x=>(x.state||'active')===s.projectFilter&&x.name.toLocaleLowerCase().includes(s.projectSearch.toLocaleLowerCase())).map(x => `<article class="project-item"><button type="button" data-action="open" data-id="${e(x.id)}" ${x.state==='trashed'?'disabled':''} class="${s.project?.id === x.id ? 'active' : ''}"><strong>${e(x.name)}</strong><small>${x.cueCount} 句 · V${x.revision}</small></button><div class="project-item-actions">${x.state==='trashed'||x.state==='archived'?`<button type="button" data-action="project-restore" data-id="${e(x.id)}" aria-label="恢复 ${e(x.name)}">恢复</button>`:`<button type="button" data-action="project-archive" data-id="${e(x.id)}" aria-label="归档 ${e(x.name)}">归档</button>`}${x.state!=='trashed'?`<button type="button" data-action="project-trash" data-id="${e(x.id)}" aria-label="移到回收站：${e(x.name)}">删除</button>`:''}</div></article>`).join('') || '<p class="muted">此分类没有项目。</p>';
}
function documentPanel(p){
 const recognition=p.documents?.recognition,narration=p.documents?.narration,rows=narration?.alignment||[];
 return `${workflowPanel(p)}<section class="card" id="document-intake"><h2>识别接续与旁白文稿</h2><div class="document-grid"><section><h3>① 手动上传识别结果</h3><p class="caption">自动流程失败时从这里接续。SRT / VTT 带时间码，可导入逐句字幕；TXT / DOCX 仅保存原稿，不会凭字数生成时间。</p><label>上传识别文档<input id="recognition-document" type="file" accept=".srt,.vtt,.txt,.docx" ${s.documentBusy?'disabled':''}></label><p class="caption">${e(recognition?`已保存：${recognition.name} · ${recognition.kind==='timed'?'含时间码':'无时间码'}`:'尚未导入识别文档')}</p>${recognition?.kind==='text'?btn('recognition-as-narration','将此原稿用于旁白匹配'):''}</section><section><h3>② 上传影片旁白文稿</h3><p class="caption">支持 TXT / DOCX，也可读取 SRT / VTT 的正文。结合本次识别时间锚点初步匹配；播放音频可跟随已定位段落，未定位段落需试听标记。</p><label>上传整篇旁白文稿<input id="narration-document" type="file" accept=".txt,.docx,.srt,.vtt" ${s.documentBusy?'disabled':''}></label><p class="caption">${e(narration?`已保存：${narration.name}`:'尚未导入旁白文稿')}</p>${btn('compare-local','本地对照旁白稿（不调用模型）',!narration||!p.cues.length||s.aiBusy)}${btn('compare-ai','大模型辅助区分与纠错（先预览）',!narration||!p.cues.length||s.aiBusy)}<p class="caption">对白全部保留；两份文字有差异时先试听，不把旁白稿覆盖整片。大模型可选。</p>${btn('match-narration','高级：查看文稿时间锚点',!narration||s.documentBusy)}</section></div>${rows.length?`<p class="caption">共 ${rows.length} 段 · ${rows.filter(r=>['anchored','manual'].includes(r.state)).length} 段有时间。识别锚点不是人工核验；部分句内位置、短句和重复句不猜时间。标记时间只改字幕，不剪音频。</p><div class="narration-list">${rows.map((r,i)=>`<section class="narration-row" data-narration-id="${e(r.id)}"><strong>第 ${i+1} 段 · ${e({anchored:'识别整句锚点 · 待试听',manual:'试听标记',unmatched:'未匹配', 'needs-mark':'句内 / 重复匹配 · 待标记'}[r.state])}</strong><p>${e(r.text)}</p><p class="caption">${r.start!==null?subtitleClock(r.start):'未标开始'} → ${r.end!==null?subtitleClock(r.end):'未标结束'}${r.windowStart!==undefined?` · 候选声音范围 ${subtitleClock(r.windowStart)}—${subtitleClock(r.windowEnd)}`:''}</p><div class="toolbar"><button type="button" data-action="narration-seek" data-id="${e(r.id)}" ${!s.audioURL?'disabled':''}>试听定位</button><button type="button" data-action="narration-start" data-id="${e(r.id)}" ${!s.audioURL?'disabled':''}>标记开始</button><button type="button" data-action="narration-end" data-id="${e(r.id)}" ${!s.audioURL?'disabled':''}>标记结束</button></div></section>`).join('')}</div><p class="caption">生成前会再次确认，保留旧版与识别原稿；不会自动发送 FCP。</p>`:''}</section>`;
}
function relayPanel(p){
 const r=s.relayProject===p.id?s.relay:null,labels={queued:'等待扩展',prepared:'待提交',submitted:'听悟接力进行中','result-ready':'结果已取回',completed:'已导入',paused:'已暂停',cancelled:'已取消'};
 return `<section class="card" id="tingwu-relay"><h2>听悟网页 · 独立字幕接力</h2><p class="caption">${r?.connected?`独立扩展已连接 · 最近心跳 ${elapsedLabel(r.lastSeenAt)}前`:'独立扩展未连接；需先安装并加载“导演字幕 · 听悟接力”'}。不改影片案例库，不接 Notion 或收费 API。每次上传都需你确认，只发送本次声音。</p><div class="toolbar">${btn('persist-audio',s.audioUploadBusy?'正在保存本机音轨…':'保存音频到字幕工程',!s.audioFile||s.audioUploadBusy)}${btn('relay-create','提交本次音频到听悟',!p.audioAsset||!r?.connected||s.audioUploadBusy)}${btn('relay-refresh','刷新接力状态')}</div><p class="caption">${p.audioAsset?`已保存本机音轨：${e(p.audioName)} · ${subtitleClock(p.audioAsset.duration)}；重新打开可直接播放。`:'请先通过上方 FCP 音频接收入口导出，或手动选择纯音频并保存；保存只在本机进行，不会上传。'}</p>${(r?.jobs||[]).slice(0,8).map(j=>`<article class="edit-suggestion"><strong>${e(labels[j.state])} · ${e(j.audioName)}</strong>${progressMarkup(relayProgressInfo(j))}<p class="caption">${e(j.message)}<br>听悟记录名：${e(j.remoteTitle)}${j.resultURL?` · <a href="${e(j.resultURL)}" target="_blank" rel="noopener">查看听悟原记录</a>`:''}</p><div class="toolbar">${j.state==='result-ready'?`<button type="button" data-action="relay-import" data-id="${e(j.id)}">核对并导入字幕</button>`:''}${j.state==='paused'?`<button type="button" data-action="relay-resume" data-id="${e(j.id)}">继续原任务</button>`:''}${!['completed','cancelled'].includes(j.state)?`<button type="button" data-action="relay-cancel" data-id="${e(j.id)}">取消接力</button>`:''}</div></article>`).join('')}</section>`;
}
function audioIntakePanel(p){
 const j=s.audioJob?.projectId===p.id?s.audioJob:null,active=j&&!['ready','cancelled'].includes(j.state);
 const taskStatus=j?.state==='cancelled'?'任务已取消，文件保留':[j?.state==='ready'?'':j?.error,j?.message].filter(Boolean).join('；')||({waiting:'等待启动 FCP 导出',exporting:'FCP 正在导出，请不要改变选区',manual:'等待手动导出',ready:'本次音频已接收并绑定范围'}[j?.state]);
 const launch=j?.state==='waiting'&&!window.webkit?.messageHandlers?.subtitleAudioExport?`<p><a href="directortoolbox://audio?id=${e(j.id)}&token=${e(j.token)}&projectId=${e(j.projectId)}">打开导演工具箱开始 FCP 音频导出</a></p>`:'';
 return `<section class="card" id="audio-intake"><h2>① 从 Final Cut 接收本次音频</h2>
 <p class="caption">推荐在 FCP 时间线上用 I / O 选好范围，打开“导演工具箱”扩展点“发送音频”，直接在插件中核对当前项目与路径，选择自动创建或手动选择／新建文件夹，不必先来这里建工程。如果从本页开始，请使用空白字幕工程。自动导出只操作共享窗口，不修改剪辑、不上传听悟；失败可按同一任务手动继续。自动范围捕获仅支持整数 NDF 帧率，其他项目请手动接收并核对时间。</p>
 <div class="toolbar">${btn('audio-auto','从 FCP 发送音频',!!active||s.audioUploadBusy||!!p.audioAsset)}${btn('audio-manual','准备手动导出接收',!!active||s.audioUploadBusy||!!p.audioAsset)}</div>${launch}
 ${j?`<p role="status" class="caption audio-task-status">${e(taskStatus)}</p><div id="audio-export-progress">${progressMarkup(audioExportProgressInfo(j))}</div>
 <label>本次专属保存完整路径<input id="audio-export-path" readonly value="${e(j.exportPath)}"></label>
 <label>手动导出时的目录（⌘⇧G 粘贴）<input id="audio-export-directory" readonly value="${e(j.directory)}"></label>
 <div class="toolbar">${btn('audio-copy-path','复制导出目录')}${j.state==='manual'&&!j.probe?.bytes?btn('audio-retry','重新自动导出'):''}${active?btn('audio-fallback','切换手动并核对范围')+btn('audio-check','检查并接收本次音频',s.audioJobChecking)+btn('audio-cancel','取消接收（不删文件）'):''}</div>
 <p class="caption">${j.binding?`来源：${e(j.binding.sourceName)}；选区起点：${subtitleClock(j.binding.rangeStart)}；时长：${subtitleClock(j.binding.duration)}；${e(j.binding.fps)}p`:'尚未绑定范围，手动导出前请先核对。'} 文件名必须为“${e(j.exportPath?.split('/').at(-1)||'本次音频.mp3')}”。只接收上述任务文件，不扫描下载目录、不猜最新文件。刷新页面可继续本次任务。</p>`:''}
 ${p.audioBinding?`<p class="caption">音轨与 FCP 范围已绑定：${e(p.audioBinding.sourceName)} · 起点 ${subtitleClock(p.rangeStart)}。更换范围请新建工程；原字幕不会被套到新声音。</p>`:''}</section>`;
}
function rememberAudioJob(){try{if(s.audioJob)localStorage.setItem('director-audio-job:'+s.audioJob.projectId,JSON.stringify(s.audioJob));}catch{}}
async function confirmAudioBinding(){
 return new Promise(resolve=>{const p=s.project,d=document.createElement('dialog');d.className='subtitle-dialog';d.innerHTML=`<form><h2>核对手动导出范围</h2><p>以下时间以当前 FCP 项目为准。选区起点是距项目开头的位置，不是音频第一句开口位置。导出时保留范围内静音和原时间顺序。</p><label>FCP 项目完整名称<input name="sourceName" required value="${e(p.sourceName)}"></label><label>选区起点距项目开头（秒或时:分:秒.毫秒）<input name="rangeStart" required value="${subtitleClock(p.rangeStart)}"></label><label>项目起始显示时间码（时:分:秒.毫秒）<input name="tcStart" required value="${subtitleClock(p.tcStart)}"></label><label>选区时长（秒或时:分:秒.毫秒）<input name="duration" required value="${subtitleClock(p.duration)}"></label><label>帧率<select name="fps">${Object.keys(SUBTITLE_RATES).map(f=>`<option ${f===p.fps?'selected':''}>${f}</option>`).join('')}</select></label><div class="toolbar"><button type="button" data-cancel>取消</button><button type="submit">确认范围并准备接收</button></div></form>`;const done=v=>{d.close();d.remove();resolve(v);};d.querySelector('[data-cancel]').onclick=()=>done(null);d.addEventListener('cancel',ev=>{ev.preventDefault();done(null);});d.querySelector('form').onsubmit=ev=>{ev.preventDefault();try{const data=Object.fromEntries(new FormData(ev.target));for(const k of ['rangeStart','tcStart','duration'])data[k]=subtitleTime(data[k]);if(!data.duration)throw Error('请填写大于零的选区时长');done({...data,confirmed:true});}catch(error){report(error);}};document.body.append(d);d.showModal();});
}
async function prepareAudioJob(mode){
 if(s.frameJob||s.handoffJob||s.audioUploadBusy)throw Error('请先完成当前交接');
 if(s.project.cues.length||s.project.audioAsset)throw Error('请先新建空白字幕工程接收音频；保留已有字幕工程');
 const binding=mode==='manual'?await confirmAudioBinding():null;if(mode==='manual'&&!binding)return;
 await save();const job=await api('/audio-jobs',{projectId:s.project.id,baseRevision:s.project.revision,mode,binding});s.audioJob=job;rememberAudioJob();render();
 if(mode==='auto'){const native=window.webkit?.messageHandlers?.subtitleAudioExport;if(native)native.postMessage(job);}
}
async function restoreAudioJob(){const id=s.project?.id;if(!id)return;const job=await api('/projects/'+id+'/audio-job');if(s.project?.id!==id)return;s.audioJob=job;rememberAudioJob();const node=root.querySelector('#audio-intake');if(node)node.outerHTML=audioIntakePanel(s.project);}
async function checkAudioJob(){
 const j=s.audioJob;if(!j||j.projectId!==s.project?.id||s.audioJobChecking||['ready','cancelled'].includes(j.state))return;
 s.audioJobChecking=true;try{const result=await api('/audio-jobs/'+j.id,{action:'check',token:j.token,projectId:j.projectId});if(s.project?.id!==j.projectId||s.audioJob?.id!==j.id||s.audioJob.state==='cancelled')return;s.audioJob={...j,...result,token:j.token};rememberAudioJob();
 if(result.state==='ready'){if(s.dirty){s.status='音频已保存；当前有未保存输入，请先下载备份再重新打开工程';status();}else{const loaded=await api('/projects/'+j.projectId),list=await api('/projects');if(s.project?.id!==j.projectId||s.audioJob?.id!==j.id||s.dirty)return;resetAudio();s.project=loaded;s.projects=list.projects;s.workspaces=list.workspaces||[];reconnectSavedAudio(s.project);s.status='音频已自动接收，下一步可确认提交听悟';render();}}else{const n=root.querySelector('#audio-intake');if(n){if(result.state!==j.state||JSON.stringify(result.binding)!==JSON.stringify(j.binding))n.outerHTML=audioIntakePanel(s.project);else if(result.message)n.querySelector('.audio-task-status').textContent=[result.error,result.message].filter(Boolean).join('；');}root.querySelector('[data-action="audio-check"]')?.removeAttribute('disabled');}
 }catch(error){if(s.project?.id!==j.projectId||s.audioJob?.id!==j.id||s.audioJob.state==='cancelled')return;s.audioJob.message=error.message;const n=root.querySelector('#audio-intake [role="status"]');if(n)n.textContent=error.message;}finally{s.audioJobChecking=false;}
}
async function refreshRelay(){const id=s.project?.id;if(!id)return;const result=await api(`/relay/status?projectId=${id}`);if(s.project?.id!==id)return;s.relay=result;s.relayProject=id;const node=root.querySelector('#tingwu-relay');if(node)node.outerHTML=relayPanel(s.project);relayIdleStatus();}
function audioBase64(bytes){let binary='';for(let n=0;n<bytes.length;n+=8192)binary+=String.fromCharCode(...bytes.subarray(n,n+8192));return btoa(binary);}
async function persistAudio(){
 if(!s.audioFile||s.audioUploadBusy)throw Error('请先选择本次纯音频');root.querySelector('audio')?.pause();await save();const id=s.project.id,sequence=s.sequence,file=s.audioFile;s.audioUploadBusy=true;render();
 s.audioSaveProgress={projectId:id,startedAt:Date.now(),total:file.size,completed:0,unit:'字节',label:'正在把音频保存到本机工程',state:'running',note:'按实际已接收字节计算；尚未上传听悟。'};relayIdleStatus();
 try{const session=await api('/audio-uploads',{projectId:id,baseRevision:s.project.revision,bytes:file.size});for(let offset=0;offset<file.size;){if(s.project?.id!==id||sequence!==s.sequence)throw Error('接收期间项目有修改，未替换保存的音轨，请重新保存音频');const bytes=new Uint8Array(await file.slice(offset,offset+393216).arrayBuffer());const r=await api(`/audio-uploads/${session.id}`,{token:session.token,action:'chunk',offset,base64:audioBase64(bytes)});offset=r.offset;s.audioSaveProgress.completed=offset;s.audioSaveProgress.label=offset===file.size?'音频字节已传完，正在校验并保存':'正在把音频保存到本机工程';relayIdleStatus();s.status=`本机音频接收 ${Math.round(offset/file.size*100)}%，没有上传到听悟`;status();}
 const {audio}=await api(`/audio-uploads/${session.id}`,{token:session.token,action:'finish'});if(s.project?.id!==id||sequence!==s.sequence)throw Error('项目已变化，暂存音频保留，未替换项目');undoPoint();s.project.audioAsset=audio;s.project.duration=audio.duration;changed();await save();s.audioDuration=audio.duration;void loadSavedWaveform();s.status='音轨已保存在本项目字幕目录；尚未上传听悟。';
 s.audioSaveProgress={...s.audioSaveProgress,state:'completed',label:'本机音轨保存完成；下一步可提交听悟',finishedAt:Date.now()};
 }catch(error){s.audioSaveProgress={...s.audioSaveProgress,state:'failed',label:'本机音轨保存未完成',error:error.message,finishedAt:Date.now()};throw error;}finally{s.audioUploadBusy=false;render();}
}
async function importRelay(id){
 root.querySelector('audio')?.pause();await save();const p=s.project,sequence=s.sequence,{job,document:d}=await api(`/relay/jobs/${id}/result`);
 if(job.projectId!==p.id||job.audio.id!==p.audioAsset?.id||job.rangeStart!==p.rangeStart||job.tcStart!==p.tcStart||job.fps!==p.fps||job.sourceName!==p.sourceName)throw Error('当前音轨或 FCP 来源/范围已改变，未自动套用旧结果；请核对后通过手动入口导入');
 normalizeSubtitleProject({...p,cues:d.cues});if(!await ask(`本次听悟结果共 ${d.cues.length} 句，音频为“${job.audioName}”。确认替换当前字幕列表？现有版本保留；尚不会发送 FCP。`))return;
 if(s.project?.id!==p.id||s.sequence!==sequence)throw Error('确认期间项目已变化，请重试');undoPoint();p.documents||={};p.documents.recognition={name:d.name,text:d.text,kind:d.kind,file:d.file};p.cues=d.cues;p.recognitionCues=d.cues.map(({start,end,text,original})=>({start,end,text,original}));if(p.documents.narration)delete p.documents.narration.alignment;s.selected=null;changed();await save();await api(`/relay/jobs/${id}`,{action:'consumed'});await refreshRelay();s.status=`已确认导入 ${d.cues.length} 句；可试听、拆句和设置样式，再单独发送 FCP。`;render();
}
async function importDocument(file,kind){
 if(!file)return;if(s.documentBusy)throw Error('正在读取文档，请稍候');if(file.size>600000)throw Error('文件超过 600 KB，请另存为较小的 TXT / SRT');
 const id=s.project.id,sequence=s.sequence;root.querySelector('audio')?.pause();s.documentBusy=true;
 s.documentProgress={projectId:id,kind,total:4,completed:0,label:'正在读取本地文档',startedAt:Date.now(),state:'running'};render();
 try{await save();const bytes=new Uint8Array(await file.arrayBuffer());documentStep(kind,1,'本地文件已读取，正在解析文档');let binary='';for(let n=0;n<bytes.length;n+=8192)binary+=String.fromCharCode(...bytes.subarray(n,n+8192));const base64=btoa(binary),document=await api('/documents/read',{name:file.name,base64});documentStep(kind,2,'文档解析完成，准备存档');
  if(s.project?.id!==id||s.sequence!==sequence)throw Error('读取期间项目已变化，未导入旧文档');
  if(kind==='recognition'&&document.cues){normalizeSubtitleProject({...s.project,cues:document.cues});if(s.project.cues.length){documentStep(kind,2,'文档已解析，等待你确认替换','waiting');if(!await ask(`“${document.name}”有 ${document.cues.length} 句带时间字幕，将替换当前列表；先保存现有版本，可撤销。继续？`))return;}}
  if(kind==='narration'&&s.project.documents?.narration){documentStep(kind,2,'文稿已解析，等待你确认替换','waiting');if(!await ask('替换已保存的旁白文稿和匹配草稿？旧版本会保留。'))return;}
  documentStep(kind,2,'正在保存文稿原件');
  if(s.project?.id!==id||s.sequence!==sequence)throw Error('项目已变化，请重新导入');await save();const stored=await api(`/projects/${id}/documents`,{name:file.name,base64,baseRevision:s.project.revision});document.file=stored.file;
  documentStep(kind,3,'原件已存档，正在保存字幕工程');if(s.project?.id!==id||s.sequence!==sequence)throw Error('存档期间项目已变化，原件已保留，请重新导入');undoPoint();s.project.documents||={};
  s.project.documents[kind]={name:document.name,file:document.file,text:kind==='narration'&&document.cues?document.cues.map(c=>c.text).join('\n'):document.text,kind:document.kind};
  if(kind==='recognition'&&document.cues){s.project.cues=document.cues;s.project.recognitionCues=document.cues.map(({start,end,text,original})=>({start,end,text,original}));if(s.project.documents.narration)delete s.project.documents.narration.alignment;s.selected=null;}
  changed();await save();documentStep(kind,4,'文稿已保存，可以继续对照校对','completed');s.status=kind==='recognition'?(document.cues?`已导入 ${document.cues.length} 条识别字幕，原稿及时间锚点已保存。`:'已保存识别原稿；文件无时间码，请用于旁白匹配或试听定位，不会伪造字幕时间。'):'旁白文稿已保存。请加载同一份音频，再分段匹配识别时间。';
 }catch(error){documentStep(kind,s.documentProgress.completed,'文稿导入未完成','failed',error.message);throw error;}
 finally{if(!['completed','failed'].includes(s.documentProgress.state))documentStep(kind,s.documentProgress.completed,'已取消导入，原文稿保留','waiting');s.documentBusy=false;render();}
}
function applyCueTime(node) {
  const c=s.project.cues.find(c=>c.id===node.closest('[data-cue]').dataset.cue),key=node.dataset.cueField,value=subtitleTime(node.value),next={...c,[key]:value};
  if(next.end<=next.start)throw new Error('结束时间必须晚于开始时间');
  if(s.project.duration&&next.end>s.project.duration+.002)throw new Error('时间超出音频时长');
  node.removeAttribute('aria-invalid');
  if(c[key]!==value){undoPoint();c[key]=value;changed();}
}
function applySetting(node) {
  if(node.dataset.style){root.querySelector('audio')?.pause();s.playbackLinked=false;}
  const p=s.project,next=structuredClone(p),key=node.dataset.project||node.dataset.style;
  let value=node.value;
  if(['strokeEnabled','shadowEnabled'].includes(key))value=node.checked;
  else if(['rangeStart','tcStart','duration'].includes(key))value=subtitleTime(value);
  else if(['width','height','fontSize','strokeWidth','positionX','positionY','kerning','lineSpacing','opacity','textOpacity','shadowOpacity','shadowX','shadowY','shadowBlur','textBlur'].includes(key))value=Number(value);
  if(node.dataset.style&&['positionX','positionY'].includes(key))moveSubtitle({[key]:value},next);
  else if(node.dataset.style)editingStyle(next)[key]=value;else next[key]=value;
  if(key==='strokeEnabled'&&value&&editingStyle(next).strokeWidth===0)editingStyle(next).strokeWidth=2;
  if(key==='font'){const family=s.fonts.find(f=>f.family===value);if(family?.faces.length)editingStyle(next).face=family.faces.find(f=>f.name==='Regular')?.name||family.faces[0].name;}
  normalizeSubtitleProject(next);node.removeAttribute('aria-invalid');
  if(JSON.stringify(next)===JSON.stringify(p))return;
  undoPoint();s.project=next;
  if(['rangeStart','tcStart','fps','sourceName'].includes(key)){s.confirmed=false;const confirmed=root.querySelector('#source-confirmed');if(confirmed)confirmed.checked=false;}
  changed();preview();updatePositionSummary();
}
let lastSavedAt = Date.now();
function changed() {
  s.fcpProof=null;
  s.dirty = true; s.sequence++; s.error = ''; s.status = '有修改，等待自动保存…';
  stash(); clearTimeout(s.saveTimer); s.saveTimer = setTimeout(() => save().catch(report), Math.max(3000, 30000 - (Date.now() - lastSavedAt))); status();
}
async function save() {
  clearTimeout(s.saveTimer);
  if (!s.project || !s.dirty) return s.project;
  if (s.busy) throw new Error('正在保存，请稍候再操作');
  if (s.conflict) throw new Error('保存冲突，请先下载当前输入备份，再重新打开项目核对');
  if (document.querySelector('[aria-invalid="true"]')) throw new Error('请先修正标红的时间，再保存');
  const data = normalizeSubtitleProject(s.project), seq = s.sequence, id = s.project.id;
  let orderChanged = false;
  s.busy = true; s.error = ''; s.status = '正在保存新版本…'; status();
  try {
    const saved = await api(`/projects/${id}`, {project: data, baseRevision: s.project.revision});
    lastSavedAt = Date.now();
    s.project.revision = saved.revision;
    s.dirty = seq !== s.sequence;
    if (!s.dirty) {
      orderChanged = s.project.cues.some((cue, index) => cue.id !== saved.cues[index]?.id);
      s.project.cues = saved.cues;
      try {localStorage.removeItem(draftKey(id));} catch { /* 本机恢复功能不影响正式保存 */ }
      s.status = `已保存 V${saved.revision} · ${new Date().toLocaleTimeString('zh-CN')}`;
    } else {stash(); s.status = '上一批修改已保存，正在等待保存新输入…';}
    s.projects = (await api('/projects')).projects;
    const list = root.querySelector('.project-list'); if (list) list.innerHTML = projectButtons();
    const version = document.querySelector('#subtitle-version'); if (version) version.textContent = `V${saved.revision}`;
    return saved;
  } catch (error) {if (/另一个窗口/.test(error.message)) s.conflict = true; throw error;}
  finally {s.busy = false; if (orderChanged) render(); else status(); if (s.dirty && !s.conflict && seq !== s.sequence) s.saveTimer = setTimeout(() => save().catch(report), 800);}
}
function defaultProject(name) {return {name, fps: '25', titleTemplate:'fade', fadeMode:'group', rangeStart: 0, tcStart: 0, duration: 0, width: 1920, height: 1080, sourceName: '', sourceNote: '', audioName: '', mode: 'original', style: {font: 'PingFang SC', face: 'Regular', fontSize: 48, color: '#ffffff', strokeColor: '#000000', strokeWidth: 2, positionY: -40}, cues: []};}
async function leave() {
  if(s.audioUploadBusy)throw Error('请等待本机音轨保存完成');
  if (s.busy) throw new Error('请等待当前保存完成');
  if (s.dirty) await save();
  resetAudio(); s.undo = []; s.redo = []; s.confirmed = false; s.conflict = false; s.selected = null;
}
async function returnToToolbox(){
  if(s.frameJob||s.handoffJob||s.documentBusy||s.aiBusy||s.compareBusy)throw Error('请先完成当前交接或处理，再返回导演工具箱');
  await leave();
  if(s.dirty)throw Error('仍有新输入未保存，请稍候再返回');
  if(window.parent!==window)window.parent.postMessage({type:'director-subtitle-home'},window.location.origin);
  else window.location.assign('/?view=toolbox');
}
function reconnectSavedAudio(p){if(p?.audioAsset){s.audioURL=`/api/subtitles/projects/${p.id}/audio`;s.audioDuration=p.audioAsset.duration;void loadSavedWaveform();}}
function updateWaveView(){
  const label=root.querySelector('#wave-status');if(label)label.textContent=[s.project?.audioName,s.waveStatus].filter(Boolean).join(' · ');
  const retry=root.querySelector('[data-action="wave-retry"]');if(retry)retry.hidden=!s.waveError;
  drawWave();
}
async function loadSavedWaveform(){
  const id=s.project?.id,asset=s.project?.audioAsset?.id,token=s.audioToken;
  if(!asset)return;
  const requestId=(s.waveRequest||0)+1;s.waveRequest=requestId;s.waveError=false;s.peaks=[];s.waveStatus='正在读取本机音频波形，可先播放…';updateWaveView();
  const current=()=>id===s.project?.id&&asset===s.project?.audioAsset?.id&&token===s.audioToken&&requestId===s.waveRequest;
  try{
    const result=await api(`/projects/${id}/waveform`);
    if(!current())return;
    if(result.assetId!==asset||!Array.isArray(result.peaks)||!result.peaks.length||result.peaks.length>2400||result.peaks.some(v=>!Number.isFinite(v)||v<0||v>1)||!Number.isFinite(result.duration)||Math.abs(result.duration-s.audioDuration)>.1)throw Error('波形与当前音轨不一致');
    s.peaks=result.peaks;s.waveStatus=result.silent?'本机波形已生成：此音轨为静音。':'真实音频波形 · 点击定位，左右方向键微调 1 秒';
  }catch(error){if(current()){s.waveError=true;s.waveStatus=`波形暂不可用：${error.message}；可重试，不影响播放。`;}}
  finally{if(current())updateWaveView();}
}
function syncProjectWorkspace(){const folder=s.projects.find(p=>p.id===s.project?.id)?.folder;s.workspace=s.workspaces.find(w=>folder===`${w}/字幕/工程/字幕工程`)||'';}
async function open(id) {await leave(); s.project = await api(`/projects/${id}`);s.cueSearch='';s.speechFilter='all';syncProjectWorkspace();reconnectSavedAudio(s.project);s.status = `已打开 V${s.project.revision}；${s.project.audioAsset?'已连接保存的音轨':'请选择本机对照音频'}`; s.error = ''; render();await restoreAudioJob();await refreshRelay();}
function render() {
  const oldAudio = root.querySelector('audio'); s.resumeAudio=!!oldAudio&&!oldAudio.paused&&oldAudio.getAttribute('src')===s.audioURL;
  if (oldAudio) {if (oldAudio.getAttribute('src') === s.audioURL) s.audioTime = oldAudio.currentTime; oldAudio.pause();}
  const p = s.project;
  if(p){const u=new URL(location.href);u.searchParams.set('project',p.id);history.replaceState(null,'',u);}
  root.setAttribute('aria-busy', 'false');
  root.innerHTML = `<header class="header"><div><div class="eyebrow">FINAL CUT SUBTITLE STUDIO</div><h1>Final Cut 字幕工作台</h1><p class="muted">校对字幕，保留原声与时间，让每句话独立可编辑。</p></div><span class="badge">开发预览 · 本机编辑与标题导出</span></header>
    <div class="notice"><strong>本轮验证：</strong>FCP 新任务直接导出 MP3，专属目录接收与范围绑定，失败可手动接续；旧 WAV 工程兼容。听悟独立扩展已完成采访上传、识别、SRT 自动取回与确认导入；音频播放可逐句跟随。<br><span class="muted">首次指定影片文件夹后自动建字幕子目录；听悟每次上传前确认。自动范围捕获仅支持整数 NDF 帧率，网页与 FCP 界面变化可能需手动接续。纯采访直接校对；有旁白稿可对照并分别设置旁白／对白样式。云端辅助需自行配置 API，仅给建议。</span></div>
    <div id="subtitle-status" class="status" role="status" aria-live="polite"></div>
    <div class="workspace"><aside><section class="card"><h2>字幕项目</h2><form id="new-project-form"><label>新项目名称<input name="name" maxlength="100" required placeholder="例如：客户采访第一版"></label><button class="primary" type="submit">新建字幕项目</button></form><div class="toolbar">${btn('example', '体验三句演示')}${btn('refresh', '刷新列表')}</div><div class="project-list">${s.projects.map(x => `<button type="button" data-action="open" data-id="${e(x.id)}" class="${p?.id === x.id ? 'active' : ''}"><strong>${e(x.name)}</strong><small>${x.cueCount} 句 · V${x.revision}</small></button>`).join('') || '<p class="muted">还没有字幕项目。</p>'}</div></section><section class="card"><h2>开发中的云端能力</h2><p class="muted">识别：通义听悟网页<br>文字模型：DeepSeek / 豆包 / 自定义</p><p class="caption">暂不接收密钥。正式接入会使用 Mac 钥匙串，启用前确认外发内容和费用。</p></section></aside>
    <section>${p ? editor(p) : '<div class="card empty"><h2>先建立一个字幕项目</h2><p class="muted">可以导入听悟已导出的 SRT，或先体验虚构的三句演示。原来的素材和 FCP 工程都不会改变。</p></div>'}</section></div>`;
  root.querySelector('aside').insertAdjacentHTML('afterbegin',`<section class="card"><h2>项目文件夹</h2><label>影片项目文件夹<input id="workspace-folder" value="${e(s.workspace)}" placeholder="选择影片文件夹，或填写完整路径"></label><div class="toolbar">${btn('workspace','选择项目文件夹')}${btn('workspace-reveal','在 Finder 中打开',!s.workspace)}</div><details><summary>手动登记路径</summary><p class="caption">浏览器版或无法使用选择窗口时，填写上方完整路径后登记。</p>${btn('workspace-register','登记填写的路径')}</details><label>新工程保存到<select id="workspace-target"><option value="">标准应用数据目录</option>${s.workspaces.map(folder=>`<option value="${e(folder)}" ${folder===s.workspace?'selected':''}>${e(folder)}</option>`).join('')}</select></label><p class="caption">选定后自动建立“字幕”子目录，不搬动原片，不写入 .fcpbundle 内部。从 FCP 首次发送音频可直接选择目录，无需先在这里新建工程。${p?`当前工程目录：${e(s.projects.find(x=>x.id===p.id)?.folder||'未登记')}`:''}</p></section>`);
  root.querySelector('#workspace-target').closest('label').insertAdjacentHTML('afterend',`<details><summary>目录历史 · 管理记录</summary><p class="caption">仅移除本工具中的目录记录，文件全部保留；重新登记同一目录可找回字幕工程。</p>${s.workspaces.map(folder=>`<div class="history-row"><span>${e(folder)}</span><button type="button" data-action="workspace-forget" data-folder="${e(folder)}">移除记录</button></div>`).join('')||'<p class="caption">暂无目录记录</p>'}</details>`);
  root.querySelector('aside').lastElementChild.remove();
  const list=root.querySelector('.project-list');list.innerHTML=projectButtons();list.insertAdjacentHTML('beforebegin',`<label>搜索字幕项目<input id="project-search" type="search" value="${e(s.projectSearch)}" placeholder="项目名称"></label><label>项目分类<select id="project-filter">${[['active','正在进行'],['archived','已归档'],['trashed','回收站']].map(([value,label])=>`<option value="${value}" ${s.projectFilter===value?'selected':''}>${label}</option>`).join('')}</select></label><p class="caption">删除进入本工具回收站，可恢复，不释放磁盘空间；不会删除原片、FCP 工程或时间线字幕。</p>`);
  root.querySelector('aside').insertAdjacentHTML('beforeend',cloudSettings());
  if(p){if(s.audioJob?.projectId!==p.id){try{s.audioJob=JSON.parse(localStorage.getItem('director-audio-job:'+p.id)||'null');}catch{s.audioJob=null;}}root.querySelector('.workspace>section').insertAdjacentHTML('afterbegin',audioIntakePanel(p)+documentPanel(p));}
  if(p){const sections=root.querySelectorAll('#document-intake .document-grid>section');sections[0]?.insertAdjacentHTML('beforeend',localProgressPanel('recognition'));sections[1]?.insertAdjacentHTML('beforeend',localProgressPanel('narration')+localProgressPanel('comparison')+cloudProgressPanel('comparison')+(!p.documents?.narration&&!s.documentBusy?'<p class="caption">文稿导入尚未开始；选择旁白文档后显示读取、解析、存档、保存的百分比。只有采访、没有旁白稿时可跳过本区。</p>':''));for(const b of root.querySelectorAll('[data-action="compare-local"],[data-action="compare-ai"],[data-action="match-narration"]'))if(s.documentBusy||s.compareBusy||s.aiBusy)b.disabled=true;}
  const recoveries=recoveryEntries().filter(d=>!s.project||d.key!==draftKey(s.project.id));
  if(recoveries.length)root.querySelector('.project-list')?.insertAdjacentHTML('afterend',`<details><summary>发现 ${recoveries.length} 份未保存输入</summary><p class="caption">可能来自其他窗口或中断的编辑。恢复不会覆盖正式版本；保存时仍会检查版本冲突。</p><div class="project-list">${recoveries.map(d=>`<button type="button" data-action="recover" data-key="${e(d.key)}">恢复 ${e(d.project.name)}<small>基于 V${d.savedRevision} · ${e(d.updatedAt||'')}</small></button>`).join('')}</div></details>`);
  for(const [id,label,saved,accept] of [
    ['recognition-document','选择识别文档',p?.documents?.recognition,'.srt,.vtt,.txt,.docx'],
    ['narration-document','选择旁白文稿',p?.documents?.narration,'.txt,.docx,.srt,.vtt']]){
    const input=root.querySelector('#'+id),labelNode=input?.closest('label');
    if(labelNode){const note=labelNode.nextElementSibling;if(note?.matches('p.caption'))note.remove();labelNode.outerHTML=fileIntake(id,label,saved,accept,s.documentBusy);}
  }
  const audioInput=root.querySelector('#audio-file');if(audioInput)audioInput.outerHTML=fileIntake('audio-file','选择本机对照音频',p.audioAsset?{name:p.audioName,file:true}:s.audioFile?{name:s.audioFile.name,transient:true}:null,'audio/*,.wav,.mp3,.m4a,.aac,.aiff,.aif,.flac',s.audioUploadBusy);
  const referenceInput=root.querySelector('#reference-file');if(referenceInput)referenceInput.outerHTML=fileIntake('reference-file','选择参考画面',p.referenceFrame,'image/png,image/jpeg');
  root.querySelector('.project-line')?.insertAdjacentHTML('afterend',cloudProgressPanel());
  const picture=root.querySelector('#picture-preview');
  const audioCard=root.querySelector('#reference-audio')?.closest('section');
  const cueTable=root.querySelector('.table-wrap table');
  if(cueTable){
    const first=cueTable.querySelector('thead tr th');first.textContent='序号';first.insertAdjacentHTML('afterend','<th class="speech-type-heading">字幕类型（可手选）</th>');
    for(const row of cueTable.querySelectorAll('tr[data-cue]')){
      const select=row.querySelector('[data-speech-role]'),cue=p.cues.find(c=>c.id===row.dataset.cue),role=subtitleSpeechRole(p,cue);
      const cell=document.createElement('td');cell.className='speech-type-cell';cell.innerHTML=`<span class="speech-tag" data-role="${role}">${speechLabels[role]}</span>`;cell.append(select);row.children[0].after(cell);
    }
    const empty=cueTable.querySelector('td.empty');if(empty)empty.colSpan=6;
  }
  if(audioCard){
    root.querySelector('#document-intake')?.insertAdjacentHTML('beforebegin',relayPanel(p));
    relayIdleStatus();
    audioCard.id='audio-section';audioCard.insertAdjacentHTML('afterbegin',`<div class="toolbar">${btn('play-continuous','连续播放',!s.audioURL)}${btn('pause-audio','暂停',!s.audioURL)}<label class="check"><input id="follow-audio" type="checkbox" ${s.followAudio?'checked':''}>跟随播放滚动到当前句</label></div><p id="playback-status" class="caption" role="status" aria-live="off"></p>`);
    const table=root.querySelector('.table-wrap'),editorCard=table?.closest('.card');
    if(table&&editorCard){
      const review=document.createElement('section');review.className='card';review.id='subtitle-review-section';
      review.innerHTML='<h2>逐句试听与字幕校对</h2><p id="subtitle-key-help" class="keyboard-help"><strong>Enter：拆成两条字幕</strong> — 先把音频停在这句话内部，再将文字光标放到要拆开的地方。<br><strong>Shift + Enter / Shift + Command + Enter：同条换行</strong> — 只改变排版，不新增时间码。中文输入法选字时的回车不拆句。</p>'+speechReviewTools(p)+'<p id="cue-filter-status" class="caption" role="status"></p>';
      editorCard.after(review);review.append(audioCard,table);
      const warnings=root.querySelector('#subtitle-warnings');if(warnings)review.append(warnings);
    }
  }
  if(picture){
    root.querySelector('#style-section').insertAdjacentHTML('afterend',timingPanel(p));
    const timing=root.querySelector('#subtitle-timing'),auto=subtitleDelivery(p).plan;
    timing.insertAdjacentHTML('afterbegin',`<p class="notice">默认输出规则：相邻旁白间隔小于 5 秒自动补齐，交界处硬切；间隔达到 5 秒保留空白。只在整组首尾渐隐。${auto.length?`本次将自动衔接 ${auto.length} 处，原识别锚点保留。`:'请先在逐句列表把旁白标为“旁白”；人物对白不自动连长。'}</p>`);
    timing.querySelectorAll('p.caption')[1].textContent='基础渐隐使用 4K 原生模板，输出仍是一句一个可编辑标题。默认衔接无需另点按钮，预览和回传共用同一规则；高级的“每句分别淡入淡出”仅在你主动选择时使用。';
    timing.querySelectorAll('p.caption')[0].textContent='小于 5 秒的相邻旁白停顿会在最终输出中自动补齐，只延长上一句结尾，不改变下一句起点或识别锚点。下方按钮仅用于把衔接结果显式应用到编辑版本；人物对白、待确认字幕和重叠片段不会被跨越。';
    const ends=new Map(auto.map(r=>[r.id,r.after]));for(const row of root.querySelectorAll('tr[data-cue]'))if(ends.has(row.dataset.cue))row.querySelector('[data-cue-field="end"]').insertAdjacentHTML('afterend',`<small class="caption">输出自动延长至 ${subtitleClock(ends.get(row.dataset.cue))}</small>`);
    picture.insertAdjacentHTML('beforeend','<div class="center-guide vertical" aria-hidden="true"></div><div class="center-guide horizontal" aria-hidden="true"></div>');
    picture.setAttribute('tabindex','0');picture.setAttribute('role','group');picture.setAttribute('aria-label','字幕位置；四个方向键微调，Shift 加速，Home 回到画面中心');
    picture.previousElementSibling.textContent='先确认当前 FCP 项目及播放头，再点击“发送当前帧”。由 FCP 导出包含遮幅、调色和已启用效果的最终画面，不从原素材抽帧。下方文件选择保留作手动接续。';
    const styleSection=root.querySelector('#style-section');
    styleSection.insertAdjacentHTML('afterbegin',`<label>字体与外观编辑对象<select id="style-role"><option value="dialogue" ${s.styleRole==='dialogue'?'selected':''}>对白样式</option><option value="narration" ${s.styleRole==='narration'?'selected':''}>旁白样式</option><option value="base" ${s.styleRole==='base'?'selected':''}>待确认／通用样式</option></select></label><p class="caption">字体、字号等外观按类型分别保存。字幕位置另由下方“位置调整范围”控制，默认全片统一；不会因移动位置覆盖另一类字体。播放／定位时预览当前句实际样式。</p><label>位置调整范围<select id="position-scope"><option value="all" ${s.positionScope==='all'?'selected':''}>全片统一位置（旁白＋对白＋待确认）</option><option value="role" ${s.positionScope==='role'?'selected':''}>仅当前类型的位置</option></select></label><p id="position-summary" class="caption position-summary">${e(positionSummary())}</p><div class="toolbar">${btn('unify-position','将当前位置应用到全部字幕')}${btn('send-frame','发送当前帧',!!s.frameJob,true)}<span class="caption">仅本机接力 · 不上传图片</span></div><p id="frame-status" class="caption" role="status">${e(s.frameStatus||'接收目标：'+p.name)}</p>`);
    const strokeField=root.querySelector('[data-style="strokeWidth"]');
    strokeField.closest('label').insertAdjacentHTML('beforebegin',`<label class="check"><input type="checkbox" data-style="strokeEnabled" ${editingStyle(p).strokeEnabled??editingStyle(p).strokeWidth>0?'checked':''}>启用描边</label>`);
    strokeField.closest('.style-grid').insertAdjacentHTML('afterend','<p id="stroke-status" class="caption"></p>');
    const style=normalizeSubtitleProject({...p,style:editingStyle(p),roleStyles:undefined}).style;
    styleSection.insertAdjacentHTML('beforeend',`<details class="advanced-style"><summary>高级样式：阴影、字距与透明度</summary><div class="style-grid"><label class="check"><input type="checkbox" data-style="shadowEnabled" ${style.shadowEnabled?'checked':''}>启用阴影</label><label>阴影颜色<input type="color" data-style="shadowColor" value="${style.shadowColor}"></label>${[['shadowOpacity','阴影不透明度 %',0,100,1],['shadowX','阴影水平偏移',-100,100,.5],['shadowY','阴影垂直偏移（正值向上）',-100,100,.5],['shadowBlur','阴影柔化',0,100,.5],['kerning','字距（FCP 值）',-20,100,.1],['lineSpacing','行距增量（FCP 值）',-50,200,.5],['opacity','整体不透明度 %',0,100,1],['textOpacity','文字填充不透明度 %',0,100,1]].map(([key,label,min,max,step])=>`<label>${label}<input type="number" data-style="${key}" value="${style[key]}" min="${min}" max="${max}" step="${step}"></label>`).join('')}<label>文字本体模糊<input type="number" value="0" disabled aria-label="文字本体模糊待 FCP 验证"></label></div><p class="caption">阴影柔化和文字本体模糊不同。文字模糊待 FCP 原生参数验证，不提供只能网页预览、无法回传的假开关。这里是快速参考预览，最终以 FCP 实效校验为准。</p></details>`);
    styleSection.insertAdjacentHTML('beforeend',`<section id="fcp-proof"><h3>FCP 实效校验</h3><p class="caption">网页用于快速排版，不承诺与 FCP 像素一致。下方实效图由 FCP 渲染当前样式的字幕副本，可核对字体、遮幅、阴影和位置；更改字幕后需重新生成。自动取帧目前仅支持整数帧率。</p>${btn('fcp-proof','生成 FCP 实效图',!!s.handoffJob)}<div id="fcp-proof-image">${s.fcpProof&&s.fcpProof.baseRevision===p.revision?`<p class="caption">FCP 渲染 · V${p.revision} · ${e(s.fcpProof.timecode)}</p><img alt="Final Cut 实际渲染的字幕与遮幅" style="width:100%" src="${e(s.fcpProof.dataUrl)}">`:''}</div></section>`);
    const blur=styleSection.querySelector('[aria-label="文字本体模糊待 FCP 验证"]');blur.disabled=false;blur.dataset.style='textBlur';blur.value=style.textBlur;blur.min=0;blur.max=100;blur.step=.5;blur.removeAttribute('aria-label');
    styleSection.querySelector('.advanced-style>.caption').textContent='阴影柔化与文字本体模糊分开调整；清晰文字请将文字本体模糊设为 0。基础标题支持已验证的模糊参数，基础渐隐暂不支持文字模糊。字距单位为点；最终用 FCP 实效图核对。';
    for(const label of styleSection.querySelectorAll('.advanced-style label'))if(label.firstChild.textContent==='字距（FCP 值）')label.firstChild.textContent='字距（点）';
    for(const caption of styleSection.querySelectorAll('p.caption'))if(caption.textContent.startsWith('当前为 Basic Title'))caption.textContent=`当前输出：${p.titleTemplate==='fade'?'基础渐隐':'基础标题'}独立可编辑标题；保持原生文字，不转成字幕图片。底色圆角与双语分别设字体仍待模板验证。预览模糊时，可在 FCP 检查“更高质量”和 100% 显示，再看导出成片。`;
    root.querySelector('[data-action="drag"]')?.remove();
    const output=root.querySelector('#export-status');
    const toolbar=output?.previousElementSibling;
    if(toolbar){
      toolbar.insertAdjacentHTML('afterbegin',btn('handoff-titles','发送字幕到当前工程',!!s.handoffJob,true));
      const xmlButton=toolbar.querySelector('[data-action="export-fcpxml"]');
      const advanced=document.createElement('details');advanced.className='advanced-handoff';advanced.innerHTML=`<summary>高级：项目副本与手动 XML</summary><p class="caption">“生成带字幕项目副本”会新建完整工程，包含原剪辑、原效果与原遮幅。不要把整个副本再次拖回原时间线。手动 XML 只含独立字幕和定位空隙，不含视频、遮幅。</p><div class="toolbar">${btn('handoff-copy','生成带字幕项目副本',!!s.handoffJob)}</div>`;
      if(xmlButton)advanced.querySelector('.toolbar').append(xmlButton);
      output.before(advanced);
    }
    const note=root.querySelector('.export-note');if(note)note.textContent='默认只把逐句独立的紫色标题加入来源工程，不带原视频、不新增遮幅、不创建字幕故事情节或复合片段。参考画面里的遮幅只用于对位，无需在这里重做。发送后会重新导出 XML 核验逐句时间与原剪辑；已有工具箱字幕时阻止重复叠加。未净化的字幕也可发送。';
    styleSection.querySelector('.style-grid').insertAdjacentHTML('beforebegin',`<div class="toolbar">${btn('center-position','回到画面中心')}<label class="check"><input id="show-guides" type="checkbox" ${s.hideGuides?'':'checked'}>显示中心辅助线</label><span class="caption">拖动字幕或画面可上下左右移动；靠近横、竖中线分别吸附，按住 Option/Alt 暂不吸附。文字和多行保持居中排版。方向键微调，Shift 加速。</span></div>`);
    // Place picture first: decide framing before editing the subtitle list.
    const editorColumn=root.querySelector('.workspace>section');editorColumn.insertBefore(styleSection,root.querySelector('#document-intake')?.nextSibling||editorColumn.firstElementChild);
    bindPosition(picture);
  }
  const search=root.querySelector('#find-text');if(search)search.value=s.cueSearch;
  applyCueFilters();status(); bindAudio();
}
function bindPosition(picture){
  let pointer=null,offset={x:0,y:0};
  const syncFields=()=>{for(const key of ['positionX','positionY']){const field=root.querySelector(`[data-style="${key}"]`);if(field)field.value=editingStyle()[key]||0;}preview();updatePositionSummary();};
  const move=event=>{const pos=subtitlePosition(event.clientX-offset.x,event.clientY-offset.y,picture.getBoundingClientRect(),{bypassSnap:event.altKey});moveSubtitle(pos);syncFields();};
  picture.addEventListener('pointerdown',event=>{if(event.button!==0)return;root.querySelector('audio')?.pause();s.playbackLinked=false;event.preventDefault();undoPoint();pointer=event.pointerId;const r=picture.getBoundingClientRect();offset={x:event.clientX-(r.left+r.width/2+(editingStyle().positionX||0)*r.height/100),y:event.clientY-(r.top+r.height/2-editingStyle().positionY*r.height/100)};picture.setPointerCapture(pointer);picture.focus();picture.classList.add('positioning');});
  picture.addEventListener('pointermove',event=>{if(pointer===event.pointerId)move(event);});
  const end=event=>{if(pointer!==event.pointerId)return;pointer=null;picture.classList.remove('positioning');changed();preview();};
  picture.addEventListener('pointerup',end);picture.addEventListener('pointercancel',end);
  picture.addEventListener('keydown',event=>{if(!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home'].includes(event.key))return;root.querySelector('audio')?.pause();s.playbackLinked=false;event.preventDefault();undoPoint();const style=editingStyle(),step=event.shiftKey?1:.1,round=n=>Math.round(n*10)/10;if(event.key==='Home')moveSubtitle({positionX:0,positionY:0});else if(['ArrowLeft','ArrowRight'].includes(event.key)){const r=picture.getBoundingClientRect(),limit=Math.min(100,r.width/r.height*50);moveSubtitle({positionX:round(Math.max(-limit,Math.min(limit,(style.positionX||0)+(event.key==='ArrowRight'?step:-step))))});}else moveSubtitle({positionY:round(Math.max(-50,Math.min(50,style.positionY+(event.key==='ArrowUp'?step:-step))))});changed();syncFields();});
}
function editor(p) {
  const faces = s.fonts.find(f => f.family === editingStyle(p).font)?.faces || [{name: editingStyle(p).face}];
  const selected = p.cues.find(c => c.id === s.selected);
  return `<section class="card"><div class="project-line"><h2>${e(p.name)}</h2><span id="subtitle-version" class="badge">V${p.revision}</span>${btn('save', '保存新版本')}${btn('backup', '下载当前输入备份')}</div>
    <details><summary>来源与时间设置 · 首次导出前务必核对</summary><div class="fields">
      <label>来源 FCP 项目名称<input data-project="sourceName" value="${e(p.sourceName)}" maxlength="300"></label>
      <label>选区起点距项目开头<input data-project="rangeStart" value="${subtitleClock(p.rangeStart)}" inputmode="decimal" title="不是音频从哪里开口，而是所选范围在原时间线的位置"></label>
      <label>项目起始显示时间码<input data-project="tcStart" value="${subtitleClock(p.tcStart)}" inputmode="decimal" title="例如项目从 01:00:00 开始，填 01:00:00.000；不是选区起点"></label>
      <label>项目帧率<select data-project="fps">${Object.keys(SUBTITLE_RATES).map(v => `<option ${v === p.fps ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>画面宽度<input data-project="width" type="number" min="100" max="16384" value="${p.width}"></label><label>画面高度<input data-project="height" type="number" min="100" max="16384" value="${p.height}"></label>
      <label>音频总时长<input data-project="duration" value="${subtitleClock(p.duration)}" title="0 表示尚未读取，不会以字幕最后一句代替音频长度"></label>
      <label class="wide">来源备注<input data-project="sourceNote" maxlength="1000" value="${e(p.sourceNote)}" placeholder="记录原项目副本、导出日期等，回传时核对"></label>
    </div><p class="caption">字幕列表时间从所导出音频的 0 秒开始。位置＝选区距项目开头的时间＋字幕相对时间；项目显示时间码单独处理。通过上方 FCP 自动接收的音轨已绑定真实范围；手动文件需核对。识别后不自动检测后续剪辑变更。</p></details>
    <div class="toolbar"><button type="button" data-action="import">导入 SRT</button>${btn('paste-srt', '粘贴 SRT')}<input id="srt-file" class="hidden" type="file" accept=".srt,text/plain" aria-label="导入 SRT 文件">${btn('add', '＋ 新增字幕')}${btn('undo', '撤销', !s.undo.length)}${btn('redo', '重做', !s.redo.length)}${btn('split', '在播放头拆分当前句', !selected)}${btn('merge', '与下一句合并', !selected)}${btn('delete', '删除当前句', !selected)}</div>
    <div class="source-grid"><label>查找原文或译文<input id="find-text" type="search" placeholder="输入关键词筛选，不改变原字幕"></label><label>批量替换为<input id="replace-text" placeholder="只替换当前字幕文字，不动识别原文"></label></div><div class="toolbar">${btn('replace', '预览并替换全部')}${btn('punctuation', '预览去除常见句读标点')}</div><fieldset class="cleanup-options"><legend>采访字幕净化 · 先预览后应用</legend><label class="check"><input id="clean-fillers" type="checkbox" checked>去无意义的嗯、啊、呃</label><label class="check"><input id="clean-repeats" type="checkbox" checked>去口吃重复（保留有意义的强调）</label><label class="check"><input id="clean-punctuation" type="checkbox" checked>去句读标点（保留数字、小数与百分号）</label><div class="toolbar">${btn('clean-local','本地规则预览（不调用模型）')}${btn('clean-ai',s.aiBusy?'云端模型正在处理…':'云端智能净化预览',s.aiBusy)}</div><p class="caption">识别原文永久保留。相邻重复短语的本地规则可能误判，必须审阅；云端只给建议，不自动覆盖。</p></fieldset>
    <div class="table-wrap"><table><thead><tr><th>选择</th><th>开始时间</th><th>结束时间</th><th>字幕文字与识别原文</th><th>译文</th></tr></thead><tbody>${p.cues.map((c, i) => `<tr data-cue="${e(c.id)}" class="${s.selected === c.id ? 'selected' : ''}"><td class="number"><button data-action="select" data-id="${e(c.id)}" aria-label="选择并定位第 ${i + 1} 句" aria-pressed="${s.selected === c.id}">${i + 1}</button><select data-speech-role="${e(c.id)}" aria-label="第 ${i+1} 句类型">${speechOptions(c.speechRole||((p.workflow||'interview')==='interview'?'dialogue':'uncertain'))}</select></td><td class="time"><input data-cue-field="start" value="${subtitleClock(c.start)}" aria-label="第 ${i + 1} 句开始时间"></td><td class="time"><input data-cue-field="end" value="${subtitleClock(c.end)}" aria-label="第 ${i + 1} 句结束时间"></td><td><textarea data-cue-field="text" maxlength="4000" aria-label="第 ${i + 1} 句字幕">${e(c.text)}</textarea><details class="original"><summary>识别原文</summary>${e(c.original)}</details></td><td><textarea data-cue-field="translation" maxlength="4000" aria-label="第 ${i + 1} 句译文">${e(c.translation)}</textarea></td></tr>`).join('') || '<tr><td colspan="5" class="empty">导入 SRT，或新增第一句字幕。</td></tr>'}</tbody></table></div>
    <p id="subtitle-warnings" class="caption">${subtitleWarnings(p).slice(0, 8).map(e).join('；') || `共 ${p.cues.length} 句 · 原文保留在每句下方`}</p></section>
    <section class="card"><h2>音频对照校对</h2><div class="toolbar"><input id="audio-file" type="file" accept="audio/*,.wav,.mp3,.m4a,.aac,.aiff,.aif,.flac" aria-label="选择本机对照音频">${btn('play-cue', '播放当前句', !selected || !s.audioURL)}${btn('clear-audio', '断开对照音频', !s.audioURL)}</div><p id="wave-status" class="caption" role="status">${e(s.audioURL ? p.audioName : '选择本次对照音频。上方“保存音频到字幕工程”可保留音轨，重新打开直接播放；未确认听悟上传前只在本机处理。')} ${e(s.waveStatus)}</p><button type="button" data-action="wave-retry" ${s.waveError?'':'hidden'}>重新读取波形</button><audio id="reference-audio" controls preload="metadata" ${s.audioURL ? `src="${e(s.audioURL)}"` : ''}></audio><canvas id="audio-wave" class="wave" width="1200" height="100" tabindex="0" role="slider" aria-label="真实音频波形，点击定位，左右方向键调整一秒" aria-valuemin="0" aria-valuemax="${s.audioDuration}" aria-valuenow="${s.audioTime}"></canvas><div class="wave-axis caption" aria-hidden="true"><span>00:00:00.000</span><span>${subtitleClock(s.audioDuration/2)}</span><span>${subtitleClock(s.audioDuration)}</span></div></section>
    <section class="card" id="style-section"><h2>画面对位与 Mac 系统字体</h2><div class="toolbar"><input id="reference-file" type="file" accept="image/png,image/jpeg" aria-label="导入 FCP 导出的参考画面">${btn('remove-reference','断开参考画面',!p.referenceFrame)}</div><p class="caption">在 FCP 定位一帧，用“文件 → 共享 → 存储当前帧”导出无字幕的 PNG/JPEG 后选择。只在本机保存；参考图必须与项目宽高比一致，不要选择整个软件界面的截图。静态参考图不是实时 FCP 监看。</p><div class="preview" id="picture-preview" style="aspect-ratio:${p.width}/${p.height}">${p.referenceFrame?`<img alt="FCP 视频参考画面" src="/api/subtitles/projects/${p.id}/reference-frame?v=${e(p.referenceFrame.file)}">`:'<span class="preview-placeholder">先导入视频参考帧，以便核对字幕落位</span>'}<div class="safe-guide" aria-hidden="true"></div><span id="subtitle-preview"></span></div><p id="preview-metrics" class="caption"></p><p class="caption">画面、文字与位置按项目比例缩放；安全框为 90% 参考。FCP 与浏览器的字体渲染可能有细微差异，最终以 FCP 为准。</p><div class="style-grid"><label>搜索系统字体<input id="font-search" type="search" value="${e(s.fontSearch)}" placeholder="例如：兰亭、方正、FZLT"></label><label>Mac 字体<select id="font-select" data-style="font">${fontOptions()}</select></label><label>字形<select data-style="face">${faces.map(f => `<option value="${e(f.name)}" ${f.name === editingStyle(p).face ? 'selected' : ''}>${e(f.displayName||f.name)}</option>`).join('')}</select></label><label>字号<input type="number" data-style="fontSize" min="8" max="400" value="${editingStyle(p).fontSize}"></label><label>文字颜色<input type="color" data-style="color" value="${editingStyle(p).color}"></label><label>描边宽度<input type="number" data-style="strokeWidth" min="0" max="12" step="0.5" value="${editingStyle(p).strokeWidth}"></label><label>描边颜色<input type="color" data-style="strokeColor" value="${editingStyle(p).strokeColor}"></label><label>FCP 水平位置<input type="number" data-style="positionX" min="-100" max="100" step="0.5" value="${editingStyle(p).positionX||0}"></label><label>FCP 垂直位置<input type="number" data-style="positionY" min="-100" max="100" step="0.5" value="${editingStyle(p).positionY}"></label><label>输出内容<select data-project="mode">${[['original','原文'],['translation','仅译文'],['bilingual','原文＋译文']].map(([v,l]) => `<option value="${v}" ${p.mode === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div><div class="toolbar">${btn('fonts', '重新读取系统字体')}</div><p id="font-status" class="caption">${e(s.fontsError || `系统返回 ${s.fonts.length} 个字体家族；中文名和字体内部名称都可搜索。`)}</p><p class="caption">当前为 Basic Title 白色填充＋描边输出；底色、圆角、阴影与双语分别设字体尚待模板验证。</p></section>
    <section class="card"><h2>输出与 Final Cut 交接</h2><label class="check"><input id="source-confirmed" type="checkbox" ${s.confirmed ? 'checked' : ''}><span>我已核对来源项目、选区起点、帧率和起始时间码；识别后原时间线没有影响位置的剪辑变化。</span></label><p class="caption export-note">FCPXML 会新建“字幕副本”项目，保留前导空隙和逐句独立标题，不会自动写入原工程。导入后请在 FCP 核对位置，再将标题交接到项目副本。非零项目时间码当前按 NDF 输出，DF 显示制式后续验证。</p><div class="toolbar">${btn('export-fcpxml', '导出 FCP 独立标题副本', false, true)}${btn('drag', '准备 FCP 原生拖拽')}${btn('export-srt', '导出 SRT（音频相对时间）')}${btn('export-timeline', '导出 SRT（项目显示时间）')}${btn('export-txt', '导出 TXT')}</div><p id="export-status" class="caption" role="status"></p></section>`;
}
function preview() {
  const p = s.project, node = root.querySelector('#subtitle-preview'); if (!p || !node) return;
  const output=subtitleDelivery(p).project;
  const c = s.playbackLinked&&s.audioURL?cueAtTime(output.cues,s.audioTime):p.cues.find(c => c.id === s.selected) || p.cues[0]; const previewStyle=s.playbackLinked?subtitleCueStyle(p,c):editingStyle(p);
  node.textContent = c ? (p.mode === 'translation' ? c.translation : p.mode === 'bilingual' ? `${c.text}\n${c.translation}` : c.text) : s.playbackLinked?'':'字幕样式预览';
  const face=s.fonts.find(f=>f.family===previewStyle.font)?.faces.find(f=>f.name===previewStyle.face);
  const ps=(face?.postscript||previewStyle.font).replace(/["\\\r\n]/g,'');
  let fontRule=document.querySelector('#selected-font-rule');if(!fontRule){fontRule=document.createElement('style');fontRule.id='selected-font-rule';document.head.append(fontRule);}
  fontRule.textContent=`@font-face{font-family:"subtitle-${ps}";src:local("${ps}");font-display:swap;}`;
  node.style.fontFamily = `"subtitle-${ps}","${previewStyle.font.replace(/["\\]/g, '')}", sans-serif`;
  const picture=root.querySelector('#picture-preview');
  picture.style.aspectRatio=`${p.width}/${p.height}`;
  picture.style.width=`min(100%,${48*p.width/p.height}vh)`;
  picture.style.marginInline='auto';
  const rect=picture.getBoundingClientRect(),scale=rect.height/1080;
  node.style.fontSize = `${previewStyle.fontSize*scale}px`; node.style.color = previewStyle.color;
  const advanced=normalizeSubtitleProject({...p,style:previewStyle,roleStyles:undefined}).style;
  node.style.letterSpacing=`${advanced.kerning*scale}px`;
  node.style.filter=advanced.textBlur?`blur(${advanced.textBlur*scale}px)`:'none';
  node.style.lineHeight=`${previewStyle.fontSize*1.2*scale+advanced.lineSpacing*scale}px`;
  node.style.opacity=String(advanced.opacity/100);
  const rgba=(hex,alpha)=>`rgba(${[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)).join(',')},${alpha})`;
  node.style.color=rgba(previewStyle.color,advanced.textOpacity/100);
  node.style.textShadow=advanced.shadowEnabled?`${advanced.shadowX*scale}px ${-advanced.shadowY*scale}px ${advanced.shadowBlur*scale}px ${rgba(advanced.shadowColor,advanced.shadowOpacity/100)}`:'none';
  for(const key of ['shadowColor','shadowOpacity','shadowX','shadowY','shadowBlur']){const field=root.querySelector(`[data-style="${key}"]`);if(field)field.disabled=!advanced.shadowEnabled;}
  node.style.left=`${50+(previewStyle.positionX||0)*p.height/p.width}%`;node.style.top=`${50-previewStyle.positionY}%`;
  picture.classList.toggle('hide-guides',!!s.hideGuides);picture.classList.toggle('at-center-x',Math.abs(previewStyle.positionX||0)<.05);picture.classList.toggle('at-center-y',Math.abs(previewStyle.positionY)<.05);picture.setAttribute('aria-description',`水平 ${previewStyle.positionX||0}，垂直 ${previewStyle.positionY}；四个方向键微调`);
  const outlined=previewStyle.strokeEnabled??previewStyle.strokeWidth>0;
  node.style.webkitTextStroke = `${outlined?previewStyle.strokeWidth*scale:0}px ${previewStyle.strokeColor}`; node.style.paintOrder = 'stroke fill';
  for(const key of ['strokeWidth','strokeColor']){const field=root.querySelector(`[data-style="${key}"]`);if(field)field.disabled=!outlined;}
  const widthField=root.querySelector('[data-style="strokeWidth"]');if(widthField&&document.activeElement!==widthField)widthField.value=previewStyle.strokeWidth;
  root.querySelector('#stroke-status').textContent=outlined?(previewStyle.strokeWidth===0?'描边已启用，但宽度为 0：当前仍无描边。':`描边已启用 · 宽度 ${previewStyle.strokeWidth}`):'无描边：预览和 FCP 导出均关闭描边；宽度和颜色保留，重新启用可继续使用。';
  const provenance=p.referenceFrame?.provenance;
  root.querySelector('#preview-metrics').textContent=`${p.width} × ${p.height} · ${p.fps}p · 字号 ${previewStyle.fontSize} · 颜色 ${previewStyle.color} · 居中排版 / X ${previewStyle.positionX||0} / Y ${previewStyle.positionY} · ${provenance?`当前项目取帧：${provenance.project} · ${provenance.timecode}`:p.referenceFrame?.name||'未载入参考画面'}${provenance?'':' · 旧图或手动导入：请确认是否包含当前项目遮幅'}`;
  const nodeFonts = root.querySelector('#font-status');
  nodeFonts.textContent=s.fontsError||(s.fontsLoaded?`系统返回 ${s.fonts.length} 个字体家族；中文名和字体内部名称都可搜索。`:'正在读取 Mac 系统字体，请稍候；不影响字幕编辑。');
  if (s.fonts.length && !s.fonts.some(f => f.family === previewStyle.font)) nodeFonts.textContent = '该字体不在系统当前可用列表中，请选择已启用字体；不会静默替换导出字体。';
}
let playEnd = null;
let audioAnimation=null;
function updatePlayback(audio,force=false){
  if(!s.project||!s.audioURL)return;
  s.audioTime=audio.currentTime;
  const position=playbackPosition(s.project,s.audioTime),id=position.cue?.id||null,changedCue=id!==s.activeCueId;s.activeCueId=id;
  const label=root.querySelector('#playback-status');if(label)label.textContent=`音频 ${subtitleClock(position.relative)} / 项目 ${subtitleClock(position.projectTime)} · ${position.cue?'正在第 '+(s.project.cues.findIndex(c=>c.id===id)+1)+' 句':'停顿 / 无字幕'} · ${playEnd===null?'连续模式':'单句试听'}`;
  if(changedCue||force){
    for(const row of root.querySelectorAll('[data-narration-id]')){const segment=s.project.documents?.narration?.alignment?.find(r=>r.id===row.dataset.narrationId);row.classList.toggle('playing',!!segment&&segment.start!==null&&segment.end!==null&&s.audioTime>=segment.start&&s.audioTime<segment.end);}
    for(const row of root.querySelectorAll('tr[data-cue]')){row.classList.toggle('playing',row.dataset.cue===id);if(row.dataset.cue===id)row.setAttribute('aria-current','true');else row.removeAttribute('aria-current');}
    const row=[...root.querySelectorAll('tr[data-cue]')].find(row=>row.dataset.cue===id),editing=document.activeElement?.matches('textarea,input,select');
    if(row&&!row.hidden&&s.followAudio&&!editing){const wrap=row.closest('.table-wrap'),a=row.getBoundingClientRect(),b=wrap.getBoundingClientRect();if(a.top<b.top+45||a.bottom>b.bottom)wrap.scrollTop+=a.top-b.top-wrap.clientHeight/2+a.height/2;}
    preview();
  }
  drawWave();
}
function bindAudio() {
  const audio = root.querySelector('audio'); if (!audio) return;
  let restoring=false;
  const resume=s.resumeAudio;s.resumeAudio=false;
  audio.addEventListener('loadedmetadata', () => {if (s.audioTime < audio.duration&&Math.abs(audio.currentTime-s.audioTime)>.001){restoring=true;audio.currentTime = s.audioTime;} updatePlayback(audio,true);if(resume)void audio.play().catch(()=>{s.status='浏览器暂停了恢复播放，请点击连续播放';status();});});
  const tick=()=>{if(!audio.isConnected||audio.paused)return;if(playEnd!==null&&audio.currentTime>=playEnd){audio.pause();playEnd=null;return;}updatePlayback(audio);audioAnimation=requestAnimationFrame(tick);};
  audio.addEventListener('play',()=>{s.listening=true;s.playbackLinked=true;cancelAnimationFrame(audioAnimation);updatePlayback(audio,true);audioAnimation=requestAnimationFrame(tick);});
  audio.addEventListener('pause',()=>{s.listening=false;cancelAnimationFrame(audioAnimation);updatePlayback(audio,true);});
  audio.addEventListener('timeupdate', () => {if(playEnd!==null&&audio.currentTime>=playEnd){audio.pause();playEnd=null;}updatePlayback(audio);});
  audio.addEventListener('seeked',()=>{if(restoring)restoring=false;else s.playbackLinked=true;updatePlayback(audio,true);});
  audio.addEventListener('ended',()=>{playEnd=null;updatePlayback(audio,true);});
  audio.addEventListener('error', () => report('此音频无法播放，请选择浏览器支持的 WAV、MP3 或 M4A 文件'));
  root.querySelector('#audio-wave').addEventListener('click', event => {
    if (!Number.isFinite(audio.duration)) return;
    const rect = event.currentTarget.getBoundingClientRect(); audio.currentTime = Math.max(0, Math.min(audio.duration, (event.clientX - rect.left) / rect.width * audio.duration)); playEnd = null;
  });
  root.querySelector('#audio-wave').addEventListener('keydown', event => {
    if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key) || !Number.isFinite(audio.duration)) return;
    event.preventDefault(); audio.currentTime = event.key === 'Home' ? 0 : event.key === 'End' ? audio.duration : Math.max(0, Math.min(audio.duration, audio.currentTime + (event.key === 'ArrowLeft' ? -1 : 1))); playEnd = null;
  });
  preview(); drawWave();
}
function drawWave() {
  const canvas = root.querySelector('#audio-wave'); if (!canvas) return;
  const ctx = canvas.getContext('2d'); ctx.clearRect(0,0,canvas.width,canvas.height);
  const cue=s.project?.cues.find(c=>c.id===s.activeCueId);
  if(cue&&s.audioDuration){ctx.fillStyle='#83beab33';ctx.fillRect(cue.start/s.audioDuration*canvas.width,0,(cue.end-cue.start)/s.audioDuration*canvas.width,canvas.height);}
  ctx.fillStyle='#83beab55';ctx.fillRect(0,canvas.height/2,canvas.width,1);
  ctx.fillStyle='#4c9d87';
  s.peaks.forEach((v,i) => ctx.fillRect(i / s.peaks.length * canvas.width, 50 - v * 44, Math.max(1,canvas.width / s.peaks.length - .5), Math.max(v?1:0, v * 88)));
  if (s.audioDuration) {const x=Math.max(0,Math.min(canvas.width-2,s.audioTime/s.audioDuration*canvas.width));ctx.fillStyle='#25352b';ctx.fillRect(x-1,0,4,100);ctx.fillStyle='#dafc77';ctx.fillRect(x,0,2,100);}
  canvas.setAttribute('aria-valuemax', String(s.audioDuration)); canvas.setAttribute('aria-valuenow', String(s.audioTime));
  canvas.setAttribute('aria-valuetext',subtitleClock(s.audioTime));
}
function resetAudio() {root.querySelector('audio')?.pause();cancelAnimationFrame(audioAnimation);if (s.audioURL) URL.revokeObjectURL(s.audioURL); s.audioURL = null;s.audioFile=null; s.audioTime = 0; s.audioDuration = 0; s.peaks = []; s.waveStatus = '';s.waveError=false; s.audioToken++;s.activeCueId=null;s.listening=false;s.playbackLinked=false;playEnd = null;}
async function attachAudio(file) {
  if (!file) return;
  if(s.audioUploadBusy)throw Error('请先等音轨保存完成');
  resetAudio(); s.audioURL = URL.createObjectURL(file); const token = s.audioToken, id = s.project.id;
  const metadata = new Audio(s.audioURL);
  await new Promise((resolve, reject) => {metadata.onloadedmetadata = resolve; metadata.onerror = () => reject(new Error('无法读取这份音频'));});
  if (token !== s.audioToken || id !== s.project?.id) return;
  if (!Number.isFinite(metadata.duration) || metadata.duration <= 0 || metadata.duration > 604800) throw new Error('音频时长无效');
  if (s.project.cues.some(c => c.end > metadata.duration + .1)) {resetAudio(); throw new Error('字幕时间超出这份音频，请核对是否选择了对应录音；未改写项目时长');}
  undoPoint();delete s.project.audioAsset;delete s.project.audioBinding;s.audioFile=file; s.project.audioName = file.name; s.project.duration = metadata.duration; s.audioDuration = metadata.duration; changed();
  s.waveStatus = '正在生成本机波形…'; render();
  // Bound browser decoding: compressed long files can expand to gigabytes.
  if (file.size > 32 * 1024 * 1024 || metadata.duration > 600) {s.waveStatus = '长音频可先播放；点击上方“保存音频到字幕工程”后自动生成完整波形，避免浏览器解码占用大量内存。'; render(); return;}
  const context = new AudioContext();
  try {
    const decoded = await context.decodeAudioData(await file.arrayBuffer());
    if (token !== s.audioToken || id !== s.project?.id || s.project.audioAsset) return;
    const channels=Array.from({length:decoded.numberOfChannels},(_,i)=>decoded.getChannelData(i)),step=Math.max(1,Math.ceil(decoded.length/1200)),peaks=[];
    for(let start=0;start<decoded.length;start+=step){let peak=0;for(const channel of channels)for(let i=start;i<Math.min(start+step,decoded.length);i++)peak=Math.max(peak,Math.abs(channel[i]));peaks.push(Math.min(1,peak));}
    s.peaks = peaks; s.waveStatus = '真实音频波形 · 点击定位，左右方向键微调 1 秒';
  } catch {if (token === s.audioToken && id === s.project?.id && !s.project.audioAsset) s.waveStatus = '波形解码不可用，仍可播放；保存音频到字幕工程后可再生成波形。';}
  finally {await context.close(); if (token === s.audioToken && id === s.project?.id && !s.project.audioAsset) updateWaveView();}
}
async function loadFonts(refresh = false) {s.fontsLoaded=false;try {s.fonts = (await api(`/fonts${refresh ? '?refresh=1' : ''}`)).families; s.fontsError = '';} catch (error) {s.fontsError = error.message;}finally{s.fontsLoaded=true;}}
async function attachReference(file){
  if(!file)return;if(!['image/png','image/jpeg'].includes(file.type)||file.size>30*1024*1024)throw new Error('请选择小于 30 MB 的 PNG 或 JPEG 视频参考帧');
  const id=s.project.id,url=URL.createObjectURL(file),image=new Image();
  try{await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=()=>reject(new Error('无法解码参考画面'));image.src=url;});
    if(id!==s.project?.id)return;
    if(Math.abs(image.naturalWidth/image.naturalHeight-s.project.width/s.project.height)>.02)throw new Error('参考图宽高比与项目不一致，请导出实际视频帧，不要导入整个 FCP 软件界面截图');
    const canvas=document.createElement('canvas');let width=Math.min(1280,image.naturalWidth),dataUrl;
    do{canvas.width=width;canvas.height=Math.round(width*image.naturalHeight/image.naturalWidth);canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);dataUrl=canvas.toDataURL('image/png');width=Math.floor(width*.8);}while(dataUrl.length>650000&&width>=400);
    if(dataUrl.length>650000)throw new Error('参考画面压缩后仍过大，请另存较小的参考帧');
    const frame=await api(`/projects/${id}/reference-frame`,{dataUrl,name:file.name});if(id!==s.project?.id)return;undoPoint();s.project.referenceFrame=frame;changed();await save();render();
  }finally{URL.revokeObjectURL(url);}
}
function downloadText(text, name, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], {type})); const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
async function exportFile(format, timeline = false) {
  if ((format === 'fcpxml' || timeline) && (!s.confirmed || !s.project.sourceName.trim())) throw new Error('请填写来源 FCP 项目名称并勾选核对时间设置，再导出项目位置');
  if (format === 'fcpxml' && s.fonts.length && !s.fonts.some(f=>f.family===editingStyle().font)) throw new Error('请选择系统可用字体后导出');
  await save();
  const url = `/api/subtitles/projects/${s.project.id}/export?format=${format}${timeline ? '&timeline=1' : ''}`;
  // Preflight for explicit errors before navigating a native download link.
  const response = await fetch(url);
  if (!response.ok) {const result = await response.json(); throw new Error(result.error || '导出失败');}
  const a=document.createElement('a');a.href=url;a.download=`字幕.${format}`;document.body.append(a);a.click();a.remove();
  const node = root.querySelector('#export-status'); if(node)node.textContent=format==='fcpxml'?'已请求下载 FCPXML。请在 FCP 导入字幕副本并核对位置；下载或打开不代表导入成功。':'已请求下载，请在下载位置检查文件。';
}
root.addEventListener('submit', async event => {
  if(event.target.id!=='new-project-form')return;event.preventDefault();
  try {await leave();s.project=await api('/projects',{...defaultProject(new FormData(event.target).get('name')),workspace:s.workspace});s.projectFilter='active';s.projectSearch='';s.projects=(await api('/projects')).projects;s.status='已建立独立字幕项目';render();}catch(error){report(error);}
});
root.addEventListener('click', async event => {
  const button=event.target.closest('[data-action]');if(!button)return;const action=button.dataset.action;
  try {
    if(action==='audio-auto'||action==='audio-manual')return await prepareAudioJob(action==='audio-auto'?'auto':'manual');
    if(action==='audio-copy-path'){const n=root.querySelector('#audio-export-directory');n.focus();n.select();if(!document.execCommand('copy'))throw Error('请按 ⌘C 复制选中的目录');s.status='已复制导出目录；在 FCP 保存窗口按 ⌘⇧G 粘贴，文件名使用本次任务显示的名称';status();return;}
    if(action==='audio-check')return await checkAudioJob();
    if(action==='audio-fallback'||action==='audio-cancel'){
      const j=s.audioJob;if(!j||j.projectId!==s.project.id)throw Error('请先准备接收任务');
      const binding=action==='audio-fallback'?await confirmAudioBinding():null;if(action==='audio-fallback'&&!binding)return;
      const result=await api('/audio-jobs/'+j.id,{projectId:j.projectId,token:j.token,action:action==='audio-cancel'?'cancel':'confirm-binding',binding});s.audioJob={...j,...result};rememberAudioJob();render();return;
    }
    if(action==='persist-audio')return await persistAudio();
    if(action==='relay-refresh')return await refreshRelay();
    if(action==='relay-create'){
      await save();const p=s.project,seq=s.sequence;if(!p.audioAsset)throw Error('请先保存本次音频');
      if(!await ask(`将本次音轨“${p.audioName}”（${subtitleClock(p.audioAsset.duration)}）上传到你登录的通义听悟？\n来源：${p.sourceName||'未填写，请先核对'}\n识别范围起点：${subtitleClock(p.rangeStart)}\n只上传声音，不发送视频、工程、旁白文稿或 API 密钥。可能使用你的听悟网页额度。`))return;
      if(s.project?.id!==p.id||s.sequence!==seq)throw Error('确认期间项目已变化，请重新核对');await api('/relay/jobs',{projectId:p.id,baseRevision:p.revision,confirmUpload:true});await refreshRelay();return;
    }
    if(action==='relay-import')return await importRelay(button.dataset.id);
    if(action==='relay-resume'||action==='relay-cancel'){
      if(action==='relay-cancel'&&!await ask('停止本机接力？不会删除听悟端已经提交的录音/任务，也不会删除本机文件。'))return;
      await api(`/relay/jobs/${button.dataset.id}`,{action:action==='relay-resume'?'resume':'cancel'});await refreshRelay();return;
    }
    if(action.startsWith('project-')){
      if(s.handoffJob||s.frameJob||s.documentBusy||s.audioUploadBusy)throw Error('请先完成当前交接或文档读取');
      const id=button.dataset.id,item=s.projects.find(p=>p.id===id);if(!item)throw Error('项目列表已变化，请刷新');
      const state=action==='project-trash'?'trashed':action==='project-archive'?'archived':'active';
      if(state==='trashed'&&!await ask(`将“${item.name}”移到本工具回收站？可以恢复，不释放磁盘空间；不删除原视频、FCP 资料库或已经回传的字幕。`))return;
      if(s.project?.id===id)await save();const revision=s.project?.id===id?s.project.revision:item.revision;
      await api(`/projects/${id}/lifecycle`,{state,baseRevision:revision});
      if(s.project?.id===id&&state!=='active'){resetAudio();s.project=null;s.undo=[];s.redo=[];s.dirty=false;s.confirmed=false;}
      s.projects=(await api('/projects')).projects;s.status=state==='trashed'?'已移到本工具回收站，可切换分类恢复；没有删除原片或 FCP 字幕。':state==='archived'?'已归档，可在“已归档”分类恢复。':'项目已恢复到正在进行。';render();return;
    }
    if(action==='send-frame')return await requestCurrentFrame();
    if(action==='audio-retry'){
      const j=s.audioJob;if(!j||j.state!=='manual'||j.projectId!==s.project?.id||s.audioJobChecking||s.project.audioAsset)throw Error('请先完成当前音频任务状态核对');
      const id=s.project.id,seq=s.sequence;if(!await ask('重新自动导出本次范围？请先确认 FCP 没有尚未结束的导出。旧任务和文件保留，新建独立接收任务，不重复上传听悟；仍会弹窗核对当前 FCP 项目与 I/O 范围。'))return;
      if(id!==s.project?.id||seq!==s.sequence)throw Error('工程已变化，请重新核对');
      button.disabled=true;try{const current=await api('/audio-jobs/'+j.id,{action:'check',projectId:id,token:j.token});
      if(current.state==='ready'){await checkAudioJob();return;}if(current.probe?.bytes)throw Error('原任务文件已出现，请使用“检查并接收本次音频”，不要重复导出');
      const cancelled=await api('/audio-jobs/'+j.id,{action:'cancel',projectId:id,token:j.token});s.audioJob={...j,...cancelled};rememberAudioJob();await prepareAudioJob('auto');return;
      }finally{if(button.isConnected)button.disabled=false;}
    }
    if(action==='choose-file'){if(!['recognition-document','narration-document','audio-file','reference-file'].includes(button.dataset.fileInput))return;root.querySelector('#'+button.dataset.fileInput)?.click();return;}
    if(['handoff-titles','handoff-copy','fcp-proof'].includes(action))return await requestHandoff(action==='fcp-proof'?'preview':action==='handoff-titles'?'titles':'copy');
    if(action==='workspace'||action==='workspace-register'){
      let folder=root.querySelector('#workspace-folder').value.trim();
      if(action==='workspace'){const native=window.webkit?.messageHandlers?.subtitleWorkspace;if(!native)throw Error('当前窗口没有原生文件夹选择能力：请使用最新版导演工具箱，或展开“手动登记路径”填写路径登记。');folder=await native.postMessage({action:'choose'});if(!folder)return;}
      if(!folder)throw Error('请选择影片项目文件夹或填写完整路径');
      button.disabled=true;s.status='正在登记文件夹并建立字幕子目录…';status();
      try{await api('/workspaces',{folder});const list=await api('/projects');s.projects=list.projects;s.workspaces=list.workspaces||[];s.workspace=folder;s.status=`已登记：${folder}；字幕子目录已就绪，可新建或打开字幕工程。`;render();}finally{if(button.isConnected)button.disabled=false;}return;
    }
    if(action==='workspace-reveal'){const native=window.webkit?.messageHandlers?.subtitleWorkspace;if(!native)throw Error('请在 Mac 版导演工具箱中打开 Finder；当前目录：'+s.workspace);await native.postMessage({action:'reveal',folder:s.workspace});return;}
    if(action==='workspace-forget'){
      const folder=button.dataset.folder;if(!s.workspaces.includes(folder))throw Error('目录记录已变化，请刷新');
      if(!await ask(`仅移除目录记录？\n${folder}\n\n目录中的字幕工程将从列表隐藏，磁盘文件全部保留。重新登记同一目录即可找回；不会删除素材或 FCP 工程。`))return;
      await leave();button.disabled=true;
      try{await api('/workspaces/forget',{folder});s.project=null;s.workspace='';const list=await api('/projects');s.projects=list.projects;s.workspaces=list.workspaces||[];s.status='已移除目录记录；没有删除磁盘文件，可重新登记找回。';render();}finally{if(button.isConnected)button.disabled=false;}return;
    }
    if(action==='ai-config'){
      const keyField=root.querySelector('#ai-key');button.disabled=true;
      try{s.ai=await api('/ai/config',{provider:root.querySelector('#ai-provider').value,model:root.querySelector('#ai-model').value.trim(),apiKey:keyField.value,confirmKeychain:root.querySelector('#ai-keychain-consent').checked});s.aiError='';s.status=`${cloudInfo().name}设置已保存，尚未发送字幕或产生模型请求`;render();}
      finally{keyField.value='';if(button.isConnected)button.disabled=false;}return;
    }
    if(action==='recover'){
      const draft=recoveryEntries().find(d=>d.key===button.dataset.key);if(!draft)throw new Error('恢复草稿已变化，请刷新列表');
      await leave();s.project=draft.project;s.dirty=true;s.sequence++;stash();s.status='已恢复未保存输入，尚未覆盖正式版本。请核对后保存或下载备份。';render();return;
    }
    if(action==='open')return await open(button.dataset.id);
    if(action==='refresh'){s.projects=(await api('/projects')).projects;render();return;}
    if(action==='fonts'){await loadFonts(true);render();return;}
    if(action==='example'){
      await leave(); const p=defaultProject('演示字幕 · 虚构采访');p.sourceName='演示项目（非真实工程）';p.rangeStart=130;p.duration=20;
      p.cues=[{start:2,end:5,text:'我们今年做了三方面的升级。'},{start:8,end:11,text:'第一，提升产品的可靠性。'},{start:14,end:18,text:'第二，让日常使用更加方便。'}].map(c=>({...c,id:crypto.randomUUID(),original:c.text,translation:''}));
      s.project=await api('/projects',p);s.projects=(await api('/projects')).projects;s.status='已建立虚构演示，不含真实录音，也没有上传任何文件';render();return;
    }
    if(!s.project)return;
    if(action==='connect-subtitles'){
      const p=s.project,id=p.id,seq=s.sequence,scope=root.querySelector('#continuity-scope').value,threshold=Number(root.querySelector('#continuity-threshold').value),plan=subtitleContinuityPlan(p,{scope,threshold});
      if(!plan.length){s.status='没有符合条件的短停顿；请先确认字幕类型和间隔。未改变字幕。';status();return;}
      const numbers=new Map(p.cues.map((c,i)=>[c.id,i+1]));
      if(!await ask(`将延长 ${plan.length} 句的结束时间（${scope==='narration'?'仅相邻旁白':'所有相邻字幕'}，间隔小于 ${threshold} 秒）。\n${plan.slice(0,8).map(r=>`第 ${numbers.get(r.id)} 句：${subtitleClock(r.before)} → ${subtitleClock(r.after)}`).join('\n')}${plan.length>8?'\n……其余同样处理':''}\n\n下一句的开始时间、声音、文字及识别原始时间不动；可撤销。确认应用？`))return;
      if(id!==s.project?.id||seq!==s.sequence)throw Error('字幕已变化，请重新预览衔接');
      root.querySelector('audio')?.pause();undoPoint();applySubtitleContinuity(p,plan);changed();await save();s.status=`已衔接 ${plan.length} 处短停顿，长停顿和原始识别时间保留；尚未回传 FCP。`;render();return;
    }
    if(action==='recognition-as-narration'){const d=s.project.documents?.recognition;if(!d)throw Error('请先导入识别原稿');if(s.project.documents.narration&&!await ask('用识别原稿替换当前旁白文稿？旧版本会保留。'))return;await save();undoPoint();s.project.documents.narration={...d,kind:'text'};changed();await save();render();return;}
    if(action==='batch-role'){
      const role=root.querySelector('#batch-speech-role').value,visible=[...root.querySelectorAll('tr[data-cue]')].filter(n=>!n.hidden&&n.style.display!=='none').map(n=>n.dataset.cue);
      if(!visible.length)throw Error('当前筛选没有字幕');
      if(!await ask(`将当前筛选的 ${visible.length} 句标为${speechLabels[role]}？只改类型，时间和文字不动。`))return;
      undoPoint();for(const c of s.project.cues)if(visible.includes(c.id))c.speechRole=role;changed();await save();render();return;
    }
    if(action==='compare-local'||action==='compare-ai'){
      if(s.aiBusy||s.compareBusy||s.documentBusy)throw Error('请等待当前对照或文稿导入完成');
      await save();const id=s.project.id,seq=s.sequence;let rows;
      if(action==='compare-ai'){
        if(!s.ai.configured||!s.ai.model)throw Error('请在侧栏“大模型 API 设置”选择服务商并填写模型和密钥；也可先用本地对照');
        if(!await ask(`将 ${s.project.cues.length} 句识别原文、当前字幕及旁白稿发送到${cloudInfo().name}（${cloudInfo().host}，模型 ${s.ai.model}）作文字对照，分批请求可能产生 API 费用。不上传音频、原片、参考图或工程路径；模型不能听声音，建议必须试听确认。继续？`))return;
        s.aiBusy=true;button.disabled=true;s.status='正在逐批对照文字；原字幕未改动，完成后请逐句审阅…';status();
        try{rows=(await cloudRequest(`/projects/${id}/cleanup`,{baseRevision:s.project.revision,task:'comparison',consent:true})).edits;}finally{s.aiBusy=false;if(button.isConnected)button.disabled=false;}
      }else{
        s.compareBusy=true;s.comparisonProgress={projectId:id,startedAt:Date.now(),total:s.project.cues.length,completed:0,unit:'句',label:'正在本地对照旁白稿',state:'running'};render();
        try{rows=await compareNarrationAsync(s.project,{onProgress:(completed,total)=>{s.comparisonProgress={...s.comparisonProgress,completed,total};refreshLocalProgress();}});s.comparisonProgress={...s.comparisonProgress,state:'completed',label:'本地对照完成，等待审阅差异',finishedAt:Date.now()};}
        catch(error){s.comparisonProgress={...s.comparisonProgress,state:'failed',label:'本地对照未完成',error:error.message,finishedAt:Date.now()};throw error;}
        finally{s.compareBusy=false;render();}
      }
      if(id!==s.project?.id||seq!==s.sequence)throw Error('字幕已变化，未应用旧建议');
      const chosen=await reviewComparison(rows);
      if(!chosen.length)return;if(id!==s.project?.id||seq!==s.sequence)throw Error('字幕已变化，未应用旧建议');
      undoPoint();applyComparison(s.project,chosen);changed();await save();s.status=`已应用 ${chosen.length} 句文字／类型建议，其他字幕与时间保留；尚未回传 FCP。`;render();return;
    }
    if(action==='match-narration'){
      const d=s.project.documents?.narration;if(!d)throw Error('请先导入旁白文稿');
      if(d.alignment?.some(r=>r.state==='manual')&&!await ask('重新匹配会清除当前手动标记；旧版本保留。继续？'))return;
      await save();undoPoint();d.alignment=matchNarration(d.text,s.project.recognitionCues||s.project.cues);changed();await save();s.status='已生成分段草稿；没有时间锚点的段落请试听标记，不会按字数分配时长。';render();return;
    }
    if(action.startsWith('narration-')){
      const row=s.project.documents?.narration?.alignment?.find(r=>r.id===button.dataset.id),audio=root.querySelector('audio');if(!row||!s.audioURL||!audio||!Number.isFinite(audio.duration))throw Error('请先选择对应音频');
      if(action==='narration-seek'){audio.pause();audio.currentTime=row.start??row.windowStart??s.audioTime;playEnd=row.end??row.windowEnd??null;await audio.play();return;}
      audio.pause();undoPoint();if(action==='narration-start')row.start=audio.currentTime;else if(action==='narration-end')row.end=audio.currentTime;else throw Error('未知标记操作');row.state='manual';changed();render();return;
    }
    if(action==='apply-narration'){
      throw Error('为保护采访对白，请使用“本地对照旁白稿”逐句审阅，不再用整篇旁白替换整片字幕');
    }
    if(action==='unify-position'){
      const style=editingStyle();if(!await ask(`把当前 X ${style.positionX||0} / Y ${style.positionY} 应用到全片 ${s.project.cues.length} 条字幕？仅同步位置，旁白／对白的字体、字号、颜色、内容和时间全部保留。`))return;
      undoPoint();setSubtitlePosition(s.project,{positionX:style.positionX||0,positionY:style.positionY});s.positionScope='all';s.playbackLinked=false;changed();render();return;
    }
    if(action==='center-position'){undoPoint();moveSubtitle({positionX:0,positionY:0});changed();render();return;}
    if(action==='remove-reference'){undoPoint();delete s.project.referenceFrame;changed();render();return;}
    if(action==='clean-local'||action==='clean-ai'){
      const options={fillers:root.querySelector('#clean-fillers').checked,repeats:root.querySelector('#clean-repeats').checked,punctuation:root.querySelector('#clean-punctuation').checked,invisible:true};
      const projectId=s.project.id;let edits;
      if(action==='clean-ai'){
        if(!s.ai.configured||!s.ai.model)throw new Error('请先在侧栏选择服务商并填写模型 ID 和 API 密钥，密钥保存到 Mac 钥匙串');
        if(!await ask(`将本项目 ${s.project.cues.length} 句当前字幕文字发送到${cloudInfo().name}（${cloudInfo().host}，模型 ${s.ai.model}），可能产生 API 费用。不会发送原片、声音、参考图或工程路径。继续？`))return;
        await save();const seq=s.sequence;s.aiBusy=true;s.status=`${cloudInfo().name}正在生成建议，尚未修改字幕…`;status();button.disabled=true;
        try{edits=(await cloudRequest(`/projects/${projectId}/cleanup`,{baseRevision:s.project.revision,consent:true,options})).edits;if(projectId!==s.project?.id||seq!==s.sequence)throw new Error('处理期间字幕已变化，本次建议未应用，请重新生成');}finally{s.aiBusy=false;if(button.isConnected)button.disabled=false;}
      }else edits=cleanupEdits(s.project.cues,options);
      if(!edits.length){s.status='没有发现符合所选条件的修改';status();return;}
      const seq=s.sequence,chosen=await reviewEdits(edits,action==='clean-ai'?`${cloudInfo().name}净化建议`:'本地规则建议');
      if(!chosen.length)return;if(projectId!==s.project?.id||seq!==s.sequence)throw new Error('字幕已变化，未应用旧建议');
      undoPoint();for(const edit of chosen){const cue=s.project.cues.find(c=>c.id===edit.id);if(!cue||cue.text!==edit.before)throw new Error('建议与当前字幕不一致');cue.text=edit.after;}changed();await save();render();return;
    }
    if(action==='save'){await save();return;}
    if(action==='backup'){downloadText(JSON.stringify(s.project,null,2),`${s.project.name}-当前输入.json`);return;}
    if(action==='import'){root.querySelector('#srt-file').click();return;}
    if(action==='paste-srt'){
      const text=await ask('粘贴包含开始和结束时间的 SRT 内容，不是从 FCP 复制的专有片段数据。',{multiline:true});if(text===null)return;
      const cues=parseSubtitleSrt(text);normalizeSubtitleProject({...s.project,cues});
      if(s.project.cues.length&&!await ask('导入将替换当前字幕列表，可以撤销。是否继续？'))return;
      undoPoint();s.project.cues=cues;s.selected=null;changed();render();return;
    }
    if(action==='select'){
      s.selected=button.dataset.id;const c=s.project.cues.find(c=>c.id===s.selected), audio=root.querySelector('audio');
      const role=c.speechRole||((s.project.workflow||'interview')==='interview'?'dialogue':'uncertain');s.styleRole=role==='uncertain'?'base':role;s.playbackLinked=false;
      if(s.audioURL&&audio&&Number.isFinite(audio.duration)){audio.pause();audio.currentTime=c.start;s.audioTime=c.start;playEnd=null;}
      render();return;
    }
    if(action==='play-cue'){const c=s.project.cues.find(c=>c.id===s.selected),audio=root.querySelector('audio');if(!c||!s.audioURL)return;audio.currentTime=c.start;playEnd=c.end;await audio.play();return;}
    if(action==='play-continuous'){const audio=root.querySelector('audio');if(!audio||!s.audioURL)throw new Error('请先选择本次采访的对照音频');playEnd=null;await audio.play();return;}
    if(action==='pause-audio'){root.querySelector('audio')?.pause();return;}
    if(action==='clear-audio'){resetAudio();render();return;}
    if(action==='wave-retry')return await loadSavedWaveform();
    if(action==='undo'||action==='redo'){
      const from=action==='undo'?s.undo:s.redo,to=action==='undo'?s.redo:s.undo;if(!from.length)return;
      to.push(structuredClone(s.project));const revision=s.project.revision;s.project=from.pop();s.project.revision=revision;changed();render();return;
    }
    if(action.startsWith('export-'))return await exportFile(action==='export-timeline'?'srt':action.slice(7),action==='export-timeline');
    if(action==='drag'){
      if(!s.confirmed||!s.project.sourceName.trim())throw new Error('请先确认来源项目与时间设置');
      if(!window.webkit?.messageHandlers?.finalCutPayload)throw new Error('原生拖拽需在 FCP 内的导演工具箱扩展中使用；当前可导出 FCPXML');
      await save();const payload=await api(`/projects/${s.project.id}/export?format=fcpxml&payload=1`);window.webkit.messageHandlers.finalCutPayload.postMessage(payload);s.status='字幕副本 XML 已准备，请用扩展底部拖拽条交给 FCP，再检查导入结果';status();return;
    }
    const i=s.project.cues.findIndex(c=>c.id===s.selected),c=s.project.cues[i];
    if(action==='add'){
      undoPoint();const start=s.project.cues.at(-1)?.end||0;
      if(s.project.duration&&start>=s.project.duration)throw new Error('已到音频末尾，请先调整已有字幕或音频时长');
      const cue={id:crypto.randomUUID(),start,end:s.project.duration?Math.min(start+2,s.project.duration):start+2,text:'新字幕',original:'',translation:''};s.project.cues.push(cue);s.selected=cue.id;changed();render();return;
    }
    if(action==='delete'&&c){if(!await ask('删除当前字幕？原声和后续字幕时间保持不变，可撤销。'))return;undoPoint();s.project.cues.splice(i,1);s.selected=null;changed();render();return;}
    if(action==='merge'&&c){const next=s.project.cues[i+1];if(!next)throw new Error('当前句后没有可合并字幕');if((c.speechRole||'uncertain')!==(next.speechRole||'uncertain'))throw Error('旁白／对白类型不同，请先将两句标为同一类型后再合并');if(!await ask(`合并两句，保留 ${subtitleClock(c.start)} 至 ${subtitleClock(Math.max(c.end,next.end))} 的范围？中间间隔不会被剪掉。`))return;undoPoint();c.end=Math.max(c.end,next.end);c.text+='\n'+next.text;c.original+='\n'+next.original;c.translation=[c.translation,next.translation].filter(Boolean).join('\n');s.project.cues.splice(i+1,1);changed();render();return;}
    if(action==='split'&&c){
      const audio=root.querySelector('audio');if(!s.audioURL||!audio)throw new Error('先选择对应音频，并把播放头停在当前句的分割位置');
      const at=audio.currentTime;if(at<=c.start||at>=c.end)throw new Error('播放头必须位于当前句的开始与结束之间');
      if(c.translation)throw new Error('当前句已有译文，请先备份并清空该句译文后拆分，避免译文错配');
      const raw=await ask(`输入从第几个字符后拆分（1 到 ${c.text.length-1}），分割时间使用播放头 ${subtitleClock(at)}，不会按字数猜时间：`,{input:true});if(raw===null)return;
      const pair=splitSubtitleCue(c,Number(raw),at);undoPoint();s.project.cues.splice(i,1,...pair);s.selected=pair[1].id;changed();render();return;
    }
    if(action==='replace'||action==='punctuation'){
      const find=root.querySelector('#find-text').value, replacement=root.querySelector('#replace-text').value;
      if(action==='replace'&&!find)throw new Error('先填写要查找的文字');
      const edits=s.project.cues.map(c=>({id:c.id,before:c.text,after:action==='replace'?c.text.split(find).join(replacement):c.text.replace(/[，。！？、；：]/g,'')})).filter(c=>c.before!==c.after);
      if(!edits.length)throw new Error('没有需要修改的字幕');
      if(!await ask(`将修改 ${edits.length} 句，原文与时间保持不变，可撤销。\n\n${edits.slice(0,5).map(x=>`${x.before}\n→ ${x.after}`).join('\n\n')}${edits.length>5?'\n其余修改请完成后逐条核对。':''}`))return;
      undoPoint();for(const edit of edits)s.project.cues.find(c=>c.id===edit.id).text=edit.after;changed();render();return;
    }
  }catch(error){report(error);}
});
root.addEventListener('input', event => {
  const node=event.target,p=s.project;
  if(node.id==='project-search'){s.projectSearch=node.value;root.querySelector('.project-list').innerHTML=projectButtons();return;}
  if(!p)return;
  if(node.id==='font-search'){s.fontSearch=node.value;root.querySelector('#font-select').innerHTML=fontOptions();return;}
  if(node.dataset.project||node.dataset.style){try{applySetting(node);}catch(error){node.setAttribute('aria-invalid','true');report(error);}return;}
  if(['start','end'].includes(node.dataset.cueField)){try{applyCueTime(node);}catch(error){node.setAttribute('aria-invalid','true');report(error);}return;}
  if(node.id==='find-text'){s.cueSearch=node.value;applyCueFilters();return;}
  if(node.dataset.cueField&&['text','translation'].includes(node.dataset.cueField)){const c=p.cues.find(c=>c.id===node.closest('[data-cue]').dataset.cue);if(!c)return;clearSubtitleKeyError(node);undoPoint();c[node.dataset.cueField]=node.value;changed();preview();}
});
root.addEventListener('change', async event => {
  const node=event.target,p=s.project;
  if(node.id==='ai-provider'){
    const info=cloudProviders[node.value];if(!info)return;
    root.querySelector('#ai-model').value=node.value===s.ai.provider?s.ai.model:info.model;
    root.querySelector('#ai-key').value='';root.querySelector('#ai-key').placeholder='填写该服务商密钥；留空仅尝试使用该服务商已存密钥';
    root.querySelector('#ai-keychain-consent').checked=false;
    root.querySelector('#ai-endpoint').textContent=`固定服务地址：${info.endpoint}`;
    root.querySelector('#ai-config-status').textContent='尚未保存；云端功能仍使用原来已保存的配置。';return;
  }
  if(node.id==='workspace-target'){s.workspace=node.value;return;}
  if(node.id==='project-filter'){s.projectFilter=node.value;root.querySelector('.project-list').innerHTML=projectButtons();return;}
  if(node.id==='position-scope'){s.positionScope=node.value==='role'?'role':'all';updatePositionSummary();return;}
  if(!p)return;
  try {
    if(node.id==='speech-filter'){s.speechFilter=node.value;applyCueFilters();return;}
    if(node.id==='style-role'){s.styleRole=node.value;s.playbackLinked=false;root.querySelector('audio')?.pause();render();return;}
    if(node.dataset.speechRole){const c=p.cues.find(c=>c.id===node.dataset.speechRole);if(!c)throw Error('字幕已变化');undoPoint();c.speechRole=node.value;s.styleRole=node.value==='uncertain'?'base':node.value;s.selected=c.id;s.playbackLinked=false;changed();render();return;}
    if(['recognition-document','narration-document'].includes(node.id)){await importDocument(node.files[0],node.id==='recognition-document'?'recognition':'narration');return;}
    if(node.id==='follow-audio'){s.followAudio=node.checked;if(s.followAudio)updatePlayback(root.querySelector('audio'),true);return;}
    if(node.id==='show-guides'){s.hideGuides=!node.checked;preview();return;}
    if(node.id==='source-confirmed'){s.confirmed=node.checked;return;}
    if(node.id==='workspace-target'){s.workspace=node.value;return;}
    if(node.id==='reference-file'){await attachReference(node.files[0]);return;}
    if(node.id==='srt-file'){
      const file=node.files[0];if(!file)return;if(file.size>750000)throw new Error('SRT 超过 750 KB，请拆分文件');
      const cues=parseSubtitleSrt(await file.text());normalizeSubtitleProject({...p,cues});
      if(p.cues.length&&!await ask('将用导入字幕替换当前列表，已有内容保留在历史版本和撤销中。继续？'))return;
      undoPoint();p.cues=cues;s.selected=null;changed();render();return;
    }
    if(node.id==='audio-file'){await attachAudio(node.files[0]);return;}
    if(node.dataset.cueField&&['start','end'].includes(node.dataset.cueField)){
      applyCueTime(node);node.value=subtitleClock(subtitleTime(node.value));return;
    }
    if(node.dataset.project||node.dataset.style){
      applySetting(node);if(node.dataset.style==='font'||['workflow','titleTemplate','fadeMode'].includes(node.dataset.project))render();return;
    }
  }catch(error){if(!node.matches('input[type="file"]'))node.setAttribute('aria-invalid','true');report(error);}
});
// Track composition per element: a replaced textarea must not leave a global
// "still composing" flag that disables Enter in every subsequent subtitle.
const subtitleComposing=new WeakSet();
root.addEventListener('compositionstart',event=>subtitleComposing.add(event.target));
root.addEventListener('compositionend',event=>subtitleComposing.delete(event.target));
function clearSubtitleKeyError(node){
  const message=node.parentElement?.querySelector('.subtitle-field-error');
  if(message&&s.error===message.textContent){s.error='';status();}
  message?.remove();
  node.removeAttribute('aria-invalid');node.setAttribute('aria-describedby','subtitle-key-help');
}
function subtitleKeyError(node,error){
  clearSubtitleKeyError(node);report(error);
  const message=document.createElement('p');message.className='subtitle-field-error';message.id=`subtitle-key-error-${node.closest('[data-cue]').dataset.cue}-${node.dataset.cueField}`;
  message.setAttribute('role','alert');message.textContent=error.message||String(error);node.after(message);
  node.setAttribute('aria-invalid','true');node.setAttribute('aria-describedby',`subtitle-key-help ${message.id}`);
}
function handleSubtitleKeydown(event){
  const node=event.target;
  if(event.key!=='Enter'||!['text','translation'].includes(node.dataset?.cueField)||event.isComposing||subtitleComposing.has(node)||event.keyCode===229||event.altKey||event.ctrlKey)return;
  // Explicitly handle both line-break chords. WKWebView's default response to
  // Command+Shift+Enter is not a reliable textarea newline across macOS hosts.
  if(event.shiftKey){
    event.preventDefault();event.stopPropagation();clearSubtitleKeyError(node);
    if(node.value.length-(node.selectionEnd-node.selectionStart)+1>4000){subtitleKeyError(node,Error('此条字幕已达到 4000 字符上限，请先拆句或删减文字'));return;}
    node.setRangeText('\n',node.selectionStart,node.selectionEnd,'end');
    node.dispatchEvent(new Event('input',{bubbles:true}));
    s.error='';s.status='已在同一条字幕内换行，起止时间保持不变。';status();return;
  }
  if(event.metaKey||node.dataset.cueField!=='text')return;
  event.preventDefault();event.stopPropagation();if(event.repeat)return;
  clearSubtitleKeyError(node);
  try{
    if(node.selectionStart!==node.selectionEnd)throw Error('请先将文字光标放到一个分割位置，不要选中整段');
    const id=node.closest('[data-cue]').dataset.cue,index=s.project.cues.findIndex(c=>c.id===id),cue=s.project.cues[index],audio=root.querySelector('audio');
    if(!s.audioURL||!audio)throw Error('Enter 拆句需要对应音频。请先接收或选择音频，再停在分割位置；只想同条换行请按 Shift + Enter 或 Shift + Command + Enter。');
    audio.pause();const at=audio.currentTime;
    if(at<=cue.start||at>=cue.end)throw Error(`音频停在 ${subtitleClock(at)}；本句为 ${subtitleClock(cue.start)}—${subtitleClock(cue.end)}。请在波形中把播放头移到本句内部，再按 Enter；不会按字数猜时间。`);
    const pair=splitSubtitleCue({...cue,text:node.value},node.selectionStart,at),scroll=root.querySelector('.table-wrap')?.scrollTop||0;
    undoPoint();s.project.cues.splice(index,1,...pair);s.selected=pair[1].id;changed();render();
    const wrap=root.querySelector('.table-wrap'),field=root.querySelector(`tr[data-cue="${pair[1].id}"] textarea[data-cue-field="text"]`);
    if(wrap)wrap.scrollTop=scroll;field?.focus({preventScroll:true});field?.setSelectionRange(0,0);
    if(wrap&&field){const a=field.closest('tr').getBoundingClientRect(),b=wrap.getBoundingClientRect();if(a.bottom>b.bottom)wrap.scrollTop+=a.bottom-b.bottom+12;}
    s.error='';s.status=`已在 ${subtitleClock(at)} 拆成两条独立字幕；光标已到下一条，后续字幕时间不变。`;status();
  }catch(error){subtitleKeyError(node,error);}
}
root.addEventListener('keydown',handleSubtitleKeydown);
root.addEventListener('focusin',event=>{
  const node=event.target;if(!['text','translation'].includes(node.dataset?.cueField)||!s.project)return;
  s.selected=node.closest('[data-cue]').dataset.cue;
  for(const action of ['split','delete']){const button=root.querySelector(`[data-action="${action}"]`);if(button)button.disabled=false;}
  const merge=root.querySelector('[data-action="merge"]');if(merge)merge.disabled=s.project.cues.at(-1)?.id===s.selected;
  node.setAttribute('aria-describedby','subtitle-key-help');
});
window.addEventListener('beforeunload', event=>{if(s.dirty){stash();event.preventDefault();event.returnValue='';}});
window.subtitleCanLeave=()=>!s.dirty&&!s.busy;
document.querySelector('#return-toolbox')?.addEventListener('click',async event=>{
  event.preventDefault();const link=event.currentTarget,note=document.querySelector('#subtitle-navigation-status');
  if(link.getAttribute('aria-disabled')==='true')return;
  link.setAttribute('aria-disabled','true');if(note)note.textContent='正在保存并返回…';
  try{await returnToToolbox();}catch(error){link.removeAttribute('aria-disabled');if(note)note.textContent=error.message;report(error);}
});
let relayRefreshing=false;
setInterval(async()=>{if(!s.project||relayRefreshing||document.hidden||s.audioUploadBusy)return;relayRefreshing=true;try{await refreshRelay();}catch{/* Keep current editor and manual intake available if relay is offline. */}finally{relayRefreshing=false;}},3000);
setInterval(()=>{if(!document.hidden)void checkAudioJob();},4000);
setInterval(()=>{if(document.hidden||!s.project)return;refreshLocalProgress();const n=root.querySelector('#audio-export-progress');if(n&&s.audioJob?.projectId===s.project.id)n.innerHTML=progressMarkup(audioExportProgressInfo(s.audioJob));},1000);
window.addEventListener('message',event=>{if(event.origin===location.origin&&event.source===window.parent&&event.data?.type==='director-theme')theme();});
new ResizeObserver(()=>preview()).observe(root);
async function requestCurrentFrame(){
  if(!s.project)throw new Error('请先选择接收参考帧的字幕工程');
  if(s.frameJob)throw new Error('已有取帧任务，请先完成当前导出');
  await save();
  const job=await api('/frame-jobs',{projectId:s.project.id,baseRevision:s.project.revision});
  s.frameJob=job;s.frameStatus='等待 FCP 导出当前项目画面，请在系统窗口核对项目与时间码；导出期间不要切换项目或移动播放头。';render();
  const bridge=window.webkit?.messageHandlers?.subtitleFrameExport;
  if(bridge)bridge.postMessage(job);
  else{const a=document.createElement('a');a.href=`directortoolbox://frame?id=${job.id}&token=${job.token}`;a.textContent='打开导演工具箱完成取帧';root.querySelector('#frame-status').append(' ',a);}
  void pollFrame(job,s.project.id);
}
async function requestHandoff(mode){
  if(s.handoffJob||s.frameJob)throw new Error('请先完成当前 FCP 交接任务');
  if(!s.confirmed)throw new Error('请先勾选核对来源项目、帧率和时间设置');
  const purpose=mode==='titles'?'只将逐句独立标题加入当前来源工程；不会复制视频或遮幅。将暂时借用剪贴板并自动粘贴，完成后恢复原剪贴板；已有工具箱字幕时停止，避免重复。':mode==='preview'?'新建完整临时项目副本，由 FCP 渲染实效图；不改变原时间线。':'新建包含原剪辑、原效果与原遮幅的完整项目副本；不改变原时间线。不要把整个副本再拖入原工程。';
  if(!await ask(`发送当前 V${s.project.revision} 字幕：${purpose}字幕无需先净化。\n位置检查：${positionSummary()}\n请先在 FCP 打开“${s.project.sourceName}”，接下来由系统窗口确认。继续？`))return;
  await save();root.querySelector('audio')?.pause();const projectId=s.project.id,sequence=s.sequence;
  const job=await api('/handoff-jobs',{projectId,baseRevision:s.project.revision,mode,cueId:s.selected||s.activeCueId});
  s.handoffJob=job;s.error='';s.status='正在与 FCP 交接，请核对系统确认窗口；期间请勿操作 FCP。';render();
  const native=window.webkit?.messageHandlers?.subtitleHandoff;
  if(native)native.postMessage(job);else{const a=document.createElement('a');a.href=`directortoolbox://handoff?id=${job.id}&token=${job.token}`;a.textContent='打开导演工具箱继续交接';root.querySelector('#export-status')?.append(a);}
  try{const deadline=Date.now()+310000;while(Date.now()<deadline){await new Promise(r=>setTimeout(r,1500));const r=await api(`/handoff-jobs/${job.id}`,{action:'status',token:job.token});
    if(r.state==='ready'){s.status=mode==='titles'?`已向“${r.targetProject}”加入 ${r.cueCount} 个独立字幕标题；逐句时间、原视频与原遮幅已通过交接核验。 ${(r.verification?.warnings||[]).join('；')}`:`FCP 已打开“${r.projectName}”，原项目未覆盖。`;
      if(mode==='preview'&&s.project?.id===projectId&&s.sequence===sequence&&!s.dirty){s.fcpProof=(await api(`/handoff-jobs/${job.id}`,{action:'proof',token:job.token})).proof;}
      return;
    }
    if(r.state==='needs-review'){s.status=r.message;return;}
    if(['cancelled','failed'].includes(r.state))throw new Error(r.error||'已取消交接；如已粘贴，请先检查 FCP，不要直接重复发送');
  }throw new Error('交接等待超时，请检查 FCP 导入窗口；生成文件保留在项目的字幕/工程/交接目录。');
  }catch(error){s.error=error.message;}finally{s.handoffJob=null;render();root.querySelector(mode==='preview'?'#fcp-proof':'#export-status')?.scrollIntoView({block:'center'});}
}
window.subtitleRequestCurrentFrame=()=>requestCurrentFrame().catch(report);
async function pollFrame(job,projectId){
  const deadline=Date.now()+190000;
  try{while(Date.now()<deadline){await new Promise(resolve=>setTimeout(resolve,1500));const result=await api(`/frame-jobs/${job.id}`,{action:'status',token:job.token});
    if(result.state==='ready'){s.frameStatus='已收到 FCP 当前项目参考帧，包含当前启用的遮幅和画面效果。';s.frameJob=null;if(s.project?.id===projectId&&!s.dirty){s.project=await api(`/projects/${projectId}`);s.projects=(await api('/projects')).projects;render();root.querySelector('#style-section')?.scrollIntoView({block:'start'});}else{s.status='参考帧已保存为新版本；当前有未保存修改，请先保留输入再重新打开工程';status();}return;}
    if(['failed','cancelled'].includes(result.state))throw new Error(result.error||'本次取帧已取消，原参考画面未改动');
  }throw new Error('取帧等待超时，请检查 FCP 导出或授权窗口，原参考图未改动');}catch(error){s.frameJob=null;s.frameStatus=error.message;render();}
}
try {
  const result=await api('/projects');s.projects=result.projects;s.workspaces=result.workspaces||[];s.workspace='';
  const requestedProject=new URLSearchParams(location.search).get('project');if(requestedProject&&s.projects.some(p=>p.id===requestedProject)){s.project=await api(`/projects/${requestedProject}`);reconnectSavedAudio(s.project);}
  const draft=recoveryEntries().find(d=>d.key.endsWith(`:${windowId}`));if(draft){resetAudio();s.project=draft.project;s.dirty=true;s.status='恢复了本窗口上次尚未保存的输入。请核对并保存；若存在版本冲突，可先下载当前输入备份。';}
  if(s.project)syncProjectWorkspace();if(result.warnings?.length)s.error=result.warnings.join('\n');render();if(s.project)void restoreAudioJob().catch(report);
  // Optional keychain/font services must not hold the project list hostage.
  void Promise.all([loadFonts(),api('/ai/config').then(value=>{s.ai=value;}).catch(error=>{s.aiError=error.message;})]).then(()=>{
    const editing=root.contains(document.activeElement)&&document.activeElement.matches('input,textarea,select,button');
    if(!editing&&!s.dirty&&!s.frameJob)render();else{const fonts=root.querySelector('#font-select');if(fonts)fonts.innerHTML=fontOptions();preview();}
  });
}catch(error){s.error=error.message;render();}

window.subtitlePrepareExit=async()=>{if(s.busy||s.audioUploadBusy||s.frameJob||s.handoffJob||s.documentBusy||s.aiBusy||s.compareBusy)throw Error('字幕仍有处理或交接任务，请完成后再退出');await save();if(s.dirty)throw Error('字幕仍有输入未保存');};
