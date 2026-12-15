// Conservative local suggestions. These never mutate a project or its timing.
export function cleanupText(text, options={}) {
  let value=text;
  if(options.invisible!==false)value=value.replace(/[\u200B\u200C\u2060\uFEFF]/g,'');
  if(options.fillers)value=value.replace(/(^|[\n\s，。！？、；：])(?:嗯+|呃+|啊+|额+)(?=$|[\n\s，。！？、；：])/g,'$1').replace(/^(?:嗯+|呃+|额+)[，、\s]*/,'');
  // Only adjacent repeated multi-character phrases, not intentional 单字叠词.
  if(options.repeats)value=value.replace(/([\u4e00-\u9fff]{2,6})(?:[，、\s]*\1)+/g,'$1');
  if(options.punctuation)value=value.replace(/[，。！？、；：!?;“”‘’「」『』（）]/g,'');
  return value.trim();
}
export function cleanupEdits(cues, options) {return cues.map(c=>({id:c.id,before:c.text,after:cleanupText(c.text,options)})).filter(c=>c.before!==c.after);}
export function validateCleanupResult(cues, result) {
  if(!result||!Array.isArray(result.cues)||result.cues.length!==cues.length)throw new Error('模型返回的字幕句数不一致，未应用任何修改');
  const byId=new Map(result.cues.map(c=>[c.id,c]));
  if(byId.size!==cues.length)throw new Error('模型返回了重复编号，未应用任何修改');
  return cues.map(c=>{
    const item=byId.get(c.id);
    if(!item||typeof item.text!=='string'||item.text.length>4000||/[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(item.text))throw new Error('模型返回了无效字幕，未应用任何修改');
    // Refuse factual numeric changes and removal/invention of negation.
    const numbers=t=>(t.match(/\d+(?:[.,]\d+)*(?:%|％)?|[零〇一二两三四五六七八九十百千万亿]+(?:点[零〇一二三四五六七八九]+)?/g)||[]).join('|');
    const negatives=t=>(t.match(/不|没|无|未|别|莫/g)||[]).join('');
    if(numbers(c.text)!==numbers(item.text)||negatives(c.text)!==negatives(item.text))throw new Error('模型改变了数字或否定词，整批结果已拦截，请保留原文人工核对');
    if(item.text.length>c.text.length+20)throw new Error('模型疑似扩写字幕，整批结果未应用');
    return {id:c.id,before:c.text,after:item.text};
  }).filter(c=>c.before!==c.after);
}
