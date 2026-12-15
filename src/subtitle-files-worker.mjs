// Short-lived filesystem worker. A protected/offline project folder must never
// exhaust the production server's libuv pool or stall unrelated media indexing.
import {SubtitleStudio} from './subtitle-studio.mjs';
process.stdin.setEncoding('utf8');
let input='';for await(const chunk of process.stdin){input+=chunk;if(input.length>1600000)throw new Error('字幕请求过大');}
try{
  const {root,method,args=[]}=JSON.parse(input),studio=new SubtitleStudio(root);
  const allowed=['get','save','create','folder','workspaces','registerWorkspace','forgetWorkspace','list','setLifecycle','saveDocument','audioFile','audioIntake','saveReferenceFrame','readReferenceFrame','frameExportPath','handoffPaths','handoffFile'];
  let result;
  if(method==='listOnlyRoot'){studio.workspaces=async()=>[];result=await studio.list();}
  else if(method==='startFiles'||allowed.includes(method))result=await studio[method](...args);
  else throw new Error('未知字幕文件操作');
  process.stdout.write(JSON.stringify({result}));
}catch(error){process.stdout.write(JSON.stringify({error:error.message,statusCode:error.statusCode||500}));process.exitCode=1;}
