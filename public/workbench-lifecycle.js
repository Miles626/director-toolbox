// Native quit waits for local editors and writes. No project text is inspected.
(()=>{
 const allowed=u=>u.hostname==='127.0.0.1'&&['4312','43127','7860','43141','43152','43161'].includes(u.port);
 if(!allowed(location)||window.directorNativePrepareExit)return;
 let writes=0;const original=window.fetch;
 window.fetch=async function(input,options){const method=String(options?.method||input?.method||'GET').toUpperCase(),writing=!['GET','HEAD'].includes(method);if(writing)writes++;try{return await original.apply(this,arguments);}finally{if(writing)writes--;}};
 window.directorNativePrepareExit=async()=>{
  document.activeElement?.blur();
  if(typeof window.directorPrepareQuit==='function')await window.directorPrepareQuit();
  else if(typeof window.subtitlePrepareExit==='function')await window.subtitlePrepareExit();
  // Existing editors own unsaved-change detection; a cancelled event keeps the App open.
  if(!window.dispatchEvent(new Event('beforeunload',{cancelable:true})))throw Error('当前工作台有未保存的编辑，请先保存后再退出');
  for(const frame of document.querySelectorAll('iframe')){
   let origin;try{const u=new URL(frame.src,location.href);if(!allowed(u))continue;origin=u.origin;}catch{continue;}
   const requestId=crypto.randomUUID();await new Promise((resolve,reject)=>{
    const finish=(error)=>{clearTimeout(timer);window.removeEventListener('message',receive);error?reject(Error(error)):resolve();};
    const receive=e=>{if(e.source===frame.contentWindow&&e.origin===origin&&e.data?.type==='director-exit-ready'&&e.data.requestId===requestId)finish(e.data.error);};
    const timer=setTimeout(()=>finish('工作台尚未响应保存，请稍后重试退出'),14000);window.addEventListener('message',receive);frame.contentWindow.postMessage({type:'director-prepare-exit',requestId},origin);
   });
  }
  const until=Date.now()+12000;await new Promise(resolve=>setTimeout(resolve,50));
  while(writes){if(Date.now()>until)throw Error('仍有保存或导出任务，请完成后再退出');await new Promise(resolve=>setTimeout(resolve,50));}
  return true;
 };
 window.addEventListener('message',async e=>{
  if(e.source!==window.parent||e.source===window||e.data?.type!=='director-prepare-exit')return;
  try{if(!allowed(new URL(e.origin)))return;}catch{return;}
  let error;try{await window.directorNativePrepareExit();}catch(err){error=err.message;}
  e.source.postMessage({type:'director-exit-ready',requestId:e.data.requestId,error},e.origin);
 });
})();
