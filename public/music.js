import {instrumentPanel,review,feature,replaceFeature} from './music-brief.js';
import {projectDesk} from './music-project.js';
import {analysisProgress} from './music-progress.js';
import {listen} from './music-tones.js';
const $=id=>document.getElementById(id), text=(k,v)=>$(k).textContent=v, html=(k,v)=>$(k).innerHTML=v;
const e=v=>String(v??'').replace(/[&<>"]/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[x]));
const tc=s=>Math.floor(Math.max(0,s)/60).toString().padStart(2,'0')+':'+Math.floor(Math.max(0,s)%60).toString().padStart(2,'0');
const btn=(act,label)=>'<button data-act="'+act+'">'+label+'</button>';
function applyScale(){
 // desk.css cancels outer zoom on this iframe only. Size the document at the user's font setting.
 const frame=window.frameElement;
 if(frame?.id!=='music-workbench')return;
 const scale=parent.getComputedStyle(frame).getPropertyValue('--app-zoom').trim()||'1';
 document.body.style.setProperty('--music-zoom',scale);
}
function theme(){
 const light=parent.document.documentElement.dataset.theme==='light';
 document.documentElement.classList.toggle('light',light);
 document.documentElement.dataset.theme=light?'light':'dark';
 applyScale();
}
theme();
window.addEventListener('resize',applyScale);
window.addEventListener('message',ev=>{if(ev.origin===location.origin&&ev.data?.type==='director-theme')theme()});
const num=n=>(n||0).toLocaleString('zh-CN');let kind='music',lastCheck=0;let info,current,total=0,mode='all',offset=0,similar=null,folder='',request=0,selected=0,msgTimer,watch,seen='',drag=null,stopAt=null,seekOnLoad=0;
const player=new Audio();player.preload='auto';
for(let i=0;i<75;i++){
 const h=4+Math.abs(Math.cos(i*.17))*Math.sin(i/75*Math.PI)*(52+30*Math.cos(i*.63));
 $('introArt').insertAdjacentHTML('beforeend','<rect x="'+(6*i+7)+'" y="'+(80-h)+'" rx="2" width="3.7" height="'+2*h+'" fill="'+(i<38?'#de9868':'#76b2aa')+'"/>')
}
function notify(s){text('toast',s);$('toast').hidden=false;clearTimeout(msgTimer);msgTimer=setTimeout(()=>$('toast').hidden=true,3200)}
function error(err){let m=err.message||String(err);$('notice').hidden=false;text('notice',m);if($('modal').open)text('copied',m)}
async function api(op,data={}){
 const res=await fetch('/api/music/'+op,{method:'POST',headers:{'Content-Type':'application/json','X-Director-Music':'1'},body:JSON.stringify(data)});
 const out=await res.json();if(!res.ok)throw Error(out.error||'音乐服务不可用');return out
}
async function copy(value){
 try{await navigator.clipboard.writeText(value)}catch{
 const box=document.createElement('textarea');box.value=value;($('modal').open?$('body'):document.body).append(box);box.select();let ok=document.execCommand('copy');box.remove();if(!ok){prompt('复制以下文字',value);return}}
 if($('modal').open){let label=$('copied');if(label){label.textContent='已复制';setTimeout(()=>label.textContent='',1800)}}else notify('已复制')
}
function modal(title,body){text('modalTitle',title);html('body',body+'<span id="copied" class="good"></span>');if(!$('modal').open)$('modal').showModal()}
async function refresh(reset=false){
 if(reset)offset=0;
 let id=++request,q=$('query').value.trim();
 const result=await api('search',{mode,kind:mode==='all'?kind:'both',namesOnly:$('scope').value==='names',query:q,offset,folder:mode==='all'?folder:'',...similar});
 if(id!==request)return;
 total=result.total;
 $('kinds').hidden=mode!=='all';
 for(const b of document.querySelectorAll('[data-kind]'))b.classList.toggle('on',b.dataset.kind===kind);
 for(const b of document.querySelectorAll('[data-mode]'))b.classList.toggle('on',b.dataset.mode===mode);
 text('summary',(similar?'相似片段 · '+similar.label+' · ':folder&&mode==='all'?folder.split('/').pop()+' · ':'')+num(total)+' 项'+(result.translation?' · '+result.translation:''));
 html('list',result.items.map(t=>'<button class="track '+(current?.id===t.id?'active':'')+'" data-track="'+t.id+'" data-at="'+t.start+'"><i>'+(t.fav?'★':'♪')+'</i><div><b title="'+e(t.root+' / '+t.folder+' / '+t.name)+'">'+e(t.name)+'</b><small>'+e([t.phase==='pending'?'待分析':t.phase==='failed'?'需核对':'',t.tags[0],t.tags[1],t.bpm?t.bpm+' BPM':'',t.note,t.folder].filter(Boolean).join(' · ')||'待确认')+'</small></div><span>'+(t.phase!=='ready'?'试听':q||similar?'↳ '+tc(t.start):tc(t.duration))+'</span></button>').join('')||'<div class="empty">'+(q||similar?'没有匹配结果。可减少限制或换一种描述。':mode==='all'?'添加音乐目录后，曲目会逐首出现在这里。也可以先分析单个参考文件。':mode==='dupes'?'尚无内容完全相同的文件。':'这里暂时没有记录。')+'</div>');
 text('count',total?(offset+1)+'–'+Math.min(offset+60,total)+' / '+total:'0 项');
 document.querySelector('[data-act=prev]').disabled=offset===0;
 document.querySelector('[data-act=next]').disabled=offset+60>=total;
 if(reset)$('list').scrollTop=0
}
function clearQuery(){similar=null;folder='';$('query').value=''}
function draw(){
 if(!current)return;
 const canvas=$('wave'),w=canvas.width=Math.max(240,canvas.clientWidth*2),h=canvas.height=190,c=canvas.getContext('2d'),wave=current.wave,peak=Math.max(.01,...wave),width=Math.floor(w/6),a=+$('in').value/current.duration,b=+$('out').value/current.duration;
 c.fillStyle='#2a4249';c.fillRect(a*w,0,(b-a)*w,h);
 for(let i=0;i<width;i++){
 let v=0;for(let j=Math.floor(i/width*wave.length);j<Math.ceil((i+1)/width*wave.length);j++)v=Math.max(v,wave[j]||0);
 let amp=Math.max(2,Math.sqrt(v/peak)*80);c.fillStyle=i/width<player.currentTime/current.duration?'#f5ad80':'#8ccaba';c.fillRect(i*6,95-amp,4,amp*2)}
 for(let t of [a,b]){c.fillStyle='#ffe3b7';c.fillRect(w*t,0,2,h)}
 c.fillStyle='#fff';c.fillRect(w*player.currentTime/current.duration,0,3,h);
 text('clock',tc(player.currentTime)+' / '+tc(current.duration))
}
function setRange(start,end){$('in').value=(Math.max(0,start)).toFixed(2);$('out').value=Math.min(end,current.duration).toFixed(2);draw();desk.selection()}
function bounds(){const a=+$('in').value,b=+$('out').value;if(!(0<=a&&a<b&&b<=current.duration+.01))throw Error('请检查入点和出点');return [a,b]}
function seek(t){seekOnLoad=t;if(player.readyState)player.currentTime=t;draw()}
async function play(t,limit=null){stopAt=limit;if(t!=null)seek(t);await player.play()}
player.onloadedmetadata=()=>seek(seekOnLoad);
player.onplay=()=>text('play','Ⅱ 暂停');player.onpause=()=>text('play','▶ 播放');
player.ontimeupdate=()=>{if(stopAt&&player.currentTime>=stopAt-.03){if($('loop').checked&&!$('modal').open)seek(+$('in').value);else{player.pause();stopAt=null}}draw()};
player.onended=()=>{if($('loop').checked&&!$('modal').open)play(+$('in').value,+$('out').value).catch(error)};
player.onerror=()=>{if(current?.online&&player.getAttribute('src'))error(Error('试听解码失败，请确认文件在线并尝试更新索引。'))};
function point(ev){let r=$('wave').getBoundingClientRect();return Math.max(0,Math.min(current.duration,current.duration*(ev.clientX-r.left)/r.width))}
$('wave').onpointerdown=ev=>{drag=point(ev);$('wave').setPointerCapture(ev.pointerId)};
$('wave').onpointermove=ev=>{if(drag==null)return;let t=point(ev);if(Math.abs(t-drag)>.1)setRange(Math.min(drag,t),Math.max(drag,t))};
$('wave').onpointerup=ev=>{if(drag==null)return;let t=point(ev);stopAt=null;seek(Math.abs(t-drag)<.1?t:Math.min(t,drag));drag=null};
$('wave').onpointercancel=()=>drag=null;
$('wave').onkeydown=ev=>{if(['ArrowLeft','ArrowRight'].includes(ev.key))seek(Math.max(0,Math.min(current.duration,player.currentTime+(ev.key==='ArrowLeft'?-3:3))))};
for(const k of ['in','out'])$(k).oninput=()=>{draw();desk.selection()};
window.onresize=draw;
async function openTrack(id,at=0){
 const seq=++selected,t=await api('detail',{id});if(seq!==selected)return;
 player.pause();stopAt=null;current=t;seekOnLoad=at;
 $('intro').hidden=true;$('editor').hidden=false;
 text('name',t.name);text('heart',t.fav?'★ 已收藏':'☆ 收藏');text('type',t.root?'音乐库  /  TRACK':'参考素材  /  REFERENCE');
 text('meta',[t.online?'本机可用':'文件离线或已更改',tc(t.duration),t.metadata,t.path].filter(Boolean).join('  ·  '));
 $('meta').className='path';$('note').value=t.note;html('matches','');
 setRange(at,at?at+10:t.duration);
 player.removeAttribute('src');if(t.online)player.src='/api/music/audio/'+t.id;
 player.load();draw();
 for(const b of document.querySelectorAll('[data-track]'))b.classList.toggle('active',b.dataset.track===id);
 paintTrack(t);
 if(getComputedStyle(document.querySelector('.catalog')).position==='static')$('editor').scrollIntoView({block:'start'})
}
function paintTrack(t){
 const ready=!!t.spans.length;
 document.querySelectorAll('[data-act=report],[data-act=match],[data-act=similar]').forEach(b=>b.disabled=!ready);
 if(t.model!==undefined&&t.model!==2&&ready){
   text('info','旧听感标签待更新，可试听和查原曲。');html('timeline','');html('copies','');
   document.querySelectorAll('[data-act=report],[data-act=similar]').forEach(b=>b.disabled=true);
   return
 }
 if(!ready){
  text('info',t.fault||(!t.online?'文件离线，请接回素材盘。':info.catalog.paused?'后台分析已暂停，可先试听或定位。':'已优先安排这条素材，完成后将显示音色和波形。可先试听、收藏或定位。'));
  html('timeline','');html('copies','');return
 }
 const strongest=t.spans.reduce((a,b)=>a.db>b.db?a:b);
 html('info','<b>响度较高的片段 · '+tc(strongest.start)+'</b><p>'+e(strongest.tags.join(' · ')||'未检出清晰音乐')+'</p><small>下方为快速检索候选。点「解析与 Suno」按所选区间复核乐器。电平为选窗 RMS，起止时间可回听核对。</small>');
 html('timeline',t.spans.map((s,j)=>'<button class="segment" data-segment="'+j+'"><span>'+tc(s.start)+'</span><div>'+e(s.tags.join(' · ')||'近静音')+'<br><small>'+(s.bpm?'约 '+s.bpm+' BPM · ':'')+s.db+' dBFS</small></div><i style="width:'+Math.min(20,Math.max(1,24+s.db/3))+'%"></i>▶</button>').join(''));
 html('copies',(t.copies.length?'<p>相同内容的副本</p>'+t.copies.map(n=>'<small>'+e(n)+'</small><br>').join(''):'')+(!t.root?btn('forget','从参考列表移除'):''));
}
function exact(s){return tc(s)+'.'+String(Math.floor(Math.max(s,0)*100+1e-6)%100).padStart(2,'0')}
function matches(result){
 let body=result.directory?'<p>原声及三条分轨 WAV 已写入本机。当前显示分离音乐，原片起点 '+tc(result.origin)+'。</p>'+btn('reveal','在 Finder 查看三轨'):'';
 body+='<h3>原曲指纹 · '+(result.matches.length?'以下为命中区间，请回听确认':'未找到可靠匹配')+'</h3>';
 for(const m of result.matches)body+='<button class="match" data-track="'+m.id+'" data-at="'+Math.max(0,m.start+m.offset)+'">'+e(m.name)+' · '+e(m.route||'指纹')+'<br><small>参考 '+exact(m.start)+'–'+exact(m.end)+' → 原曲 '+exact(m.start+m.offset)+'–'+exact(m.end+m.offset)+' · '+m.votes+' 个对齐特征</small></button>';
 html('matches','<div class="box">'+body+'</div>')
}
function xmlList(xml){
 const d=new DOMParser().parseFromString(xml,'application/xml');
 if(!d.querySelector('fcpxml')||d.querySelector('parsererror'))throw Error('请选择有效的 .fcpxml 文件');
 const refs=new Set([...d.querySelectorAll('asset-clip[ref],audio[ref],clip [ref]')].map(x=>x.getAttribute('ref')));
 return [...d.querySelectorAll('resources > asset')].filter(x=>refs.has(x.id||x.getAttribute('id'))).flatMap(x=>{
  let raw=x.querySelector('media-rep[kind="original-media"]')?.getAttribute('src')||x.getAttribute('src');
  if(!raw||!raw.startsWith('file:'))return [];
  try{
   const file=decodeURIComponent(new URL(raw).pathname);
   return /\.(mp3|wav|flac|m4a|aac|aiff?|caf|ogg|opus|alac|mp2|mpga|wma|ra)$/i.test(file)?[file]:[]
  }catch{return []}
 })
}
$('xml').onchange=async ev=>{
 try{
 const file=ev.target.files[0];ev.target.value='';if(!file)return;
 if(file.size>40*1024*1024)throw Error('请导出较小范围的 FCPXML');
 const rows=xmlList(await file.text());
 modal('工程音频引用','<p class="small">仅显示工程中直接引用的本地音频，可能包含对白和音效。点击文件名在已登记库里搜索，需比对完整路径确认。</p>'+ (rows.map(path=>'<p class="path"><button data-q="'+e(path.split('/').pop())+'">'+e(path.split('/').pop())+'</button><br>'+e(path)+'</p>').join('')||'<p>未找到直接引用的本地音频。</p>'))
 }catch(err){error(err)}
};
function progressPanel(c){
 $('catalogStatus').hidden=!info.roots.length;
 $('update').disabled=c.scanning;
 $('update').textContent=c.scanning?'正在更新…':'↻ 更新音乐库';
 const about=c.last?new Date(c.last*1000).toLocaleString('zh-CN',{hour12:false}):'';
 const {percent,label}=analysisProgress(c.ready,info.count);
 const ring=$('analysisRing');
 const phase=c.scanning?'核对中':c.paused?'已暂停':!info.count?'等待收录':c.working?'分析中':
   c.pending?'等待分析':c.failed?'需核对':percent===100?'已完成':'等待分析';
 const detail=c.scanning?'正在核对所有子目录…':c.paused?'已保留分析进度':c.working&&c.current?c.current:
   c.pending?'等待下一批分析':c.failed?'部分文件需核对':percent===100?'全部素材已分析':'暂无可分析的素材';
 const length=2*Math.PI*$('analysisArc').r.baseVal.value;
 $('catalogStatus').dataset.paused=String(!!c.paused);
 $('analysisArc').setAttribute('stroke-dasharray',length*(percent??0)/100+' '+length);
 // A round leading mark makes the first few tenths visible. Keep the last gap open.
 $('analysisArc').setAttribute('stroke-linecap',percent>0&&percent<97?'round':'butt');
 text('analysisPercent',label);
 if(percent===null)ring.removeAttribute('aria-valuenow');
 else ring.setAttribute('aria-valuenow',String(percent));
 ring.setAttribute('aria-valuetext',percent===null?'等待收录':label+'，已完成 '+num(c.ready)+' 条，共 '+num(info.count)+' 条');
 text('analysisState',phase);
 text('analysisFile',detail);
 $('analysisFile').title=detail;
 text('catalogCount',num(info.count));
 text('readyCount',num(c.ready));
 text('pendingCount',num(c.pending));
 text('failedCount',num(c.failed));
 text('analysisHold',c.paused?'继续声音分析':'暂停声音分析');
 text('analysisSchedule',c.auto?'每 15 分钟检查子目录':'手动更新');
 const caution=[c.warning,c.refresh?'已保留原曲指纹，正更新 '+num(c.refresh)+' 条旧听感特征。更新期间可继续查原曲。':'',c.review?'有 '+num(c.review)+' 条听感特征待重试。':''].filter(Boolean).join(' ');
 text('analysisWarning',caution);
 $('analysisWarning').hidden=!caution;
 const names={music:'配乐 '+num(c.music),sfx:'音效 '+num(c.sfx),both:'全部 '+num(info.count)};
 for(const b of document.querySelectorAll('[data-kind]'))b.textContent=names[b.dataset.kind];
 if(info.roots.length){
 text('welcome','可按文件名和目录检索，已分析的片段还可按听感搜索。点选待分析的素材可优先处理。'+(c.last?'上次检查 '+about+'。':'正在首次扫描。'));
 }else{text('welcome','添加目录或先分析一段参考音频。素材仅在本机读取。')}
}
let polling=false;
async function poll(){
 if(polling)return;
 polling=true;clearTimeout(watch);
 try{
 const last=info?.job,old=info?.catalog;info=await api('status');const j=info.job,c=info.catalog;
 progressPanel(c);text('scoreJob',j.busy?j.status:j.errors?.at(-1)||'');
 if((current?.phase==='pending'||current?.model===1) && (!lastCheck||Date.now()-lastCheck>4800)){
    lastCheck=Date.now();const t=await api('detail',{id:current.id});
    if(t.id===current?.id&&t.phase!=='pending'&&t.model!==1){current=t;paintTrack(t);draw()}
 }
 html('progress',(info.roots.length?'':'本地库 '+num(info.count)+' 条 · ')+(info.clap?'CLAP 就绪':'缺少检索模型')+' · '+(info.bandit?'BandIt 就绪':'缺少分轨模型')+'　'+e(j.status)+(j.total?' '+j.done+' / '+j.total:'')+(j.busy?btn('pause','暂停'):'')+(j.errors.length?btn('errors','查看提示'):''));
 if(!last||old?.last!==c.last||last?.done!==j.done||((old?.ready!==c.ready||old?.failed!==c.failed||old?.refresh!==c.refresh)&&!similar&&!$('query').value))await refresh();
 if(old?.last&&old.last!==c.last&&!c.scanning){const d=c.changes;notify('目录核对完成 · 新增 '+d.added+' · 变更 '+d.modified+' · 移出 '+d.hidden)}
 if(!j.busy&&j.token&&seen!==j.token){
   seen=j.token;
   if(j.errors.length)error(Error(j.errors.join('\n')));
   if(j.result?.project)await desk.result(j.result,j.token);
   if(j.result?.id){clearQuery();mode='refs';await refresh(true);await openTrack(j.result.id)}
   if(j.op==='scan'){clearQuery();mode='all';await refresh(true)}
   if(j.result?.matches&&j.result.source&&current?.id!==j.result.source)await openTrack(j.result.source);
   if(j.result?.matches&&current)matches(j.result)
 }
 }catch(err){error(err)}finally{polling=false;watch=setTimeout(poll,info?.job.busy||info?.catalog.scanning?1500:5000)}
}
async function task(op,args){
 if(info.job.busy)throw Error('请等待当前任务完成，或先暂停');
 const bridge=window.webkit?.messageHandlers?.musicWorkspace;
 if(bridge&&(op==='reference'||op==='folder')){
   const ticket=await bridge.postMessage({action:op});
   if(!ticket)return;
   args={ticket}
 }
 const res=await api(op,args);if(!res.cancelled){notify('任务已提交');await poll()}
}
function sources(){
 const c=info.catalog,d=c.changes;
 modal('目录与索引','<p class="small">递归检查新子目录，跳过隐藏项目和符号链接。按大小和修改时间检测变动。自动检查在本机后台运行时生效，离线保留索引。暂停分析仍可按文件名检索。</p><p class="small">音效库、音效 氛围、音效素材、SFX 等目录按音效分组，其他文件归入配乐。找不到时切换到「全部」。</p>'+ (c.last?'<div class="box">上次检查 '+new Date(c.last*1000).toLocaleString('zh-CN')+' · '+num(c.dirs)+' 个目录<br>新增 '+num(d.added)+'　变更 '+num(d.modified)+'　移出 '+num(d.hidden)+'　未变 '+num(d.unchanged)+'</div>':'')+btn('folder','添加目录')+' '+btn('scan','立即更新')+' '+btn('watch',c.auto?'关闭自动更新':'开启自动更新')+(c.failed||c.review?' '+btn('failed','查看待核对')+' '+btn('retry','重试失败文件'):'')+info.roots.map((r,i)=>'<div class="box"><small>'+(r.online?'在线':'离线 · 保留已有索引')+'</small><p>'+e(r.path)+'</p><button data-folder="'+i+'">查看此目录</button> <button data-remove="'+i+'">移除目录</button></div>').join(''))
}
function tones(){
 const items=Object.entries(info.lex).slice(0,32);
 modal('认识音色','<p>点击名称在库内找相近片段。▶ 为合成示意，帮助区分拨弦、长音、低音和打击的质感，同类示意会相似，非真实乐器采样。</p><div class="tones">'+items.map(([k,v],i)=>'<div><button data-q="'+e(k)+'">'+e(k)+'<small>'+e(v)+'</small><small>'+['清楚的落键','温润的颗粒','木质拨弦','明亮的延音','整片铺开','高处拉开的长音','低沉绵长','厚实有力','宽广悠远','明亮的号角','带气声的旋律','轻盈透亮','圆润木质','拉弦的吟唱感','流动的拨弦','短促弹挑','清亮琶音','风箱起伏','木质敲击','清脆钟点','金属泛音','温润敲击','轻快扫弦','低音律动','沉稳脉冲','空气般铺底','电子质感','鼓组节拍','规律电子节拍','敲击律动','低沉重击','掌声节拍'][i]+'</small></button><button data-tone="'+i+'">▶ 听质感</button></div>').join('')+'</div>')
}
const common=xs=>[...new Set(xs.filter(Boolean))].sort((a,b)=>xs.filter(x=>x===b).length-xs.filter(x=>x===a).length);
async function report(){
 const [a,b]=bounds(),t=current,parts=t.spans.filter(p=>p.end>a&&p.start<b),pick=i=>common(parts.map(p=>p.tags[i]));
 const tempo=common(parts.map(p=>p.bpm))[0],best=parts.reduce((x,y)=>x.db>y.db?x:y);
 notify('正在本机复核乐器…');
 const data=await api('detail',{id:t.id,instruments:true,start:a,end:b});
 if(current?.id!==t.id||a!==bounds()[0]||b!==bounds()[1])throw Error('选段已改变，请重新解析');
 const result=review(data.instruments);
 const mood=pick(1),style=pick(2),voice=pick(3);
 const arc=common([parts[0].tags[1],best.tags[1],parts.at(-1).tags[1]]);
 const diff=best.db-parts[0].db,tail=best.db-parts.at(-1).db;
 const motion=diff>=4?'后段有比开头更响的段落，适合在此切换画面。':'响度高点与开头较接近，建议回听旋律和节拍寻找转场。';
 const line=parts.map(s=>tc(Math.max(a,s.start))+'–'+tc(Math.min(b,s.end))+'　'+(s.tags.slice(1).join(' · ')||'未判断')+'　'+s.db+' dBFS'+(s.bpm?'　约 '+s.bpm+' BPM':'')).join('\n');
 const role=key=>/鼓|打击|鼓掌/.test(key)?'节拍与重音，留意鼓点是否遮挡解说':/低音|贝斯/.test(key)?'低频支撑，留意推进感':/铺底|弦乐/.test(key)?'可能用于铺开空间和衔接转场':'可能承载旋律或点缀，留意与人声的重叠';
 const guide=result.entries.map(({key,start})=>key+' · 回听 '+exact(start)+' · '+role(key)).join('\n');
 const body=[t.name+'　'+tc(a)+'–'+tc(b),t.path,'','参考音乐解析 · 模型候选，须回听确认',result.summary,'风格　'+(style[0]||'未定'),'情绪　'+(mood.slice(0,3).join('、')||'待确认'),'人声　'+(voice.join('、')||'待确认')+'（混音中的人声和歌唱可能混淆）','速度　'+(tempo?'约 '+tempo+' BPM，可能为倍速或半速':'未确定'),'','按候选音色回听（编曲作用为建议）',guide,'','选段内较响窗口起于 '+tc(Math.max(a,best.start))+'，平均电平 '+best.db+' dBFS。'+motion+(tail>=4?'末段已经回落，可考虑落片名。':''),'时间线按重叠分析窗显示，选区边界可能包含相邻声音。','',line,'',t.note?'人工标记　'+t.note:''].join('\n');
 const en=keys=>keys.map(x=>info.lex[x]).filter(Boolean).join(', ');
 const base=[en(style.slice(0,1)),tempo?tempo+' BPM':'',en(arc)].filter(Boolean).join(', ');
 const build=(diff>=4?'Start sparse, then build gradually toward a dynamic peak. ':'Keep a steady dynamic contour. ')+(tail>=4?'Pull back for a soft ending. ':'');
 modal('选段解析与 Suno 创作单','<div id="reportTimbre" class="instrumentReview"></div><h3>导演回听报告</h3><textarea id="reportText" rows="10"></textarea><p class="small">报告文字可手改。请在上方调整配器，自动同步英文 A、B 两版。</p><h3>Custom · 目标人声</h3><select id="vocal"><option value="">纯音乐 · Instrumental 开启</option><option value="female lead singing">女声演唱</option><option value="male lead singing">男声演唱</option><option value="wordless choir">无词合唱</option></select><h3>A · 保留参考走向</h3><textarea rows="4" id="A"></textarea>'+btn('A','复制 Styles A')+'<h3>B · 给解说留空间</h3><textarea rows="4" id="B"></textarea>'+btn('B','复制 Styles B')+'<h3>Advanced Options → Exclude</h3><textarea id="X" rows="2"></textarea>'+btn('X','复制排除项')+' '+btn('document','复制全部')+' '+btn('export','导出 TXT 到本机')+'<p class="small">不会把文件发给 Suno。纯配乐请留空歌词。生成后检查段落时长、旁白空间和收尾。</p>');
 const legacyKey='report-'+t.id+'-'+t.stamp+'-'+a+'-'+b;
 const draftKey='instruments-v1-'+legacyKey;
 let picks=[];
 $('reportText').value=body;
 $('A').value=(base||'Original score')+'. '+build+'Write a new melodic motif with a clear ending.';
 $('B').value=(base||'Original score')+'. '+build+'Use sparse midrange phrases, soft attacks and long rests to leave space for voice-over.';
 const exclusion='spoken narration, dialogue, environmental sound effects';
 $('X').value='singing, choir, humming, '+exclusion;
 let prior='';
 $('vocal').onchange=()=>{const v=$('vocal').value;for(const k of ['A','B']){if(prior)$(k).value=$(k).value.replace(prior,'');if(v)$(k).value+=' '+v+'.'}
 prior=v?' '+v+'.':'';$('X').value=(v?'':'singing, choir, humming, ')+exclusion;saveDraft()}
 const fields=['reportText','vocal','A','B','X'];
 function saveDraft(){try{localStorage.setItem(draftKey,JSON.stringify({values:fields.map(k=>$(k).value),picks}))}catch{text('copied','本地存储空间不足，请手动导出')}}
 try{const saved=JSON.parse(localStorage.getItem(draftKey));if(saved){picks=saved.picks;fields.forEach((k,i)=>$(k).value=saved.values[i]);prior=$('vocal').value?' '+$('vocal').value+'.':''}}catch{}
 fields.forEach(k=>$(k).oninput=saveDraft);
 function show(){
   instrumentPanel($('reportTimbre'),data.instruments,info.lex,picks,names=>{
     for(const id of ['A','B'])$(id).value=replaceFeature($(id).value,feature(picks,info.lex),feature(names,info.lex));
     picks=names;show();saveDraft()
   },x=>{if(current?.id===t.id)play(x.start,x.end).catch(err=>notify(err.message))});
 }
 show();
 try{
   const old=JSON.parse(localStorage.getItem(legacyKey));
   if(Array.isArray(old)){
     const box=document.createElement('details'),title=document.createElement('summary'),preview=document.createElement('pre');
     title.textContent='查看旧版草稿 · 配器未核实，仅供查阅';
     preview.textContent=old.join('\n');preview.style.whiteSpace='pre-wrap';
     box.append(title,preview);$('reportTimbre').after(box)
   }
 }catch{}

}
function doc(){return [$('reportText').value,$('reportTimbre').querySelector('strong').textContent,'Suno Custom','Instrumental '+($('vocal').value?'OFF · '+$('vocal').value:'ON · Lyrics 留空'),'Styles A',$('A').value,'Styles B',$('B').value,'Exclude',$('X').value].join('\n\n')}
async function act(k){
 switch(k){
 case 'play':if(!player.paused)return player.pause();return play(null,$('loop').checked?bounds()[1]:null);
 case 'range':return play(...bounds());
 case 'reset':stopAt=null;setRange(0,current.duration);return;
 case 'path':return copy(current.path);
 case 'fcpxml':{const [start,end]=bounds();await api('fcpxml',{id:current.id,start,end});return notify('已生成选段文件，可从 Finder 导入 Final Cut')}
 case 'copyTime':return copy(current.path+'  '+bounds().map(n=>n.toFixed(2)+'s').join(' – '));
 case 'fav':await api('edit',{id:current.id,fav:!current.fav});current.fav=!current.fav;text('heart',current.fav?'★ 已收藏':'☆ 收藏');return refresh();
 case 'note':await api('edit',{id:current.id,note:$('note').value});current.note=$('note').value;notify('标记已保存');return refresh();
 case 'reveal':return api('reveal',{id:current.id});
 case 'similar':clearQuery();mode='all';kind='both';similar={similar:current.id,at:bounds()[0],until:bounds()[1],label:current.name};await refresh(true);$('summary').scrollIntoView({block:'nearest'});return;
 case 'pause':await api('pause');return notify('已请求暂停，将在当前计算窗口结束后停止');
 case 'xml':return $('xml').click();
 case 'sources':return sources();
 case 'hold':await api('hold',{paused:!info.catalog.paused});await poll();return;
 case 'watch':await api('watch',{enabled:!info.catalog.auto});$('modal').close();await poll();return;
 case 'retry':await api('retry');$('modal').close();await poll();return;
 case 'failed':clearQuery();mode='failed';$('modal').close();return refresh(true);
 case 'tones':return tones();
 case 'close':return $('modal').close();
 case 'errors':return modal('任务提示',info.job.errors.map(x=>'<p>'+e(x)+'</p>').join(''));
 case 'scan':case 'folder':case 'reference':$('modal').close();return task(k,{});
 case 'match':return task(k,{id:current.id});
 case 'split':{const [start,end]=bounds();if(end-start>180.01)throw Error('请先拖选 180 秒以内的片段');if(confirm('分离 '+(end-start).toFixed(1)+' 秒为音乐、对白、音效原声及三条分轨 WAV？本机 CPU 计算可能需要数分钟，完成后自动重试原曲匹配。'))return task(k,{id:current.id,start,end});return}
 case 'forget':await api('forget',{id:current.id});player.pause();current=null;$('editor').hidden=true;$('intro').hidden=false;return refresh(true);
 case 'prev':case 'next':offset=Math.max(0,offset+(k==='prev'?-60:60));await refresh();$('list').scrollTop=0;return;
 case 'report':return report();
 case 'A':case 'B':case 'X':return copy($(k).value);
 case 'document':return copy(doc());
 case 'export':{const r=await api('export',{text:doc()});text('copied','已保存 '+r.path);return}
 }
}
document.addEventListener('click',async ev=>{
 const b=ev.target.closest('button');if(!b||b.form)return;
 $('notice').hidden=true;const d=b.dataset;
 try{
 if(d.tone!=null){player.pause();return await listen(+d.tone)}
 if(d.act)return await act(d.act);
 if(d.kind){kind=d.kind;similar=null;return await refresh(true)}
 if(d.q||d.mode||d.folder!=null){
   $('modal').close();clearQuery();mode=d.mode||'all';if(d.q){$('scope').value='mixed';$('query').value=d.q}if(d.folder!=null){kind='both';folder=info.roots[d.folder].path}
   return await refresh(true)}
 if(d.remove!=null){if(!confirm('从音乐库隐藏这个目录？原文件不会删除。'))return;
    await api('forget',{root:info.roots[d.remove].path});$('modal').close();clearQuery();player.pause();current=null;$('intro').hidden=false;$('editor').hidden=true;await poll();return await refresh(true)}
 if(d.track){await openTrack(d.track,+d.at);if(current?.online)try{await play(+d.at)}catch(err){if(err.name!=='NotAllowedError'&&err.name!=='AbortError')throw err};return}
 if(d.segment!=null){const s=current.spans[+d.segment];setRange(s.start,s.end);await play(s.start,s.end)}
 }catch(err){error(err)}
});
$('scope').onchange=()=>{similar=null;refresh(true).catch(error)};
$('find').onsubmit=ev=>{ev.preventDefault();similar=null;mode='all';refresh(true).catch(error)};
$('query').onsearch=()=>{if(!$('query').value){similar=null;refresh(true).catch(error)}};
const desk=projectDesk({api,$,e,notify,current:()=>current,bounds,openTrack,task,info:()=>info,copy,play,player});
window.addEventListener('pagehide',()=>player.pause());
poll();
