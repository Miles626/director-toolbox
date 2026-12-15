import {SUBTITLE_RATES,subtitleSpeechRole} from './subtitle-core.mjs';
export function subtitleContinuityPlan(project,{scope='narration',threshold=5}={}){
  if(!['narration','all'].includes(scope)||!Number.isFinite(threshold)||threshold<.1||threshold>30)throw Error('字幕衔接范围或间隔阈值无效');
  const [num,den]=SUBTITLE_RATES[project.fps],frame=t=>Math.round(t*num/den),plan=[];
  for(let i=0;i<project.cues.length-1;i++){
    const cue=project.cues[i],next=project.cues[i+1];
    if(!cue.text.trim()||!next.text.trim())continue;
    if(scope==='narration'&&(subtitleSpeechRole(project,cue)!=='narration'||subtitleSpeechRole(project,next)!=='narration'))continue;
    const gap=frame(next.start)-frame(cue.end);
    if(gap>0&&gap*den/num<threshold)plan.push({id:cue.id,nextId:next.id,before:cue.end,after:next.start,gap:next.start-cue.end});
  }
  return plan;
}
export function applySubtitleContinuity(project,plan){
  const map=new Map(project.cues.map((c,i)=>[c.id,{cue:c,index:i}])),seen=new Set();
  for(const row of plan){const entry=map.get(row.id),next=entry&&project.cues[entry.index+1];
    if(!entry||seen.has(row.id)||entry.cue.end!==row.before||next?.id!==row.nextId||next.start!==row.after||!Number.isFinite(row.after)||row.after<=row.before||project.duration&&row.after>project.duration)throw Error('字幕已变化，未应用旧衔接方案');seen.add(row.id);}
  for(const row of plan)map.get(row.id).cue.end=row.after;
  return project;
}
// Delivery is derived, never written over ASR anchors or the saved edit merely
// by opening/exporting it. Both the editor preview and FCP output use this plan.
export function subtitleDelivery(project){
  const output=structuredClone(project);
  const plan=project.titleTemplate==='fade'&&project.fadeMode!=='each'?subtitleContinuityPlan(output,{scope:'narration',threshold:5}):[];
  applySubtitleContinuity(output,plan);
  return{project:output,plan};
}
export function subtitleFadeEdges(project,cues,index){
  if(project.fadeMode==='each'||subtitleSpeechRole(project,cues[index])!=='narration')return{buildIn:1,buildOut:1};
  const [num,den]=SUBTITLE_RATES[project.fps],frame=t=>Math.round(t*num/den),cue=cues[index],prev=cues[index-1],next=cues[index+1];
  return{buildIn:prev&&subtitleSpeechRole(project,prev)==='narration'&&frame(prev.end)===frame(cue.start)?0:1,
    buildOut:next&&subtitleSpeechRole(project,next)==='narration'&&frame(cue.end)===frame(next.start)?0:1};
}
