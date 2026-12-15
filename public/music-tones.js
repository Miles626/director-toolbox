// Original synthesis sketches for timbre comparison, never presented as isolated stems.
let context;
export async function listen(k){
 if(context)await context.close().catch(()=>{});
 const c=context=new AudioContext();await c.resume();
 const out=c.createGain();out.gain.value=.15;out.connect(c.destination);
 const bass=[6,8,23,24,30].includes(k),percussion=k>=27;
 const pluck=[0,1,2,3,14,15,16,18,19,20,21,22,23].includes(k);
 const bell=[1,18,19,20,21].includes(k);
 const tones=percussion?[0,0,0,0]:[0,4,7,12];
 for(const [j,n] of tones.entries()){
  const t=c.currentTime+.05+j*.45,hz=(bass?110:k===19?523:261.63)*2**(n/12),gain=c.createGain();
  gain.connect(out);gain.gain.setValueAtTime(0,t);gain.gain.linearRampToValueAtTime(.75,t+(percussion||pluck?.009:.16));
  gain.gain.exponentialRampToValueAtTime(.0001,t+(percussion?.39:pluck?1.05:1.8));
  if(percussion&&k!==30&&(k===31||j%2)){
   const buf=c.createBuffer(1,Math.round(c.sampleRate*.25),c.sampleRate),a=buf.getChannelData(0);
   for(let l=0;l<a.length;l++)a[l]=Math.random()*2-1;
   const noise=c.createBufferSource(),filter=c.createBiquadFilter();filter.type='highpass';filter.frequency.value=k===31?900:3500;noise.buffer=buf;noise.connect(filter).connect(gain);noise.start(t);
  }else{
   const ratios=percussion?[1]:bell?[1,2.01,3.96,5.41]:k===11?[1,2]:[1,2,3,4,5,6];
   for(const [r,ratio] of ratios.entries()){
    const o=c.createOscillator(),p=c.createGain();
    p.gain.value=r===0?.75:(k===25?.12:(.25+(k%5)*.09))/ratio;
    o.frequency.setValueAtTime(percussion?155:hz*ratio,t);
    if(percussion)o.frequency.exponentialRampToValueAtTime(48,t+.18);
    else if(!pluck)for(let a=0;a<15;a++)o.detune.linearRampToValueAtTime(8*Math.sin(a*1.8),t+a*.055);
    o.connect(p).connect(gain);o.start(t);o.stop(t+2)
   }
  }
 }
}
