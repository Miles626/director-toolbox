import {spawn} from 'node:child_process';
// MP3 is decoded only as a bounded PCM stream; no intermediate WAV is saved.
export function readCompressedWaveform(file,duration,bars=1200){
  if(!Number.isFinite(duration)||duration<=0||duration>21600)throw Error('音频时长无效');
  return new Promise((resolve,reject)=>{
    const peaks=Array(bars).fill(0),expected=Math.ceil(duration*8000);
    const child=spawn((process.env.DIRECTOR_FFMPEG || '/opt/homebrew/bin/ffmpeg'),['-v','error','-nostdin','-protocol_whitelist','file','-format_whitelist','mp3','-i',file,'-map','0:a:0','-vn','-ac','1','-ar','8000','-f','s16le','pipe:1'],{stdio:['ignore','pipe','ignore']});
    let samples=0,carry=Buffer.alloc(0),done=false;
    const finish=(error,result)=>{if(done)return;done=true;clearTimeout(timer);if(error)child.kill();error?reject(error):resolve(result);};
    const timer=setTimeout(()=>finish(Error('生成波形超时，可重试，不影响播放')),90000);
    child.on('error',()=>finish(Error('本机波形解码程序不可用')));
    child.stdout.on('data',chunk=>{
      const bytes=carry.length?Buffer.concat([carry,chunk]):chunk,end=bytes.length-bytes.length%2;
      for(let i=0;i<end;i+=2){if(samples>expected+16000){finish(Error('波形时长异常'));return;}const index=Math.min(bars-1,Math.floor(samples++*bars/expected));peaks[index]=Math.max(peaks[index],Math.abs(bytes.readInt16LE(i))/32768);}
      carry=bytes.subarray(end);
    });
    child.on('close',code=>{
      const count=Math.min(bars,Math.ceil(samples*bars/expected));
      // Remove MP3 encoder delay/padding from the time base, without re-encoding.
      const aligned=Array.from({length:bars},(_,i)=>peaks[Math.min(count-1,Math.floor(i*count/bars))]);
      finish(code!==0||!samples||Math.abs(samples/8000-duration)>.15?Error('音频波形解码不完整'):null,{peaks:aligned,duration:samples/8000,channels:1,silent:aligned.every(v=>v===0)});
    });
  });
}
// Legacy WAV tracks: read in bounded chunks, not a decoded
// multi-minute AudioBuffer in the web view. No audio or peaks leave this Mac.
export async function readPcmWaveform(handle, bars = 1200) {
  const size = (await handle.stat()).size;
  const invalid = () => {throw new Error('本机音轨格式不完整，无法生成波形；仍可尝试播放');};
  if (!Number.isInteger(bars) || bars < 1 || bars > 2400 || size < 44 || size > 67108864) invalid();
  async function read(length, position) {
    const buffer = Buffer.alloc(length);
    let offset = 0;
    while (offset < length) {
      const {bytesRead} = await handle.read(buffer, offset, length - offset, position + offset);
      if (!bytesRead) invalid();
      offset += bytesRead;
    }
    return buffer;
  }
  const header = await read(12, 0);
  if (header.toString('ascii', 0, 4) !== 'RIFF' || header.toString('ascii', 8, 12) !== 'WAVE' || header.readUInt32LE(4) + 8 !== size) invalid();
  let format, data;
  for (let offset = 12; offset + 8 <= size;) {
    const chunk = await read(8, offset), name = chunk.toString('ascii', 0, 4), length = chunk.readUInt32LE(4), start = offset + 8;
    if (start + length > size) invalid();
    if (name === 'fmt ') {
      if (length < 16) invalid();
      const fmt = await read(16, start);
      format = {codec:fmt.readUInt16LE(0), channels:fmt.readUInt16LE(2), rate:fmt.readUInt32LE(4), alignment:fmt.readUInt16LE(12), bits:fmt.readUInt16LE(14)};
    }
    if (name === 'data') {if (data) invalid(); data = {start, length};}
    offset = start + length + (length % 2);
  }
  if (!format || !data || format.codec !== 1 || format.bits !== 16 || format.channels < 1 || format.channels > 8 || format.rate < 8000 || format.rate > 192000 || format.alignment !== format.channels * 2 || !data.length || data.length % format.alignment) invalid();
  const frames = data.length / format.alignment, count = Math.min(bars, frames), peaks = Array(count).fill(0);
  const block = Math.floor(65536 / format.alignment) * format.alignment;
  for (let offset = 0; offset < data.length;) {
    const bytes = await read(Math.min(block, data.length - offset), data.start + offset);
    for (let i = 0; i < bytes.length; i += format.alignment) {
      const bucket = Math.floor((offset + i) / format.alignment * count / frames);
      for (let channel = 0; channel < format.channels; channel++) peaks[bucket] = Math.max(peaks[bucket], Math.abs(bytes.readInt16LE(i + channel * 2)) / 32768);
    }
    offset += bytes.length;
  }
  return {peaks, duration:frames / format.rate, channels:format.channels, silent:peaks.every(v => v === 0)};
}
