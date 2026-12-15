// Shared by the browser editor and server validation. All times are seconds
// relative to the exported audio; timeline position and display TC are separate.
export const SUBTITLE_RATES = {
  '23.976': [24000, 1001], '24': [24, 1], '25': [25, 1],
  '29.97': [30000, 1001], '30': [30, 1], '50': [50, 1],
  '59.94': [60000, 1001], '60': [60, 1]
};
export function subtitleTime(value) {
  if (typeof value === 'number') {
    if (Number.isFinite(value) && value >= 0 && value <= 604800) return value;
    throw new Error('时间必须为 0 到 604800 秒');
  }
  const text = String(value ?? '').trim();
  if (/^\d+(?:\.\d+)?$/.test(text)) return subtitleTime(Number(text));
  const m = /^(\d{1,3}):([0-5]\d):([0-5]\d)(?:[,.](\d{1,3}))?$/.exec(text);
  if (!m) throw new Error('请输入秒数或 时:分:秒.毫秒，例如 00:02:10.000');
  return subtitleTime(Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number((m[4] || '').padEnd(3, '0')) / 1000);
}
export function subtitleClock(seconds, separator = '.') {
  let ms = Math.round(subtitleTime(seconds) * 1000);
  const h = Math.floor(ms / 3600000); ms %= 3600000;
  const m = Math.floor(ms / 60000); ms %= 60000;
  const s = Math.floor(ms / 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}${separator}${String(ms % 1000).padStart(3, '0')}`;
}
function boundedText(value, max, label) {
  if (typeof value !== 'string' || value.length > max || /[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/.test(value)) throw new Error(`${label}格式无效或内容过长`);
  return value;
}
export function normalizeSubtitleProject(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('无效字幕项目');
  const name = boundedText(input.name, 100, '项目名称').trim();
  if (!name) throw new Error('请填写项目名称');
  if (!Object.hasOwn(SUBTITLE_RATES, input.fps)) throw new Error('请选择支持的项目帧率');
  const rangeStart = subtitleTime(input.rangeStart ?? 0);
  const tcStart = subtitleTime(input.tcStart ?? 0);
  const duration = subtitleTime(input.duration ?? 0);
  const width = Number(input.width ?? 1920), height = Number(input.height ?? 1080);
  if (![width, height].every(v => Number.isInteger(v) && v >= 100 && v <= 16384)) throw new Error('画面尺寸无效');
  if (!Array.isArray(input.cues) || input.cues.length > 3000) throw new Error('一个项目最多 3000 条字幕');
  const ids = new Set();
  const cues = input.cues.map((cue, index) => {
    if (!cue || typeof cue.id !== 'string' || !/^[a-zA-Z0-9-]{1,80}$/.test(cue.id) || ids.has(cue.id)) throw new Error('字幕编号重复或无效');
    ids.add(cue.id);
    const start = subtitleTime(cue.start), end = subtitleTime(cue.end);
    if (end <= start) throw new Error(`第 ${index + 1} 句结束时间必须晚于开始时间`);
    if (duration && end > duration + 0.002) throw new Error(`第 ${index + 1} 句超出音频时长`);
    if(cue.speechRole!==undefined&&!['narration','dialogue','uncertain'].includes(cue.speechRole))throw Error('字幕类型无效');
    return {id: cue.id, start, end, original: boundedText(cue.original ?? cue.text, 4000, '识别原文'), text: boundedText(cue.text, 4000, '字幕'), translation: boundedText(cue.translation ?? '', 4000, '译文'),...(cue.speechRole?{speechRole:cue.speechRole}:{})};
  }).sort((a, b) => a.start - b.start || a.end - b.end);
  const style = input.style || {};
  const font = boundedText(style.font ?? 'PingFang SC', 200, '字体');
  const face = boundedText(style.face ?? 'Regular', 100, '字形');
  const fontSize = Number(style.fontSize ?? 48), strokeWidth = Number(style.strokeWidth ?? 2);
  if(style.strokeEnabled!==undefined&&typeof style.strokeEnabled!=='boolean')throw new Error('描边开关无效');
  // Legacy width=0 projects remain unoutlined; disabling preserves width/color.
  const strokeEnabled=style.strokeEnabled??strokeWidth>0;
  const positionY = Number(style.positionY ?? -40);
  const positionX = Number(style.positionX ?? 0);
  if (!Number.isFinite(fontSize) || fontSize < 8 || fontSize > 400 || !Number.isFinite(strokeWidth) || strokeWidth < 0 || strokeWidth > 12 || !Number.isFinite(positionY) || positionY < -100 || positionY > 100 || !Number.isFinite(positionX) || Math.abs(positionX)>100) throw new Error('字号、描边或字幕位置无效');
  const color = style.color ?? '#ffffff', strokeColor = style.strokeColor ?? '#000000';
  const shadowColor=style.shadowColor??'#000000';
  if (![color, strokeColor,shadowColor].every(v => typeof v === 'string' && /^#[\da-f]{6}$/i.test(v))) throw new Error('字幕颜色无效');
  const advanced={};
  for(const [key,initial,min,max] of [['kerning',0,-20,100],['lineSpacing',0,-50,200],['opacity',100,0,100],['textOpacity',100,0,100],['shadowOpacity',65,0,100],['shadowX',4,-100,100],['shadowY',-4,-100,100],['shadowBlur',4,0,100],['textBlur',0,0,100]]){
    const value=Number(style[key]??initial);if(!Number.isFinite(value)||value<min||value>max)throw new Error(`字幕样式 ${key} 超出范围`);advanced[key]=value;
  }
  if(style.shadowEnabled!==undefined&&typeof style.shadowEnabled!=='boolean')throw new Error('阴影开关无效');
  const mode = input.mode ?? 'original';
  if (!['original', 'translation', 'bilingual'].includes(mode)) throw new Error('输出语言模式无效');
  const result = {name, fps: input.fps, rangeStart, tcStart, duration, width, height, mode,
    sourceName: boundedText(input.sourceName ?? '', 300, '来源名称'), sourceNote: boundedText(input.sourceNote ?? '', 1000, '来源备注'),
    audioName: boundedText(input.audioName ?? '', 300, '音频名称'),
    style: {font, face, fontSize, color, strokeEnabled, strokeWidth, strokeColor, positionX, positionY,...advanced,shadowEnabled:style.shadowEnabled??false,shadowColor}, cues};
  if(input.workflow!==undefined&&!['interview','mixed'].includes(input.workflow))throw Error('影片流程无效');
  result.workflow=input.workflow||'interview';
  if(input.titleTemplate!==undefined&&!['basic','fade'].includes(input.titleTemplate))throw Error('字幕模板无效');
  if(input.fadeMode!==undefined&&!['group','each'].includes(input.fadeMode))throw Error('字幕渐隐方式无效');
  result.titleTemplate=input.titleTemplate||'basic';result.fadeMode=input.fadeMode||'group';
  if(input.roleStyles){
    result.roleStyles={};
    for(const role of ['narration','dialogue'])if(input.roleStyles[role])result.roleStyles[role]=normalizeSubtitleProject({...result,cues:[],style:{...result.style,...input.roleStyles[role]},roleStyles:undefined}).style;
  }
  if(input.audioAsset){const a=input.audioAsset;if(!/^[a-f0-9-]{36}$/.test(a.id)||!Number.isSafeInteger(a.bytes)||a.bytes<44||a.bytes>67108864||!/^[a-f0-9]{64}$/.test(a.sha256)||!(a.duration>0)||a.format!==undefined&&!['wav','mp3'].includes(a.format))throw Error('保存的识别音频信息无效');result.audioAsset={id:a.id,bytes:a.bytes,sha256:a.sha256,duration:subtitleTime(a.duration),...(a.format?{format:a.format}:{})};}
  if(input.audioBinding){const b=input.audioBinding;if(!/^[a-f0-9-]{36}$/.test(b.taskId)||b.audioId!==result.audioAsset?.id||b.sha256!==result.audioAsset?.sha256||!['manual','fcp-range'].includes(b.method)||b.confirmed!==true||b.sourceName!==result.sourceName||b.fps!==result.fps||b.rangeStart!==rangeStart||b.tcStart!==tcStart||Math.abs(b.duration-duration)>.06)throw Error('音频与来源范围绑定不一致；请先断开旧音频，再重新准备范围');result.audioBinding={taskId:b.taskId,audioId:b.audioId,sha256:b.sha256,method:b.method,confirmed:true,sourceName:b.sourceName,fps:b.fps,rangeStart,tcStart,duration:b.duration};}
  if(input.documents){
    result.documents={};
    for(const key of ['recognition','narration'])if(input.documents[key]){const d=input.documents[key];result.documents[key]={name:boundedText(d.name,200,'文档名称'),text:boundedText(d.text,100000,'文档正文'),kind:['timed','text'].includes(d.kind)?d.kind:'text'};
      if(d.file){if(!/^[a-f0-9-]{36}\.(srt|vtt|txt|docx)$/.test(d.file))throw Error('文档原件编号无效');result.documents[key].file=d.file;}
      if(key==='narration'&&d.alignment){if(!Array.isArray(d.alignment)||d.alignment.length>3000)throw Error('旁白分段无效');result.documents[key].alignment=d.alignment.map(row=>{if(!['anchored','manual','unmatched','needs-mark'].includes(row.state))throw Error('旁白匹配状态无效');const entry={id:boundedText(row.id,80,'旁白编号'),text:boundedText(row.text,4000,'旁白分段'),state:row.state,start:row.start===null?null:subtitleTime(row.start),end:row.end===null?null:subtitleTime(row.end)};for(const field of ['windowStart','windowEnd'])if(row[field]!==undefined)entry[field]=subtitleTime(row[field]);return entry;});}
    }
  }
  if(input.recognitionCues){
    if(!Array.isArray(input.recognitionCues)||input.recognitionCues.length>3000)throw Error('识别时间锚点无效');
    result.recognitionCues=input.recognitionCues.map(c=>{const start=subtitleTime(c.start),end=subtitleTime(c.end);if(end<=start)throw Error('识别时间锚点无效');return{start,end,text:boundedText(c.text,4000,'识别时间锚点文字'),original:boundedText(c.original??c.text,4000,'识别时间锚点原文')};});
  }
  if(input.referenceFrame){
    const f=input.referenceFrame;
    if(!/^[a-f0-9-]{36}\.png$/.test(f.file)||!Number.isInteger(f.width)||!Number.isInteger(f.height)||f.width<100||f.width>3840||f.height<100||f.height>3840)throw new Error('参考画面信息无效');
    result.referenceFrame={file:f.file,name:boundedText(f.name,300,'参考画面名称'),width:f.width,height:f.height};
    if(f.provenance){const v=f.provenance;if(v.kind!=='fcp-project')throw new Error('参考画面来源类型无效');result.referenceFrame.provenance={kind:'fcp-project',project:boundedText(v.project,300,'取帧项目'),timecode:boundedText(v.timecode,40,'取帧时间码'),capturedAt:boundedText(v.capturedAt,50,'取帧时间'),confirmed:v.confirmed===true};}
  }
  if (new TextEncoder().encode(JSON.stringify(result)).length > 750000) throw new Error('字幕项目超过 750 KB，请拆分项目');
  return result;
}
export function parseSubtitleSrt(source, makeId = () => globalThis.crypto.randomUUID()) {
  if (typeof source !== 'string' || source.length > 750000) throw new Error('字幕文件为空或过大');
  const blocks = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim().split(/\n[ \t]*\n/);
  const cues = [];
  for (const [index, block] of blocks.entries()) {
    const lines = block.split('\n');
    if (/^\d+$/.test(lines[0]?.trim())) lines.shift();
    const match = /^(\d{1,3}:[0-5]\d:[0-5]\d[,.]\d{3})\s*-->\s*(\d{1,3}:[0-5]\d:[0-5]\d[,.]\d{3})\s*$/.exec(lines.shift()?.trim() || '');
    if (!match || !lines.join('\n').trim()) throw new Error(`第 ${index + 1} 段不是有效 SRT，不会忽略该段以免漏句`);
    const start = subtitleTime(match[1]), end = subtitleTime(match[2]);
    if (end <= start) throw new Error(`第 ${index + 1} 段时间无效`);
    const text = lines.join('\n');
    cues.push({id: makeId(), start, end, original: text, text, translation: ''});
  }
  if (!cues.length || cues.length > 3000) throw new Error('请导入 1 到 3000 句 SRT 字幕');
  return cues;
}
export function subtitleOutputText(cue, mode) {
  if (mode !== 'original' && !cue.translation.trim()) throw new Error('有字幕尚未填写译文，请先补齐或选择原文输出');
  return mode === 'translation' ? cue.translation : mode === 'bilingual' ? `${cue.text}\n${cue.translation}` : cue.text;
}
// Unknown speakers retain the legacy style until the user classifies them.
export function subtitleSpeechRole(project,cue){return cue?.speechRole||((project.workflow||'interview')==='interview'?'dialogue':'uncertain');}
export function subtitleCueStyle(project,cue){return {...project.style,...project.roleStyles?.[subtitleSpeechRole(project,cue)]};}
// Position scope is an explicit editing action. Reading a legacy project must
// never silently rewrite its independent narration/dialogue styling.
export function setSubtitlePosition(project,position,{scope='all',role='base'}={}){
  if(!['all','role'].includes(scope)||!['base','narration','dialogue'].includes(role))throw Error('字幕位置应用范围无效');
  const values={};for(const key of ['positionX','positionY'])if(Object.hasOwn(position,key)){
    const value=Number(position[key]);if(!Number.isFinite(value)||Math.abs(value)>100)throw Error('字幕位置无效');values[key]=value;
  }
  if(scope==='all'){
    Object.assign(project.style,values);
    for(const item of Object.values(project.roleStyles||{}))Object.assign(item,values);
  }else if(role==='base')Object.assign(project.style,values);
  else{project.roleStyles||={};project.roleStyles[role]||={...project.style};Object.assign(project.roleStyles[role],values);}
  return project;
}
export function subtitlePositionGroups(project){
  const groups=new Map();
  for(const cue of project.cues){if(!cue.text.trim())continue;const style=subtitleCueStyle(project,cue),key=`${style.positionX||0},${style.positionY}`;
    const group=groups.get(key)||{positionX:style.positionX||0,positionY:style.positionY,count:0};group.count++;groups.set(key,group);}
  return [...groups.values()];
}
export function exportSubtitleSrt(project, timeline = false) {
  const p = normalizeSubtitleProject(project);
  const offset = timeline ? p.rangeStart + p.tcStart : 0;
  return p.cues.filter(c => c.text.trim()).map((c, i) => `${i + 1}\n${subtitleClock(c.start + offset, ',')} --> ${subtitleClock(c.end + offset, ',')}\n${subtitleOutputText(c, p.mode)}\n`).join('\n');
}
export function subtitleWarnings(project) {
  const warnings = [];
  for (const [i, cue] of project.cues.entries()) {
    if (!cue.text.trim()) warnings.push(`第 ${i + 1} 句为空，输出时不生成标题`);
    if (i && cue.start < project.cues[i - 1].end) warnings.push(`第 ${i + 1} 句与前句重叠，请确认是否确有同时讲话`);
    if (cue.text.length > 36) warnings.push(`第 ${i + 1} 句较长，可试听后拆分`);
  }
  return warnings;
}
