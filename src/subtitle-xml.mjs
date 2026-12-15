import {spawn} from 'node:child_process';import path from 'node:path';
import {runtimePython} from './runtime-paths.mjs';
export function mergeSubtitleXml(appRoot,input){return new Promise((resolve,reject)=>{
  const child=spawn(runtimePython(appRoot),[path.join(appRoot,'engine/subtitle_xml.py')],{stdio:['pipe','pipe','ignore'],env:{...process.env,PYTHONDONTWRITEBYTECODE:'1'}});let output='',done=false;
  const finish=(error,data)=>{if(done)return;done=true;clearTimeout(timer);error?reject(error):resolve(data);};const timer=setTimeout(()=>{child.kill();finish(Error('字幕 XML 合并超时，原项目未改动'));},7000);
  child.stdout.setEncoding('utf8');child.stdout.on('data',c=>{output+=c;if(Buffer.byteLength(output)>4*1024*1024){child.kill();finish(Error('合并结果过大'));}});child.on('error',()=>finish(Error('字幕 XML 辅助程序未启动')));child.on('close',()=>{try{const data=JSON.parse(output);finish(data.error?Error(data.error):null,data);}catch{finish(Error('字幕 XML 辅助程序响应无效'));}});child.stdin.on('error',()=>{});child.stdin.end(JSON.stringify(input));
});}
