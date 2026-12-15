// Only creative workbenches participate. The media/index owner is deliberately absent.
export const CREATIVE_WORKBENCHES=['subtitles','copywriting','storyboard','visual','tts','qwen','replication'];
export async function stopCreativeWorkbenches({state,preflight=async()=>{},stop}){
 const running=[];
 for(const id of CREATIVE_WORKBENCHES){const s=await state(id);if(s?.phase==='unknown')throw Error(`${s.name||id}状态尚未确认，请稍后重试退出`);if(s?.running||s?.phase==='starting')running.push([id,s]);}
 // Check all owners before stopping any, so known busy tasks leave the session intact.
 for(const [id,s] of running){if(s.stoppable===false)throw Error(`${s.name||id}还有任务，请完成后再退出`);await preflight(id,s);}
 const stopped=[];
 for(const [id] of running){await stop(id);stopped.push(id);}
 return {stopped,mediaPreserved:true};
}
