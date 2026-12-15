// Only the real GUI process in this login session can grant a connection.
// No LaunchServices lookup, app activation, deep link, account or CLI fallback.
import {execFileSync} from 'node:child_process';
export const gui='/Applications/ChatGPT.app/Contents/MacOS/ChatGPT';
export const cli='/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex';
export const manual='ChatGPT 未运行或无法核实。请手动打开 ChatGPT 桌面应用后再连接。工具箱不会代开。';
export function parseDesktop(rows,uid){
 for(const row of rows.split('\n')){
   const m=/^\s*(\d+)\s+(\d+)\s+(.+)$/.exec(row);
   if(m&&Number(m[1])===uid&&Number(m[2])>1&&m[3]===gui)return Number(m[2]);
 }
 return 0;
}
export function desktop(pid){
 try{
   if(process.platform!=='darwin')return 0;
   const rows=execFileSync('/bin/ps',[...(pid?['-p',String(pid)]:['-ax']),'-o','uid=,pid=,comm='],{encoding:'utf8',stdio:['ignore','pipe','ignore'],timeout:1200});
   return parseDesktop(rows,process.getuid());
 }catch{return 0}
}
export function restrictedEnv(){
 const env={...process.env};
 for(const key of ['OPENAI_API_KEY','CODEX_API_KEY','OPENAI_BASE_URL','CODEX_ACCESS_TOKEN','CODEX_HOME'])delete env[key];
 return env;
}
export class DesktopGate{
 constructor(probe=desktop){this.probe=probe}
 check(){
   const id=this.probe(this.pid);
   if(!id||(this.pid&&id!==this.pid)||this.closed){
     this.close();throw Object.assign(Error(manual),{statusCode:403});
   }
   return this.pid=id;
 }
 watch(child){
   this.child=child;
   child.stdin?.on('error',()=>{});
   child.once('exit',()=>{clearInterval(this.timer);this.closed=true});
   this.check();
   this.timer=setInterval(()=>{
     try{process.kill(this.pid,0);if(++this.ticks%8===0)this.check()}catch{this.close()}
   },125);
   this.ticks=0;this.timer.unref();
 }
 close(){
   this.closed=true;clearInterval(this.timer);
   if(this.child&&this.child.exitCode===null&&!this.child.killed)this.child.kill('SIGKILL');
 }
}
