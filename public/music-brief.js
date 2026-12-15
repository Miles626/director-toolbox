export function windowOf(start,end,length){
 if(!(Number.isFinite(start+end+length)&&start>=0&&end>start&&end<=length+.05))throw Error('关键句时间需在所选参考段内，结束时间大于开始时间');
 return [Math.max(0,start-2),Math.min(length,end+2)]
}
export function conflicts({start,end,bpm,beats,want,prompt,avoid}){
 const result=[];
 const s=prompt.toLowerCase().replace(/[一二三四五六七八九十]/g,c=>' 一二三四五六七八九十'.indexOf(c));
 const rest=/(?:前|first\s*|opening\s*|for\s*|^)(\d+(?:\.\d+)?)\s*(小节|bars?|秒|seconds?|s\b)/i.exec(s);
 const silent=/(?:无鼓|不要鼓|不加鼓|无打击乐|没有鼓|不进鼓|no (?:drums?|percussion)|without (?:drums?|percussion)|drumless)/i.test(s);
 const limit=rest?Number(rest[1])*(/小节|bar/i.test(rest[2])?beats*60/bpm:1):Infinity;
 if(silent&&/重击|重鼓|鼓点|鼓组|鼓声|重音|drums?|percussion/i.test(want)&&start<limit&&end>0){
   const sec=Number.isFinite(limit)?'开头 '+Number(limit.toFixed(2))+' 秒':'提示词';
   result.push(sec+'要求无鼓，与关键句 '+start+'–'+end+' 秒的重音要求重叠。建议让底层脉冲持续，在分句空隙安排两组呼应。')
 }
 if(/悲|哀|回顾/.test(avoid)&&/悲伤|悲情|哀伤|melanchol|mournful|sad (?:piano|strings)|sorrow/.test(s))result.push('排除项与提示词的悲伤色彩冲突，可改用明亮上行的和声。');
 if(/纯音乐|无人声|人声|演唱/.test(avoid)&&/lead vocal|solo singer|合唱团|女声独唱/.test(s))result.push('请核对人声要求，提示词中包含演唱。');
 return result
}
export function summarize(t,lex,start,end){
 const parts=t.spans.filter(w=>w.start<end&&w.end>start);
 if(!parts.length)throw Error('请等待选段声音分析完成');
 const most=xs=>{
   const counts=new Map();
   for(const x of xs.filter(Boolean))counts.set(x,(counts.get(x)||0)+1);
   return [...counts].sort((a,b)=>b[1]-a[1]).map(([k])=>k)
 };
 const tags=[0,1,2,3].map(j=>most(parts.map(w=>w.tags[j])).slice(0,3));
 const tempo=most(parts.map(w=>w.bpm))[0],best=parts.reduce((x,y)=>y.db>x.db?y:x);
 const report=[review(t.instruments).summary,...tags.slice(1).map((v,j)=>['情绪候选','风格候选','人声候选'][j]+'　'+(v.join('、')||'未定'))].concat([
   '速度　'+(tempo?'约 '+tempo+' BPM，留意半速或倍速':'未确定'),
   '较响分析窗　'+best.start.toFixed(1)+'–'+best.end.toFixed(1)+' 秒 · '+best.db+' dBFS',
   '按约 10 秒重叠窗估计。请对照原声与音效，确认鼓头和转场归属。'
 ]).join('\n');
 return {report,tempo,style:[...tags[2].slice(0,1),...tags[1].slice(0,1)].map(x=>lex[x]).filter(Boolean).join(', ')}
}
export function accents(buffer,start,end){
 const x=buffer.getChannelData(0),step=Math.floor(buffer.sampleRate*.04),rows=[];
 let prev=0;
 for(let i=Math.floor(start*buffer.sampleRate);i<Math.min(x.length,end*buffer.sampleRate);i+=step){
   let rms=0;for(let j=i;j<Math.min(i+step,x.length);j++)rms+=x[j]*x[j];
   rms=Math.sqrt(rms/step);
   if(prev>0&&rms>prev*1.35&&rms>.006)rows.push([i/buffer.sampleRate,rms-prev]);
   prev=rms
 }
 const peaks=[];
 for(const [t] of rows.sort((a,b)=>b[1]-a[1]))if(peaks.length<6&&peaks.every(s=>Math.abs(s-t)>.32))peaks.push(t);
 return peaks.sort((a,b)=>a-b).map(t=>t.toFixed(2)).join('、')||'不明显'
}
export function styleGuide(brief){
 const {want,avoid,style,tempo,length}=brief;
 const lines=['Instrumental score, approximately '+length+' seconds',tempo?tempo+' BPM':'',style];
 if(/超越|突破|追赶|重音|追逐/.test(want))lines.push('Keep a steady pulse moving forward under two answering groups of accents. Raise the second response in pitch or intensity. Sustain motion between hits, open into brighter harmony.');
 else if(/温暖|疗愈|温柔|亲情/.test(want))lines.push('Warm, intimate texture, gentle attacks and a simple lyrical motif.');
 else if(/悬疑|紧张/.test(want))lines.push('Build tension with a restrained low ostinato and gradually closer accents.');
 if(/沉稳|低频|厚重/.test(want))lines.push('Firm controlled low end, clear upper register.');
 lines.push('Leave space for speech. Place accents between phrases. Develop one continuous original motif with a clear ending.');
 return {prompt:lines.filter(Boolean).join('. '),exclude:['speech, vocals, lyrics, sound effects',/悲|哀/.test(avoid)?'mournful solos, sad retrospective mood':'',/拼接/.test(avoid)?'abrupt edits':'',/浑浊/.test(avoid)?'muddy low end':''].filter(Boolean).join(', ')}
}
const groups={'弦乐':'orchestral strings','木管':'woodwinds','铜管':'brass section','吉他':'guitar','鼓组':'drums','键盘':'keyboards','敲击音色':'pitched percussion','中提琴':'viola','双簧管':'oboe','长号':'trombone','低音提琴':'double bass','管风琴':'organ'};
export function dictionary(lex){
 return {...Object.fromEntries(Object.entries(lex).slice(0,32)),...groups}
}
export function classify(w){
 if(!w?.name||!w.group||w.group==='其他'||!(w.agree>=3&&w.score>=.33&&w.spread>=.04))return '';
 // Related woodwinds are easily confused, even when prompts agree.
 if(w.group==='木管')return w.group;
 if(w.votes===4&&w.gap>=.05)return w.name;
 return w.group
}
export function review(data){
 const rows=data?.windows||[],found=new Map();
 for(const w of rows){
   const key=classify(w);
   if(!key)continue;
   const item=found.get(key)||{key,count:0,start:w.start,end:w.end};
   item.count++;found.set(key,item)
 }
 const entries=[...found.values()].sort((a,b)=>b.count-a.count||a.start-b.start).slice(0,5);
 const summary=entries.map(x=>x.key+' '+x.count+'/'+rows.length+' 窗 · '+x.start+'–'+x.end+' 秒').join('，');
 return {entries,summary:'乐器候选　'+(summary||'证据不足，不指定乐器')+'\n'+(data?.notice||'无有效复核数据')+'。窗数为出现次数，不代表正确率。'}
}
export function feature(names,lex){
 const words=dictionary(lex);
 const list=[...new Set(names.filter(n=>Object.hasOwn(words,n)).map(n=>words[n]))];
 return list.length?'Featuring '+list.join(', ')+'. ':''
}
export function replaceFeature(value,before,after){
 if(before&&value.includes(before.trim()))value=value.replace(before.trim(),'').trimStart();
 return after+value
}
const clues={
 '钢琴':'听落键后逐渐衰减的琴弦余音','木管':'听吹气声和连贯的旋律','弦乐':'听多层持续拉奏，或整齐的短弓','铜管':'听带金属感的强起音和渐强','键盘':'听清晰的落键和和声','吉他':'听拨弦起音和扫弦的细小时间差','鼓组':'听低鼓和军鼓交替','敲击音色':'听带明确音高的敲击与余响','管风琴':'听稳定延续的多层长音','大提琴':'听中低音区带摩擦感的长音','小提琴':'听高音区的弓弦摩擦和颤音','竖琴':'听拨弦后层叠的余响，留意是否为吉他','萨克斯':'听沙哑、带气流感的旋律'
};
export function instrumentPanel(root,data,lex,picks,update,listen){
 const words=dictionary(lex);
 const valid=Array.isArray(picks)?picks.filter(x=>Object.hasOwn(words,x)):[];
 root.replaceChildren();
 const add=(tag,label,parent=root)=>{
   const el=document.createElement(tag);el.textContent=label;parent.append(el);return el
 };
 const button=(row,label,fn)=>{
   const b=add('button',label,row);b.type='button';
   b.onclick=ev=>{ev.stopPropagation();fn()};return b
 };
 const toggle=k=>update(valid.includes(k)?valid.filter(x=>x!==k):[...valid,k]);
 add('strong',(root.id==='reportTimbre'?'选段':'本片')+' Suno 配器 · '+(valid.length?valid.join('、'):'暂不限定'));
 add('p','候选只供回听。点选想保留的音色，英文会同步到 Styles。不确定时可以留空。').className='small';
 const {entries}=review(data);
 for(const x of entries){
   const row=add('div','');row.className='row';
   add('span',x.key+' · '+x.count+'/'+data.windows.length+' 窗',row);
   button(row,'▶ '+x.start+'–'+x.end+' 秒',()=>listen(x));
   if(!valid.includes(x.key))button(row,'采用'+x.key,()=>toggle(x.key));
   if(clues[x.key])add('small',clues[x.key])
 }
 if(data&&!entries.length)add('small',data.notice+'。未找到足够明确的主音色。');
 const row=add('div','');row.className='row';
 for(const k of valid)button(row,k+' ×',()=>toggle(k)).className='on';
 const select=add('select','',row);select.setAttribute('aria-label','手动补充或修正乐器');
 select.add(new Option('＋ 自选乐器或乐器组',''));
 for(const [k,en] of Object.entries(words))if(!valid.includes(k))select.add(new Option(k+' · '+en,k));
 select.onchange=()=>{if(select.value)toggle(select.value)};
 if(valid.length)button(row,'清空配器',()=>update([]))
}
