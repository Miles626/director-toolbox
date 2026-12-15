const $=s=>document.querySelector(s);let project=null,busy=false,audioStart=null,folderChosen=false,choiceSequence=0;
async function api(endpoint,body){const r=await fetch('/api/subtitles'+endpoint,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});const data=await r.json();if(!r.ok)throw Error(data.error||'交接失败');return data;}
function message(text){$('#status').textContent=text;}
function lock(value){busy=value;for(const id of ['send-frame','send-audio','return-subtitles','project','refresh','delete-project'])$('#'+id).disabled=value||(!project&&['send-frame','return-subtitles','delete-project'].includes(id));}
function confirmHistory(text){return new Promise(resolve=>{const dialog=$('#history-confirm');$('#history-question').textContent=text;const done=value=>{dialog.close();dialog.oncancel=null;resolve(value);};$('#history-no').onclick=()=>done(false);$('#history-yes').onclick=()=>done(true);dialog.oncancel=event=>{event.preventDefault();done(false);};dialog.showModal();});}
async function deleteProject(){if(busy||!project)return;const p=project;if(!await confirmHistory(`将字幕工程“${p.name}”移到回收站？\n可在字幕工作台恢复，不删除原素材、FCP 工程或时间线字幕。`))return;lock(true);try{await api('/projects/'+p.id+'/lifecycle',{state:'trashed',baseRevision:p.revision});localStorage.removeItem('director-subtitle-bridge-selected-v2');$('#project').value='';project=null;lock(false);await refresh();message('字幕工程已移到回收站；磁盘原件与 FCP 未改动，可在工作台恢复。');}finally{lock(false);}}
function historyRows(folders){const container=$('#workspace-history');container.replaceChildren();for(const folder of folders){const row=document.createElement('div');row.className='history-row';const label=document.createElement('span');label.textContent=folder;const remove=document.createElement('button');remove.type='button';remove.textContent='移除记录';remove.addEventListener('click',safe(async()=>{if(busy)return;if(!await confirmHistory(`仅移除目录记录？\n${folder}\n\n该目录的字幕工程将从列表隐藏，磁盘文件全部保留；重新登记目录即可找回。`))return;lock(true);remove.disabled=true;try{await api('/workspaces/forget',{folder});project=null;$('#project').value='';localStorage.removeItem('director-subtitle-bridge-selected-v2');lock(false);await refresh();message('已移除目录记录，没有删除磁盘文件。');}finally{lock(false);remove.disabled=false;}}));row.append(label,remove);container.append(row);}}
function folderMode(mode){if(!audioStart||folderChosen)return;folderChosen=true;for(const id of ['folder-auto','folder-manual','folder-cancel'])$('#'+id).disabled=true;window.webkit.messageHandlers.subtitleAudioStart.postMessage({...audioStart,mode});message(mode==='manual'?'请在系统文件夹选择窗口选择或新建影片文件夹；不需要在工作台建立工程。':mode==='cancel'?'正在取消本次发送…':'正在所示目录建立字幕工程，接下来请核对音频导出确认窗口。');}
async function audio(){
  if(busy)return;lock(true);folderChosen=false;$('#audio-folder').hidden=true;
  try{
    const native=window.webkit?.messageHandlers?.subtitleAudioStart;if(!native)throw Error('请退出并重新打开 Final Cut，以加载新版导演工具箱扩展');
    const job=audioStart=await api('/audio-starts',{});native.postMessage(job);message('正在核对当前 FCP 项目与资源库位置。接下来直接在本面板确定字幕目录，不打开工作台。');
    for(let i=0;i<800;i++){
      await new Promise(r=>setTimeout(r,1500));const r=await api('/audio-starts/'+job.id,{action:'status',token:job.token});
      if(['failed','cancelled'].includes(r.state))throw Error(r.error||'已取消本次发送');
      if(r.state==='folder'&&!folderChosen){
        $('#audio-folder').hidden=false;$('#audio-source').textContent=r.sourceName;$('#folder-note').textContent=r.message;
        $('#audio-path').textContent=r.automaticFolder?`${r.automaticFolder}/字幕`:'无法自动确定，请手动选择影片文件夹';
        $('#folder-auto').disabled=!r.automaticFolder;$('#folder-auto').textContent=r.boundFolder?'使用此目录并继续':'自动创建并继续';$('#folder-manual').disabled=false;$('#folder-cancel').disabled=false;
        $('#folder-forget').hidden=!r.boundFolder;
        message('请在上方选择保存方式。确认前不会新建字幕目录或字幕工程。');
      }
      if(r.audio){
        $('#audio-folder').hidden=true;
        const state=await api('/audio-jobs/'+r.audio.id,{action:'status',token:r.audio.token,projectId:r.audio.projectId});
        if(state.state==='ready'){lock(false);await refresh(r.audio.projectId);message(`音频已接收，字幕目录：${r.workspace}/字幕。已打开工作台，可继续识别与校对。`);return;}
        if(['failed','cancelled','manual'].includes(state.state))throw Error(state.error||state.message||'自动导出未完成，请查看导演工具箱的音频接收提示，可手动导出接续');
      }
    }
    if(!folderChosen)folderMode('cancel');throw Error('等待超时，请核对 Final Cut 或导演工具箱提示后重试');
  }finally{audioStart=null;$('#audio-folder').hidden=true;lock(false);}
}
async function choose(){const id=$('#project').value,sequence=++choiceSequence;project=null;lock(true);try{const next=id?await api('/projects/'+id):null;if(sequence!==choiceSequence||$('#project').value!==id)return;project=next;if(project){localStorage.setItem('director-subtitle-bridge-selected-v2',id);$('#project-info').textContent=`${project.cues.length} 句 · V${project.revision} · ${project.width}×${project.height} / ${project.fps}p\n来源：${project.sourceName||'尚未设置'}`;}else $('#project-info').textContent='新项目直接点击“发送音频”。已有工程请明确选择，不会默认选中历史测试工程。';}finally{if(sequence===choiceSequence)lock(false);}}
async function refresh(preferred){if(busy)return;const data=await api('/projects'),old=preferred||$('#project').value||localStorage.getItem('director-subtitle-bridge-selected-v2');data.projects=data.projects.filter(p=>!p.state||p.state==='active');const blank=document.createElement('option');blank.value='';blank.textContent='请选择对应的字幕工程…';$('#project').replaceChildren(blank,...data.projects.map(p=>{const o=document.createElement('option');o.value=p.id;o.textContent=`${p.name} · ${p.cueCount} 句 · V${p.revision}`;return o;}));historyRows(data.workspaces||[]);if(data.projects.some(p=>p.id===old))$('#project').value=old;await choose();if(data.warnings?.length)message(data.warnings.join('\n'));}
async function frame(){if(busy)return;if(!project)throw Error('请先选择接收工程');project=await api('/projects/'+project.id);lock(true);try{const job=await api('/frame-jobs',{projectId:project.id,baseRevision:project.revision});const bridge=window.webkit?.messageHandlers?.subtitleFrameExport;if(!bridge)throw Error('请从 Final Cut 的导演工具箱扩展打开此面板');bridge.postMessage(job);message('请核对弹出的项目与播放头确认窗口。');for(let i=0;i<125;i++){await new Promise(r=>setTimeout(r,1500));const r=await api('/frame-jobs/'+job.id,{action:'status',token:job.token});if(r.state==='ready'){message('当前项目画面已收到，可返回独立工作台对位字幕。');return;}if(['failed','cancelled'].includes(r.state))throw Error(r.error||'已取消，原画面未改变');}throw Error('取帧等待超时，请核对 FCP 或工具箱提示');}finally{lock(false);}}
async function handoff(){if(busy)return;if(!project)throw Error('请先选择字幕工程');project=await api('/projects/'+project.id);lock(true);try{const bridge=window.webkit?.messageHandlers?.subtitleHandoff;if(!bridge)throw Error('请从 Final Cut 的字幕交接面板操作');const job=await api('/handoff-jobs',{projectId:project.id,baseRevision:project.revision,mode:'titles'});bridge.postMessage(job);message('请核对来源项目。只添加独立字幕，不带视频和遮幅；已有字幕时只显示状态，不重复添加。');for(let i=0;i<210;i++){await new Promise(r=>setTimeout(r,1500));const r=await api('/handoff-jobs/'+job.id,{action:'status',token:job.token});if(r.state==='ready'){message(`已向“${r.targetProject}”加入 ${r.cueCount} 个独立标题；逐句时间、原视频与遮幅交接核验通过。 ${(r.verification?.warnings||[]).join('；')}`);return;}if(r.state==='needs-review'){message(r.message);return;}if(['failed','cancelled'].includes(r.state))throw Error(r.error||'发送字幕已取消');}throw Error('发送等待超时，请先检查 FCP，不要直接重复发送');}finally{lock(false);}}
const safe=fn=>()=>fn().catch(e=>{lock(false);message(e.message);});
$('#send-audio').addEventListener('click',safe(audio));
for(const mode of ['auto','manual','cancel'])$('#folder-'+mode).addEventListener('click',safe(async()=>folderMode(mode)));
$('#project').addEventListener('change',safe(choose));$('#refresh').addEventListener('click',safe(refresh));$('#send-frame').addEventListener('click',safe(frame));$('#return-subtitles').addEventListener('click',safe(handoff));window.subtitleRequestCurrentFrame=safe(frame);safe(refresh)();
$('#delete-project').addEventListener('click',safe(deleteProject));
$('#folder-forget').addEventListener('click',safe(async()=>{if(!audioStart||folderChosen)return;if(await confirmHistory('清除当前 FCP 项目的上次目录记忆？不删除任何目录或字幕工程。'))await api('/audio-starts/'+audioStart.id,{action:'forget-folder',token:audioStart.token});}));
