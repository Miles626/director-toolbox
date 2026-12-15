// One independently installed Qwen3 program, environment and process owner.
import {spawn} from 'node:child_process';
import {readFile,stat,open,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {homedir} from 'node:os';
export class QwenRuntime {
 constructor({home=path.join(homedir(),'Library/Application Support/DirectorToolbox/Qwen3TTS'),port=43152,parentPort=4312,root,python,model}={}){Object.assign(this,{home,port,parentPort});this.root=root||path.join(home,'app');this.python=python||path.join(home,'environment/bin/python');this.model=model||path.join(home,'models/Qwen3-TTS-12Hz-1.7B-Base-bf16');this.starting=null;}
 async state(){
  let release;try{release=JSON.parse(await readFile(path.join(this.root,'package.json')));await stat(this.python);}catch{return {installed:false,running:false,phase:'missing'};}
  try{const r=await fetch(`http://127.0.0.1:${this.port}/api/health`,{signal:AbortSignal.timeout(1500)});if(!r.ok)throw Error('Qwen3后台响应异常');const h=await r.json(),record=JSON.parse(await readFile(path.join(this.home,'service.json')));
   if(h.id!=='qwen'||h.pid!==record.pid||h.runtime!==this.root||record.runtime!==this.root)throw Error('Qwen3后台身份不符，未操作其他进程');
   return {...h,installed:true,running:true,phase:'running'};
  }catch(e){if(e.cause?.code==='ECONNREFUSED')return {installed:true,running:false,phase:'stopped',version:release.version};return {installed:true,running:null,phase:'unknown',error:e.message};}
 }
 async start(){if(this.starting)return this.starting;this.starting=this.launch();try{return await this.starting;}finally{this.starting=null;}}
 async launch(){const s=await this.state();if(s.running)return s;if(!s.installed||s.phase==='unknown')throw Error(s.error||'Qwen3独立组件未安装');await mkdir(this.home,{recursive:true});const log=await open(path.join(this.home,'service.log'),'a',0o600);
  try{const child=spawn(this.python,['-B',path.join(this.root,'server.py'),'--home',this.home,'--model',this.model,'--port',String(this.port),'--parent-port',String(this.parentPort)],{cwd:this.home,detached:true,stdio:['ignore',log.fd,log.fd],env:{...process.env,PYTHONDONTWRITEBYTECODE:'1',PYTHONNOUSERSITE:'1',HF_HUB_OFFLINE:'1'}});await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject);});child.unref();}finally{await log.close();}
  for(let i=0;i<50;i++){await new Promise(r=>setTimeout(r,160));const state=await this.state();if(state.running)return state;}throw Error('Qwen3启动超时，请查看独立组件日志');
 }
 async stop(){const s=await this.state();if(['stopped','missing'].includes(s.phase))return {stopped:true};if(!s.running)throw Error(s.error||'无法确认Qwen3后台身份');if(s.busy)throw Error('Qwen3配音正在生成，请完成或取消后停止');const record=JSON.parse(await readFile(path.join(this.home,'service.json')));
  const r=await fetch(`http://127.0.0.1:${this.port}/api/stop`,{method:'POST',headers:{'Content-Type':'application/json','X-Qwen-Client':'1','X-Qwen-Token':record.token},body:'{}',signal:AbortSignal.timeout(5000)});const data=await r.json();if(!r.ok)throw Error(data.error);
  for(let i=0;i<50;i++){await new Promise(r=>setTimeout(r,100));if((await this.state()).phase==='stopped')return {stopped:true};}throw Error('Qwen3仍在退出，未强制终止');
 }
}
