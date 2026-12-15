// Text matching uses existing timed ASR anchors, never infers speech from a
// waveform or divides duration by character count. Partial-cue matches need
// explicit listening marks before they can become subtitle intervals.
export const normalizedSpeech = text => String(text).normalize('NFKC').toLocaleLowerCase().replace(/[\p{P}\p{Z}\p{C}\s]/gu,'');
export function narrationSegments(text,maxLength=36){
  if(typeof text!=='string'||text.length>100000)throw Error('旁白文稿应小于 10 万字符');
  const lines=text.replace(/\r\n?/g,'\n').split(/\n+|(?<=[。！？!?；;])/u).map(t=>t.trim()).filter(Boolean),result=[];
  for(const line of lines){const chars=Array.from(line);while(chars.length){let count=Math.min(maxLength,chars.length);if(chars.length>maxLength){for(let n=count;n>=Math.floor(maxLength/2);n--)if(/[，、,：:]/u.test(chars[n-1])){count=n;break;}}const chunk=chars.splice(0,count).join('');if(normalizedSpeech(chunk))result.push(chunk);}}
  if(!result.length||result.length>3000)throw Error('旁白文稿需包含 1 到 3000 段有效文字');return result;
}
export function matchNarration(text,cues){
  const segments=narrationSegments(text),anchors=cues.filter(c=>normalizedSpeech(c.original??c.text));let stream='',positions=[];
  for(const cue of anchors){const value=normalizedSpeech(cue.original??cue.text);positions.push({cue,begin:stream.length,end:stream.length+value.length});stream+=value;}
  let cursor=0;
  return segments.map((text,index)=>{
    const value=normalizedSpeech(text),at=stream.indexOf(value,cursor),row={id:`segment-${index+1}`,text,state:'unmatched',start:null,end:null};
    if(at<0)return row;
    const end=at+value.length,first=positions.find(p=>p.begin<=at&&p.end>at),last=positions.find(p=>p.begin<end&&p.end>=end);cursor=end;
    if(!first||!last)return row;
    row.windowStart=first.cue.start;row.windowEnd=last.cue.end;
    // Same text elsewhere is ambiguous. Very short text is not a reliable anchor.
    const repeat=stream.indexOf(value)!==at||stream.indexOf(value,end)>=0;
    const group=positions.filter(p=>p.end>at&&p.begin<end);
    const ordered=group.every((p,i)=>!i||p.cue.start>=group[i-1].cue.end);
    if(value.length>=4&&!repeat&&ordered&&at===first.begin&&end===last.end){row.state='anchored';row.start=first.cue.start;row.end=last.cue.end;}
    else row.state='needs-mark';
    return row;
  });
}
export function narrationCues(rows,duration,makeId=()=>globalThis.crypto.randomUUID()){
  if(!rows.length)throw Error('没有旁白分段');let previousEnd=-1;
  return rows.map(row=>{
    if(!['anchored','manual'].includes(row.state)||!Number.isFinite(row.start)||!Number.isFinite(row.end)||row.start<0||row.end<=row.start||(duration&&row.end>duration+.002))throw Error('仍有未定位或无效的旁白分段，请试听标记起止时间');
    if(row.start<previousEnd)throw Error('旁白分段时间重叠或顺序错误，请校对后生成');previousEnd=row.end;
    return{id:makeId(),start:row.start,end:row.end,text:row.text,original:row.text,translation:''};
  });
}
export function splitSubtitleCue(cue,characterIndex,at,makeId=()=>globalThis.crypto.randomUUID()){
  if(cue.translation)throw Error('该句已有译文，请先备份并清空译文后拆分，避免错配');
  if(!Number.isInteger(characterIndex)||characterIndex<=0||characterIndex>=cue.text.length)throw Error('请把文字光标放在句子中间');
  const code=cue.text.charCodeAt(characterIndex);if(code>=0xDC00&&code<=0xDFFF)throw Error('不能在同一个字符内部拆分');
  if(!Number.isFinite(at)||at<=cue.start||at>=cue.end)throw Error('请把音频播放头停在这句话内部的分割位置');
  return[{...cue,end:at,text:cue.text.slice(0,characterIndex)},{...cue,id:makeId(),start:at,text:cue.text.slice(characterIndex)}];
}
