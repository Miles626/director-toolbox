import {makeRound,sheet,rmsGain,validMix} from './music-rounds.js';
import {instrumentPanel,feature,replaceFeature,windowOf,conflicts,summarize,accents,styleGuide} from './music-brief.js';
export function projectDesk({api,$,e,notify,current,bounds,openTrack,task,info,copy,play,player}){
 const panel=$('scoreDesk');
 let project=null,key='',timer,busy=false,last='',saving=false,dirty=false,working=false;
 const call=(action,extra={})=>api('project',{action,id:project?.id,key,...extra});
 const status=s=>{text('scoreState',s);if(panel.getBoundingClientRect().top < -150&&!panel.hidden)notify(s)};
 function page(i){
   for(const el of panel.querySelectorAll('[data-page]'))el.hidden=Number(el.dataset.page)!==i;
   for(const b of $('scoreTabs').children)b.classList.toggle('on',Number(b.dataset.tab)===i);
 }
 ;['参考查曲','关键句','创作单','网页交接','候选对听'].forEach((label,i)=>{
    const b=document.createElement('button');b.dataset.tab=i;b.textContent=label;b.onclick=ev=>{ev.stopPropagation();page(i)};
    $('scoreTabs').append(b)
 });
 page(0);
 $('jumpTrack').onclick=()=>$(current()?'editor':'find').scrollIntoView({block:'start'});
 const text=(id,s)=>$(id).textContent=s;
 const fields=()=>Array.from(panel.querySelectorAll('[data-note]'));
 const note=id=>$(id).value.trim();
 const click=(id,fn)=>$(id).onclick=async ev=>{
   ev.stopPropagation();
   if(saving||writing){status('正在保存，请稍后操作');return}
   saving=true;$('scoreSelect').disabled=true;const el=ev.currentTarget;el.disabled=true;
   try{await fn()}catch(err){status(err.message)}finally{saving=false;$('scoreSelect').disabled=false;el.disabled=false}
 };
 function offline(){
   $('chatInfo').hidden=false;clearTimeout(timer);key='';last='';working=false;
   $('chatTools').hidden=true;$('connectScore').hidden=false;
   text('chatStatus','仅在 ChatGPT 已运行时连接，需手动打开。不代开，不自动重发。')
 }
 async function disconnect(){
   if(working)throw Error('请先结束当前回合');
   if(key)await call('disconnect').catch(()=>{});
   offline();
 }
 function showProject(){
   $('deskContent').hidden=!project;$('saveScore').hidden=!project;
   if(!project)return;
   text('binding',project.thread?.title||'尚未绑定对话');
   $('boundChat').hidden=!!project.thread;$('talk').hidden=!project.thread;
   $('linkHits').replaceChildren();$('threadTerm').value='';$('historyScore').replaceChildren();
   for(const el of fields())el.value=project.notes[el.id]??el.defaultValue??el.options?.[0]?.value??'';
   last='';dirty=false;
   stopCue();paintInstruments();showRounds();showSongs();phrases();warn();renderLocal();
 }
 async function choose(id){
   if(dirty)await save();
   await disconnect();page(0);
   project=id?await call('get',{id}):null;
   showProject();$('scoreSelect').value=id||'';status(project?'项目已载入 · 本地保存':'先新建一个配乐项目');
   localStorage.setItem('music-project',id||'')
 }
 async function list(wanted){
   const data=await call('list');
   $('scoreSelect').replaceChildren(...data.projects.map(p=>new Option(p.title,p.id)));
   await choose(data.projects.find(p=>p.id===wanted)?.id||data.projects[0]?.id);
   if(!data.available)text('chatStatus','请手动打开 ChatGPT 后连接。离线仍可使用本地功能。')
 }
 async function save(){
   if(!project)return;
   for(const el of fields())project.notes[el.id]=el.value;
   const snapshot=JSON.stringify(project.notes);
   const origin=project;const saved=await call('save',{revision:project.revision,notes:project.notes});if(project!==origin)return;
   project.revision=saved.revision;dirty=JSON.stringify(project.notes)!==snapshot||fields().some(el=>project.notes[el.id]!==el.value);
   status(dirty?'有未保存的编辑':'已保存到本机')
 }
 async function sync(){
   if(!key||busy)return;
   if(writing){clearTimeout(timer);timer=setTimeout(sync,800);return}
   busy=true;clearTimeout(timer);
   const sid=key;
   try{
     const r=await call('listen');if(sid!==key)return;
     last=r.last||'';working=!!r.busy;
     const h=$('historyScore'),near=h.scrollHeight-h.clientHeight-h.scrollTop<48;
     const rows=r.messages.map(m=>'<div><strong>'+e(m.role)+'</strong><p>'+e(m.text)+'</p></div>').join('');
     const html=rows+(r.live?'<p>'+e(r.live)+'</p>':'');
     if(h.innerHTML!==html){h.innerHTML=html;if(near)h.scrollTop=h.scrollHeight}
     $('chatInfo').hidden=!!project.thread;text('chatStatus',r.error|| (working?'Codex 正在回复…':'已连接 · 仅发送下方确认过的文字'));
     $('cancelScore').hidden=!working;
     $('sendScore').disabled=working;
   }catch(err){
     if(sid!==key)return;
     if(!err.message.includes('正在同步')){offline();status(err.message+' · 请手动重连并核对历史')}
   }finally{
     busy=false;if(key&&!panel.hidden)timer=setTimeout(sync,working?1200:7000)
   }
 }
 panel.addEventListener('input',ev=>{if(ev.target.hasAttribute('data-note')){dirty=true;status('有未保存的编辑')}});
 let writing=false;
 const autosave=setInterval(async()=>{
   if(!project||!dirty||saving||busy||writing||panel.hidden)return;
   writing=true;
   try{await save()}catch(err){status(err.message)}finally{writing=false}
 },3500);
 window.addEventListener('pagehide',()=>clearInterval(autosave));
 click('scoreToggle',async()=>{
   panel.hidden=!panel.hidden;
   if(!panel.hidden){
     if(!project)await list(localStorage.getItem('music-project'));
     if(key)await sync();
     panel.scrollIntoView({block:'nearest'})
   }else{stopCue();clearTimeout(timer);if(dirty)await save()}
 });
 click('scoreAdd',async()=>{
   const title=note('scoreTitle');if(!title)throw Error('请输入影片名称');
   if(working)throw Error('请先结束当前回合');
   const p=await call('create',{title});$('scoreTitle').value='';await list(p.id)
 });
 $('scoreSelect').onchange=async ev=>{
   try{if(saving||busy||writing)throw Error('正在同步，请稍后切换');saving=true;ev.target.disabled=true;await choose(ev.target.value)}
   catch(err){ev.target.value=project?.id||'';status(err.message)}finally{saving=false;ev.target.disabled=false}
 };
 click('saveScore',save);
 click('connectScore',async()=>{
   key=(await call('connect')).key;
   $('chatTools').hidden=false;$('connectScore').hidden=true;status('已连接当前项目');await sync()
 });
 click('disconnectScore',disconnect);
 click('newScoreThread',async()=>{if(dirty)await save();project=await call('newChat');showProject();await sync()});
 click('unlinkScore',async()=>{
   if(!confirm('仅解除本项目绑定，保留 Codex 原对话？'))return;
   if(dirty)await save();project=await call('unbind',{revision:project.revision});offline();showProject()
 });
 click('findScore',async()=>{
   const {options}=await call('find',{term:note('threadTerm')});
   $('linkHits').replaceChildren();
   for(const row of options){
     const b=document.createElement('button');b.textContent=row.title+' · '+row.id.slice(-6);b.disabled=!row.ready;
     b.onclick=async ev=>{
       ev.stopPropagation();
       if(!confirm('确认将本项目关联到「'+row.title+'」并读取最近 20 轮对话？'))return;
       try{if(dirty)await save();project=await call('bind',{thread:row.id});showProject();await sync()}catch(err){status(err.message)}
     };
     $('linkHits').append(b)
   }
   if(!options.length)text('linkHits','未找到匹配对话')
 });
 click('sendScore',async()=>{
   if(working)throw Error('请等待当前回合完成');
   if(project.notes.checkDraft&&note('chatDraft')&&!confirm('配器已更新，请确认这份旧对话草稿仍适用。'))return;
   if(dirty)await save();
   const input=note('chatDraft');if(!input)throw Error('请输入消息');
   const r=await call('send',{text:input,last,thread:project.thread.id,token:crypto.randomUUID()});
   project.revision=r.revision;working=true;
   if(note('chatDraft')===input){$('chatDraft').value='';project.notes.chatDraft='';dirty=true;await save()}
   await sync()
 });
 click('checkScore',sync);
 click('cancelScore',async()=>{await call('stopChat');await sync()});
 window.addEventListener('pagehide',()=>{clearTimeout(timer);if(key&&!working)call('disconnect').catch(()=>{})});
 function showRounds(){
   const rows=project.notes.rounds||[],list=$('roundList');
   $('canSpend').checked=false;$('canUpload').checked=false;
   $('pickRound').replaceChildren(new Option('本地备选','0'),...rows.map(r=>new Option('第 '+r.number+' 轮 · '+r.mode,r.number)));
   $('pickRound').value=String(rows.length);
   list.replaceChildren();
   for(const r of rows.slice().reverse()){
     const box=document.createElement('details');
     box.innerHTML='<summary>第 '+r.number+' 轮 · '+e(r.state)+' · '+e(r.mode)+' · '+e(r.seconds)+' 秒</summary><p class="pre">'+e(sheet(r))+'</p><button>复制交接单</button> <select aria-label="核对结果"></select><label>下载次数 <input type="number" min="0" max="999" value="'+(Number(r.downloads)||0)+'"></label>';
     const state=box.querySelector('select');
     for(const t of ['待核对','已附候选','已在曲库确认','未提交 / 已取消'])state.add(new Option(t,t));
     state.value=r.state;box.open=r===rows.at(-1);
     box.querySelector('button').onclick=()=>copy(sheet(r)).catch(err=>status(err.message));
     box.querySelector('input').onchange=ev=>{r.downloads=Math.max(0,Number(ev.target.value));dirty=true};
     state.onchange=async()=>{
       if(!confirm('确认已核对 Suno 网页状态？这里只更新本机记录。')){state.value=r.state;return}
       r.state=state.value;dirty=true;try{await save();showRounds()}catch(err){status(err.message)}
     };
     list.append(box)
   }
 }
 click('packScore',async()=>{
   checkStyle();if(warn().length){page(2);throw Error('请先解决试排冲突')}
   const rows=project.notes.rounds??=[];
   const ref=project.notes.reference;
   const r=makeRound({mode:note('genMode'),model:note('genModel'),prompt:note('stylesScore'),exclude:note('excludeScore'),levels:['audioPower','stylePower','variation'].map(k=>note(k)?Number(note(k)):NaN),seconds:+note('goalScore'),authorized:$('canUpload').checked,spend:$('canSpend').checked,existing:note('oldUpload'),reference:ref?{name:ref.name,origin:ref.origin,end:ref.end,id:ref.id}:null,change:note('changeOne'),cue:note('cueLine'),target:needs(),avoid:note('avoid')},rows);
   rows.push(r);dirty=true;await save();showRounds();status('已保存第 '+r.number+' 轮。请在网页完成操作，尚未上传或生成。')
 });
 function chosen(){
   const t=current();if(!t?.online||!t.duration||!/\.(mp3|wav|m4a|aac|ogg|flac|aiff?|opus|caf|wma|alac|mp2|mpga|ra)$/i.test(t.name))throw Error('请先在下方选择可试听的本地音频');
   if(t.duration>900)throw Error('对听请先截取 15 分钟以内的片段');
   return {id:t.id,name:t.name,duration:t.duration,digest:t.digest}
 }
 click('useVoice',async()=>{project.notes.voice=chosen();await save();showSongs()});
 click('resetVoice',async()=>{delete project.notes.voice;await save();showSongs()});
 click('addCandidate',async()=>{
   const songs=project.notes.songs??=[],t=chosen();
   if(songs.some(x=>x.id===t.id||t.digest&&t.digest===x.digest||note('songLink')&&x.link===note('songLink')))throw Error('这条音频或链接已在候选中');
   const number=+note('pickRound'),round=project.notes.rounds?.[number-1];
   songs.push({...t,number,link:note('songLink'),target:round?.seconds||+note('goalScore'),heard:[],offset:0});
   if(round&&note('songLink'))round.state='已附候选';
   $('songLink').value='';dirty=true;await save();showSongs();showRounds()
 });
 let voices=[];
 function stopAll(){
   for(const src of voices)try{src.stop()}catch{}
   voices=[];text('mixRead','')
 }
 async function compare(song,full=false){
   player.pause();stopCue();const seq=playSeq;
   const [a,b]=full?[0,song.duration]:cue(),offset=full?0:song.offset||0;
   const withVoice=!full&&$('mixVoice').checked,voice=project.notes.voice;
   cx??=new AudioContext();await cx.resume();
   const music=await audioBuffer(song.id);
   const [start,end]=validMix(a,b,offset,music.duration);
   const speech=withVoice?await audioBuffer(voice?.id||ref().stems.speech):null;
   if(speech)validMix(a,b,0,speech.duration);
   if(seq!==playSeq)return;
   const now=cx.currentTime+.05;
   function startSource(buf,gain,from,to){
     const src=cx.createBufferSource(),amp=cx.createGain();
     src.buffer=buf;src.loop=!full;src.loopStart=from;src.loopEnd=to;
     amp.gain.value=gain;src.connect(amp);amp.connect(cx.destination);
     src.start(now,from);voices.push(src);return src
   }
   const src=startSource(music,rmsGain(music,start,end),start,end);
   if(speech)startSource(speech,.65,a,b);
   text('mixRead',song.name+' · '+start.toFixed(1)+'–'+end.toFixed(1)+' 秒'+(speech?' · 同一句旁白':' · 纯乐'));
   if(song.heard){
     const log=()=>{
       const elapsed=Math.min(end-start,Math.max(0,cx.currentTime-now));
       if(elapsed<.15||!project?.notes.songs?.includes(song))return;
       song.heard.push([+start.toFixed(1),+(start+elapsed).toFixed(1)]);song.heard=song.heard.slice(-24);
       dirty=true;const el=$('heard'+song.id);if(el)el.textContent=heard(song);
       status('已记录本次试听范围，请保存项目')
     };
     src.onended=log
   }
 }
 const heard=s=>'已听区间（秒）　'+(s.heard.map(v=>v.join('–')).join('、')||'暂无');
 click('mixRef',()=>compare({id:ref().id,name:'参考音乐'}));
 click('endMix',stopCue);
 function showSongs(){
   text('voiceInfo',project.notes.voice?'目标干声 · '+project.notes.voice.name+'（从选段零点对齐）':'参考片对白 · 仅供内部对照');
   $('candidates').replaceChildren();
   for(const s of project.notes.songs||[]){
     const box=document.createElement('div');box.className='box';
     box.innerHTML='<strong>'+e(s.name)+'</strong> · '+(s.number?'第 '+s.number+' 轮':'本地备选')+
       '<p>目标 '+Number(s.target)+' 秒 / 实际 '+s.duration.toFixed(2)+' 秒 · '+e(s.link||'未填链接')+'</p><small id="heard'+s.id+'">'+e(heard(s))+'</small>'+
       '<div class="row"><button data-use="cue">关键句</button><button data-use="full">整首</button><button data-use="view">在轨道查看</button><label>偏移秒 <input type="number" step=".1" value="'+Number(s.offset)+'"></label></div>'+
       '<div class="row"><label><input type="checkbox" data-mark="arc"> 保留整体走向</label><label><input type="checkbox" data-mark="beat"> 保留局部重音</label><label><input type="checkbox" data-mark="final"> 导演选定</label></div>'+
       '<textarea rows="2" placeholder="导演原话、保留什么、下轮只改什么"></textarea>'+
       '<div class="row"><button data-use="save">保存反馈</button><button data-use="next">带入下一轮</button><button data-use="collect">复制入库</button></div>';
     const input=box.querySelector('input[type=number]');input.oninput=()=>{s.offset=+input.value;dirty=true};
     for(const c of box.querySelectorAll('[data-mark]')){
       c.checked=!!s[c.dataset.mark];c.onchange=()=>{s[c.dataset.mark]=c.checked;dirty=true}
     }
     const ta=box.querySelector('textarea');ta.value=s.comment||'';ta.oninput=()=>{s.comment=ta.value;dirty=true};
     for(const b of box.querySelectorAll('button'))b.onclick=async ev=>{
       ev.stopPropagation();
       try{
         switch(b.dataset.use){
          case 'cue':return await compare(s);
          case 'full':return await compare(s,true);
          case 'view':stopCue();return await openTrack(s.id);
          case 'next':$('changeOne').value=[s.arc?'保留整体走势':'',s.beat?'保留局部重音':'',s.comment].filter(Boolean).join(' · ');dirty=true;page(3);return await save();
          case 'save':return await save();
          case 'collect':
            if(!s.final)throw Error('请先明确勾选「导演选定」');
            if(!confirm('确认复制这条已选定音频到本机自制配乐目录，并加入音乐库？'))return;
            await save();const r=await api('collect',{id:s.id});text('mixRead','已加入检索 · '+r.path);status('已加入检索 · '+r.path);return
         }
       }catch(err){text('mixRead',err.message)}
     };
     $('candidates').append(box)
   }
 }


 let cx,loop,playSeq=0,cache=new Map();
 function stopCue(){
   stopAll();++playSeq;if(loop){loop.stop();loop=null}
   text('cueRead','')
 }
 async function audioBuffer(id){
   if(!/^[0-9a-f]{24}$/.test(id))throw Error('无可用音轨');
   cx??=new AudioContext();
   if(!cache.has(id)){
     const res=await fetch('/api/music/audio/'+id);
     if(!res.ok)throw Error('音频不在线或无法解码');
     const audio=await cx.decodeAudioData(await res.arrayBuffer());
     if(cache.size>=4)cache.delete(cache.keys().next().value);
     cache.set(id,audio)
   }
   return cache.get(id)
 }
 function ref(){
   const r=project.notes.reference;
   if(!r)throw Error('请先选取参考片并完成分轨');
   return r
 }
 function cue(){
   const r=ref();
   if(!note('cueStart')||!note('cueEnd'))throw Error('请先填写关键句起止秒数');
   return windowOf(+note('cueStart'),+note('cueEnd'),r.end-r.origin)
 }
 async function hear(k,window){
   const [a,b]=window||cue();player.pause();stopCue();const seq=playSeq;
   cx??=new AudioContext();await cx.resume();
   const buffer=await audioBuffer(ref().stems[k]);if(seq!==playSeq)return;
   loop=cx.createBufferSource();loop.buffer=buffer;loop.loop=true;loop.loopStart=a;loop.loopEnd=Math.min(b,buffer.duration);
   loop.connect(cx.destination);loop.start(0,a);text('cueRead','循环 '+a+' – '+b+' 秒')
 }
 for(const [id,k] of [['cueRaw','raw'],['cueMusic','music'],['cueFx','effects']])click(id,()=>hear(k));
 click('cueStop',stopCue);player.addEventListener('play',stopCue);window.addEventListener('pagehide',stopCue);
 function phrases(){
   const all=note('scriptScore').match(/[^。！？!?\n]+[。！？!?]?/g)||[];
   $('phrases').replaceChildren();
   for(const line of all.map(x=>x.trim()).filter(Boolean).slice(0,120)){
     const b=document.createElement('button');b.textContent=line;
     const times=Object.hasOwn(project.notes.cues||{},line)?project.notes.cues[line]:null;
     if(times)b.textContent+=' · '+times.join('–')+' 秒';
     b.onclick=async ev=>{
       ev.stopPropagation();stopCue();$('cueLine').value=line;dirty=true;
       if(!times){status('请为本句设定时间后点「记住时码」');return}
       [$('cueStart').value,$('cueEnd').value]=times;paintInstruments();warn();
       try{await hear('raw')}catch(err){status(err.message)}
     };
     $('phrases').append(b)
   }
 }
 click('keepCue',async()=>{
   cue();const s=note('cueLine');if(!s)throw Error('请填写关键句');
   if(!note('scriptScore').includes(s))$('scriptScore').value+='\n'+s;
   project.notes.cues={...project.notes.cues,[s]:[+note('cueStart'),+note('cueEnd')]};await save();phrases()
 });
 $('scriptScore').oninput=phrases;
 const needs=()=>[note('direction'),note('retain')].join(' ');
 function sampleKey(){
   return JSON.stringify([project.notes.reference?.id,+note('cueStart'),+note('cueEnd')])
 }
 function picks(){return project.notes.instrumentPicks||[]}
 function prefix(){return feature(picks(),info().lex)}
 function paintInstruments(){
   if(!project||!info()?.lex)return;
   const n=project.notes;
   const data=n.instrumentKey===sampleKey()?n.instrumentData:null;
   function change(names){
     const prev=prefix();
     const next=feature(names,info().lex);
     n.instrumentPicks=names;
     const box=$('stylesScore');
     if(box.value.trim())box.value=replaceFeature(box.value,prev,next);
     if(note('chatDraft'))n.checkDraft=true;
     dirty=true;paintInstruments();warn();
     status('配器已更新 · 请核对 Styles 中自行编辑的内容'+(n.checkDraft?'，对话草稿需重新核对':''))
   }
   for(const id of ['scoreTimbre','styleTimbre']){
     instrumentPanel($(id),data,info().lex,picks(),change,x=>hear('music',[x.start,x.end]).catch(e=>status(e.message)))
   }
 }
 for(const id of ['cueStart','cueEnd'])$(id).addEventListener('input',paintInstruments);
 function checkStyle(){
   const n=project.notes;
   if((n.style!==undefined&&!n.instrumentKey||n.checkStyle||n.instrumentKey&&n.instrumentKey!==sampleKey()||prefix()&&!note('stylesScore').includes(prefix().trim()))&&
      !confirm('已有 Styles 来自旧版、其他选段或手工编辑。请核对乐器，确认继续使用当前英文？'))throw Error('可重新分析并起草创作单');
 }
 function warn(){
   const errors=conflicts({start:+note('cueStart'),end:+note('cueEnd'),bpm:+note('tempoScore'),beats:+note('beatsScore'),want:needs(),prompt:note('stylesScore'),avoid:note('avoid')+' '+note('excludeScore')});
   text('conflict',errors.length?'请核对 · '+errors.join(' '):'');return errors
 }
 panel.addEventListener('input',warn);
 click('dongmao',()=>{
   if(!confirm('填入东贸第一问试排，覆盖当前关键句、创作意图和提示词。示例包含一处故意保留的冲突。'))return;
   const v={cueLine:'如何一次次超越自我，持续焕发新生？',cueStart:6,cueEnd:12.5,tempoScore:80,beatsScore:4,goalScore:50,direction:'追赶中一次次突破，最后胜出，重音两组呼应，第二组抬升',retain:'连续重鼓，沉稳低频和短弦脉冲',avoid:'悲伤独奏、回顾感、拼接感',stylesScore:'No drums for the first 4 bars. Bright rising harmony.',excludeScore:'speech, vocals, sad solos'};
   for(const [k,s] of Object.entries(v))$(k).value=s;
   paintInstruments();dirty=true;warn();status('试排示例 · 不是原片实测。点「起草创作单」调整方向')
 });
 async function analyze(){
   const [a,b]=cue(),r=ref(),key=sampleKey();
   status('正在本机复核音乐轨的音色…');
   const t=await api('detail',{id:r.id,instruments:true,start:+note('cueStart'),end:+note('cueEnd')});
   if(key!==sampleKey())throw Error('选段已改变，请重新分析');
   const s=summarize(t,info().lex,+note('cueStart'),+note('cueEnd'));
   const music=await audioBuffer(r.id),raw=await audioBuffer(r.stems.raw);
   if(key!==sampleKey())throw Error('选段已改变，请重新分析');
   const n=project.notes;
   n.instrumentData=t.instruments;n.instrumentKey=key;n.checkStyle=!!note('stylesScore');
   paintInstruments();
   $('observed').value=s.report+'\n响度突增候选（秒）\n原声　'+accents(raw,a,b)+'\n音乐　'+accents(music,a,b)+'\n可能含说话、转场或残留，请回听。';
   project.notes.style=s.style;dirty=true;status('已分析 · '+(s.tempo?'估计 '+s.tempo+' BPM，试排速度可独立调整':'请自行确定试排速度'));
   return s
 }
 click('derive',analyze);
 click('suggest',async()=>{
   if(project.notes.reference&&project.notes.instrumentKey!==sampleKey())await analyze();
   const r=styleGuide({want:needs(),avoid:note('avoid'),style:project.notes.instrumentKey===sampleKey()?project.notes.style:'',tempo:note('tempoScore'),length:note('goalScore')});
   $('stylesScore').value=prefix()+r.prompt;project.notes.checkStyle=false;$('excludeScore').value=r.exclude;dirty=true;warn();await save();page(2)
 });
 click('copyStyle',()=>{checkStyle();return copy(note('stylesScore'))});click('copyExclude',()=>copy(note('excludeScore')));
 click('toChat',()=>{
   checkStyle();
   if(!$('chatDraft').value.trim()||confirm('用当前创作摘要替换对话草稿？')){
     $('chatDraft').value=['请针对关键句修订英文 Suno Styles 和 Exclude，保留连续节奏，以文字说明改动。','关键句 '+note('cueStart')+'–'+note('cueEnd')+' 秒 '+note('cueLine'),'配器只采用导演指定项。没有指定时不要猜测具体乐器。已选项 '+(picks().join('、')||'无'),'参考信息 '+note('observed').split('\n').filter(x=>!x.startsWith('乐器候选')).join('\n'),'导演意图 '+needs(),'避免 '+note('avoid'),'剪辑音效 '+note('soundDesign'),'下一轮 '+note('changeOne'),'目标 '+note('goalScore')+' 秒 · '+note('tempoScore')+' BPM',note('stylesScore'),note('excludeScore'),...warn()].join('\n');
     project.notes.checkDraft=false;dirty=true;status('仅填入草稿。连接并绑定后可核对文字，再手动发送。')
   }
 });
 click('takeReply',()=>{
   const reply=[...$('historyScore').querySelectorAll('div')].reverse().find(x=>x.querySelector('strong')?.textContent==='Codex');
   if(!reply)throw Error('请先连接并读取回复');
   if(confirm('把该回复全文放入 Styles 供编辑？请自行核对排除项。')){$('stylesScore').value=reply.querySelector('p').textContent;project.notes.checkStyle=true;dirty=true;warn()}
 });


 function selection(){
   const t=current();
   text('nowScore',t?'当前素材 · '+t.name+'　'+$('in').value+' – '+$('out').value+' 秒':'尚未选择音频或视频')
 }
 function renderLocal(){
   selection();
   const r=project.notes.reference;
   $('recheckScore').hidden=!r;
   $('trackScore').innerHTML=!r?'':'<div class="box"><strong>'+e(r.name)+' · '+r.origin+' – '+r.end+' 秒</strong><p>'+ (r.cached?'已复用分轨 · ':'')+'已分析 '+r.ready+' / '+r.total+' 条'+(r.ready<r.total?'，尚有未覆盖素材':'')+'</p><div class="row">'+
     Object.entries({raw:'选段原声',music:'减旁白音乐',speech:'对白',effects:'音效'}).map(([k,n])=>'<button data-track="'+e(r.stems[k])+'" data-at="0">'+n+'</button>').join('')+'<button id="locateMusic">定位音乐文件</button></div>'+
     (r.matches.length?'<p>原曲候选 · 请回听</p>':'<p>当前未找到可靠匹配，可继续参考创作。</p>')+
     r.matches.map(m=>'<button class="match" data-track="'+e(m.id)+'" data-at="'+Math.max(0,m.start+m.offset)+'">'+e(m.name)+' · '+e(m.route)+' · '+Math.max(0,m.start+m.offset).toFixed(2)+' 秒</button>').join('')+'</div>';
   if(r)click('locateMusic',()=>api('reveal',{id:r.id}));
 }
 async function dual(id,start,end){
   if(!id||!Number.isFinite(start+end)||end-start<.5||end-start>180.01)throw Error('请先选定 0.5 到 180 秒的参考区间');
   if(dirty)await save();
   await task('split',{id,start,end,project:project.id});
   status('正在本机处理，完成后查看两路匹配结果')
 }
 click('dualMatch',async()=>{
    if(!current())throw Error('请先选择一段参考音频或视频');
    await dual(current().id,...bounds())
 });
 click('recheckScore',()=>{const r=project.notes.reference;return dual(r.reference,r.origin,r.end)});
 async function result(r,token){
   if(!r?.project)return;
   const p=r.project===project?.id?project:await call('get',{id:r.project});
   if(p.notes.finished===token)return;
   if(p.notes.reference?.id!==r.id)p.notes.previous=[...(p.notes.previous||[]),...(p.notes.reference?[p.notes.reference]:[])].slice(-6);
   if(p.notes.reference?.id!==r.id){
     const before=feature(p.notes.instrumentPicks||[],info().lex);
     if(p===project)p.notes.stylesScore=$('stylesScore').value;
     if(before)p.notes.stylesScore=replaceFeature(p.notes.stylesScore||'',before,'');
     p.notes.instrumentPicks=[];delete p.notes.instrumentKey;delete p.notes.instrumentData;
     p.notes.checkStyle=!!p.notes.stylesScore;p.notes.checkDraft=!!p.notes.chatDraft;
     if(p===project)$('stylesScore').value=p.notes.stylesScore||'';
     p.notes.cues={};delete p.notes.style;p.notes.observed='';p.notes.oldUpload='';
     if(p===project){$('observed').value='';$('oldUpload').value='';$('canUpload').checked=false;$('canSpend').checked=false;phrases()}
   }
   p.notes.reference=r;p.notes.finished=token;
   if(p===project){paintInstruments();await save();renderLocal();page(0);status('双路核对完成 · '+r.matches.length+' 个候选区间')}
   else await call('save',{id:p.id,revision:p.revision,notes:p.notes})
 }
 return {project:()=>project,selection,result}

}
