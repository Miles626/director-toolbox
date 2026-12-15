// Apple FCP writes gapless sample counts in iTunSMPB, but older FFmpeg /
// Chromium decoders only honour the LAME extension of Xing. Translate HEADER
// metadata, never decode/re-encode or change a single audio frame. Keep raw file.
// Reference: https://ffmpeg.org/doxygen/trunk/mp3dec_8c_source.html
export function normalizeAppleMp3(bytes,probe){
  const tags=probe.format?.tags||{},tag=Object.entries(tags).find(([k])=>/^(?:comment-)?iTunSMPB(?:-\w{3})?$/i.test(k))?.[1];
  if(!tag||!/^Final Cut Pro /.test(tags.encoded_by||''))return{bytes,changed:false};
  const fields=String(tag).trim().split(/\s+/);if(fields.length<4||fields.slice(0,4).some(s=>!/^[0-9a-f]{8,16}$/i.test(s)))throw Error('Apple MP3 无间隙信息损坏，请保留文件并手动接续');
  const priming=parseInt(fields[1],16),remainder=parseInt(fields[2],16),samples=parseInt(fields[3],16);
  if(!Number.isSafeInteger(samples)||samples<=0||priming<528||priming>16384||remainder>16384)throw Error('Apple MP3 样本信息无效');
  let begin=0;if(bytes.toString('ascii',0,3)==='ID3'){if(bytes.subarray(6,10).some(v=>v>127))throw Error('MP3 标签长度无效');begin=10+bytes.subarray(6,10).reduce((n,v)=>(n<<7)|v,0);if(bytes[3]===4&&(bytes[5]&16))begin+=10;}
  const rateTable=[44100,48000,32000],bitRates=[0,32,40,48,56,64,80,96,112,128,160,192,224,256,320,0];
  let at=begin,count=0,rate,firstSize,channels;
  while(at+4<=bytes.length){
    if(bytes.length-at===128&&bytes.toString('ascii',at,at+3)==='TAG'){at=bytes.length;break;}
    const h=bytes.readUInt32BE(at);
    if((h>>>21)!==2047||((h>>>19)&3)!==3||((h>>>17)&3)!==1||!((h>>>16)&1))throw Error('Apple MP3 帧结构不受支持，未猜测对位');
    const r=rateTable[(h>>>10)&3],kb=bitRates[(h>>>12)&15],size=Math.floor(144000*kb/r)+((h>>>9)&1);
    if(!r||!kb||size<40||at+size>bytes.length||rate&&r!==rate)throw Error('Apple MP3 帧截断或采样率变化');
    rate=r;if(!count){firstSize=size;channels=((h>>>6)&3)===3?1:2;}at+=size;count++;
  }
  if(at!==bytes.length||count<2)throw Error('Apple MP3 不完整');
  const xing=begin+4+(channels===1?17:32);
  if(!['Xing','Info'].includes(bytes.toString('ascii',xing,xing+4)))throw Error('Apple MP3 缺少定位头');
  const flags=bytes.readUInt32BE(xing+4);if(!(flags&1)||flags&~15)throw Error('Apple MP3 定位字段无效');
  let offset=xing+8;const frameField=offset;offset+=4;if(flags&2)offset+=4;if(flags&4)offset+=100;if(flags&8)offset+=4;
  if(offset+36>begin+firstSize)throw Error('Apple MP3 定位头空间不足');
  // Never apply padding twice to an already interoperable MP3.
  if(/^(LAME|Lavf|Lavc)/.test(bytes.toString('ascii',offset,offset+9)))return{bytes,changed:false};
  if(!bytes.toString('ascii',offset,offset+17).startsWith('Apple v12.10.'))throw Error('此 Apple MP3 编码器尚未校准，请保留文件并手动接续');
  const audioFrames=count-1;
  if(priming+samples+remainder!==audioFrames*1152)throw Error('Apple MP3 样本数与实际帧数不符');
  // FCP 12.3 Apple MP3 v12.10 counts the encoder priming here. LAME-aware
  // decoders add their own 529 samples. Verified against the SAME FCP WAV
  // selection by waveform correlation; do not infer padding from silence.
  const delay=priming,padding=remainder;
  if(delay>4095||padding>4095)throw Error('Apple MP3 填充量不适合兼容定位头');
  const output=Buffer.from(bytes);output.writeUInt32BE(audioFrames,frameField);
  output.fill(0,offset,offset+36);output.write('LavfDTB01',offset,'ascii');output.writeUIntBE((delay<<12)|padding,offset+21,3);
  // LAME info-tag CRC16 (reflected polynomial 0xA001), not audio frame CRC.
  let crc=0;for(const byte of output.subarray(begin,offset+34)){crc^=byte;for(let bit=0;bit<8;bit++)crc=(crc&1)?(crc>>>1)^0xA001:crc>>>1;}output.writeUInt16BE(crc,offset+34);
  if(!output.subarray(begin+firstSize).equals(bytes.subarray(begin+firstSize)))throw Error('MP3 音频帧校验失败');
  return{bytes:output,changed:true,duration:samples/rate,audioFrames,priming,remainder,sampleRate:rate};
}
