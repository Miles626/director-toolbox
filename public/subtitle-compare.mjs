import {narrationSegments,normalizedSpeech} from './subtitle-narration.mjs';
import {subtitleSpeechRole} from './subtitle-core.mjs';
// Text review is separate from optional role classification. Identical text
// must not become mandatory work merely because the model suggests a role.
export function partitionComparison(project,rows){
  const cues=new Map(project.cues.map(c=>[c.id,c])),seen=new Set(),result={differences:[],typeOnly:[],unchanged:[]};
  for(const row of rows){
    const cue=cues.get(row.id);if(!cue||seen.has(row.id)||cue.text!==row.before||typeof row.after!=='string'||!['narration','dialogue','uncertain'].includes(row.role))throw Error('字幕已变化，未显示旧建议');seen.add(row.id);
    const currentRole=subtitleSpeechRole(project,cue),item={...row,currentRole};
    const manuscriptDiff=!!row.manuscript&&normalizedSpeech(row.manuscript)!==normalizedSpeech(cue.text);
    if(row.after!==cue.text||manuscriptDiff)result.differences.push({...item,textChanged:row.after!==cue.text,manuscriptDiff});
    else if(row.role!==currentRole)result.typeOnly.push(item);
    else result.unchanged.push(item);
  }
  return result;
}
// Text evidence only: unmatched speech is NOT automatically labelled dialogue.
function narrationComparer(project){
  const text=project.documents?.narration?.text;
  if(!text)throw Error('请先上传旁白文稿；纯采访无需此步骤');
  const segments=narrationSegments(text),index=new Map();
  const grams=t=>new Set(Array.from({length:Math.max(0,t.length-1)},(_,i)=>t.slice(i,i+2)));
  const rows=segments.map(text=>({text,value:normalizedSpeech(text),tokens:grams(normalizedSpeech(text))}));
  rows.forEach((r,i)=>{for(const token of r.tokens){if(!index.has(token))index.set(token,[]);index.get(token).push(i);}});
  return c=>{
    const original=c.original||c.text,value=normalizedSpeech(original),tokens=grams(value),counts=new Map();
    for(const token of tokens)for(const i of index.get(token)||[])counts.set(i,(counts.get(i)||0)+1);
    const candidates=[...counts].map(([i,n])=>({row:rows[i],score:2*n/(tokens.size+rows[i].tokens.size)})).sort((a,b)=>b.score-a.score);
    const best=candidates[0],ambiguous=best&&candidates[1]&&best.score-candidates[1].score<.08;
    const exact=best&&best.row.value===value&&value.length>=4&&!ambiguous;
    return{id:c.id,before:c.text,after:c.text,role:exact?'narration':'uncertain',manuscript:best?.score>=.4?best.row.text:'',reason:exact?'文字一致：旁白候选，仍需试听确认':best?.score>=.4?'文稿与识别有差异或重复；不能判定哪份正确，请试听':'未找到可靠旁白证据；可能是对白、漏字或未写入稿子的旁白'};
  };
}
export function compareNarration(project){return project.cues.map(narrationComparer(project));}
export async function compareNarrationAsync(project,{onProgress=()=>{},yieldControl=()=>new Promise(r=>setTimeout(r,0))}={}){
 const compare=narrationComparer(project),rows=[];onProgress(0,project.cues.length);await yieldControl();
 for(const cue of project.cues){rows.push(compare(cue));if(rows.length%20===0||rows.length===project.cues.length){onProgress(rows.length,project.cues.length);await yieldControl();}}
 return rows;
}
export function validateComparison(project,result){
  if(!Array.isArray(result?.cues)||result.cues.length!==project.cues.length)throw Error('模型遗漏或增加字幕，建议未应用');
  const map=new Map(project.cues.map(c=>[c.id,c])),seen=new Set();
  return result.cues.map(r=>{
    const c=map.get(r.id);
    if(!c||seen.has(r.id)||!['narration','dialogue','uncertain'].includes(r.role)||typeof r.text!=='string'||r.text.length>4000||!r.text.trim()||typeof r.reason!=='string'||r.reason.length>1000||typeof r.manuscript!=='string'||r.manuscript.length>4000)throw Error('模型建议格式不完整，原字幕未改动');
    seen.add(r.id);return{id:r.id,before:c.text,after:r.text,role:r.role,reason:r.reason,manuscript:r.manuscript};
  });
}
export function applyComparison(project,rows){
  const map=new Map(project.cues.map(c=>[c.id,c]));
  for(const r of rows){const c=map.get(r.id);if(!c||c.text!==r.before||!['narration','dialogue','uncertain'].includes(r.role)||typeof r.after!=='string'||!r.after.trim())throw Error('字幕已变化，未应用旧建议');}
  for(const r of rows){const c=map.get(r.id);c.text=r.after;c.speechRole=r.role;}
  return project;
}
