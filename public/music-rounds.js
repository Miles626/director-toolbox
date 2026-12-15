export function makeRound(x,prior){
 if(!x.prompt.trim()||!(x.seconds>0))throw Error('请填写 Styles 和目标秒数');
 const audio=x.mode!=='纯文字';
 if(audio&&!x.authorized)throw Error('需先确认本轮参考音频的上传权，或选纯文字');
 if(audio&&!x.reference&&!x.existing)throw Error('请先分轨，或填写已上传参考');
 if(!x.spend)throw Error('请先确认本轮试做意图');
 if(x.levels.some(n=>!Number.isInteger(n)||n<0||n>100))throw Error('参数请输入 0–100 的整数');
 const key=JSON.stringify([x.mode,x.model,x.prompt,x.exclude,x.levels,x.seconds,audio?x.existing||x.reference?.id:'']);
 if(prior.some(r=>r.key===key&&r.state==='待核对'))throw Error('已有相同待核对轮次。请先查看 Suno 曲库，勿重复提交。');
 return {...x,key,state:'待核对',time:Date.now(),number:prior.length+1};
}
export function sheet(x){
 return ['第 '+x.number+' 轮 · '+x.mode+' · '+x.model+' · Instrumental · 目标 '+x.seconds+' 秒',
 x.mode==='纯文字'?'不上传音频':x.existing?'复用 '+x.existing:'上传所选分轨文件「音乐.wav」 · 参考 '+x.reference.name+' '+x.reference.origin+'–'+x.reference.end+' 秒',
 '音频影响 / 风格影响 / 变化度　'+x.levels.join(' / '),'Styles',x.prompt,'Exclude',x.exclude,'本轮调整　'+x.change,'在网页手动确认生成。若出现验证或超时，先核对已有作品。'].join('\n')
}
export function rmsGain(buffer,start,end){
 let energy=0,n=0;
 for(let c=0;c<buffer.numberOfChannels;c++){
   const data=buffer.getChannelData(c);
   for(let i=Math.floor(start*buffer.sampleRate);i<Math.min(data.length,Math.floor(end*buffer.sampleRate));i++){energy+=data[i]*data[i];n++}
 }
 if(!n)throw Error('此曲未覆盖关键句，请调整起点');
 return Math.min(4,.065/Math.max(.001,Math.sqrt(energy/n)))
}
export function validMix(a,b,offset,limit){
 if(a+offset<0||b+offset>limit+.04)throw Error('此曲未覆盖整个选段，请核对时长或校正偏移');
 return [a+offset,Math.min(limit,b+offset)]
}
