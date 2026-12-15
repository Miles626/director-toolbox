import {spawn} from 'node:child_process';
import path from 'node:path';
import {parseSubtitleSrt,subtitleTime} from '../public/subtitle-core.mjs';
import {randomUUID} from 'node:crypto';
import {runtimePython} from './runtime-paths.mjs';
export async function readSubtitleDocument(appRoot,input){
  const name=String(input.name||'').replace(/[\\/]/g,'_').slice(0,200),extension=path.extname(name).toLowerCase();
  if(!['.srt','.vtt','.txt','.docx'].includes(extension))throw Error('请选择 SRT、VTT、TXT 或 DOCX 文件；旧 DOC 请另存为 DOCX/TXT');
  if(typeof input.base64!=='string'||input.base64.length>800000||input.base64.length%4!==0||!/^[A-Za-z0-9+/]*={0,2}$/.test(input.base64)||Buffer.from(input.base64,'base64').toString('base64')!==input.base64)throw Error('文档内容无效或超过 600 KB');
  const bytes=Buffer.from(input.base64,'base64');let text;
  if(extension==='.docx')text=await new Promise((resolve,reject)=>{
    const child=spawn(runtimePython(appRoot),[path.join(appRoot,'engine/subtitle_document.py')],{stdio:['pipe','pipe','ignore'],env:{...process.env,PYTHONDONTWRITEBYTECODE:'1'}});let output='',done=false;
    const finish=(error,result)=>{if(done)return;done=true;clearTimeout(timer);error?reject(error):resolve(result);};
    const timer=setTimeout(()=>{child.kill();finish(Error('文档解析超时，未修改工程'));},5000);
    child.stdout.setEncoding('utf8');child.stdout.on('data',chunk=>{output+=chunk;if(output.length>500000){child.kill();finish(Error('文档正文过大'));}});child.on('error',()=>finish(Error('文档解析程序不可用')));child.on('close',()=>{try{const r=JSON.parse(output);finish(r.error?Error(r.error):null,r.text);}catch{finish(Error('DOCX 无法读取'));}});child.stdin.on('error',()=>{});child.stdin.end(JSON.stringify({base64:input.base64}));
  });
  else {try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{throw Error('文本不是 UTF-8 编码，请另存为 UTF-8 后导入');}}
  text=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim();
  if(!text||text.length>100000||/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text))throw Error('文档为空、过大或含不支持的字符');
  let cues=null;
  if(extension==='.srt')cues=parseSubtitleSrt(text,randomUUID);
  if(extension==='.vtt'){
    const blocks=text.split(/\n[ \t]*\n/);if(!/^WEBVTT(?:\s|$)/.test(blocks.shift()))throw Error('VTT 文件头无效');cues=[];
    for(const block of blocks){if(/^(NOTE|STYLE|REGION)(\s|$)/.test(block))continue;const lines=block.split('\n');if(!lines[0].includes('-->'))lines.shift();const m=/^(\d{2,3}:\d{2}:\d{2}\.\d{3}|\d{2}:\d{2}\.\d{3})\s*-->\s*(\d{2,3}:\d{2}:\d{2}\.\d{3}|\d{2}:\d{2}\.\d{3})(?:\s+.*)?$/.exec(lines.shift()||'');if(!m||!lines.join('\n').trim())throw Error('VTT 含无效字幕段，未忽略任何段');const start=subtitleTime(m[1].split(':').length===2?'00:'+m[1]:m[1]),end=subtitleTime(m[2].split(':').length===2?'00:'+m[2]:m[2]);if(end<=start)throw Error('VTT 时间无效');const value=lines.join('\n');cues.push({id:randomUUID(),start,end,text:value,original:value,translation:''});}
    if(!cues.length||cues.length>3000)throw Error('VTT 需包含 1 到 3000 句');
  }
  return{name,text,cues,kind:cues?'timed':'text'};
}
