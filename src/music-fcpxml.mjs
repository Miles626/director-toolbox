import {pathToFileURL} from 'node:url';
import {fcpxTime,escapeXml} from './fcpxml.mjs';
export function musicXml(track,start,end){
 if(!/\.(wav|aiff?|m4a|mp3|aac|caf)$/i.test(track.path))throw Error('请先选择可导入的音频原件或分离后的 WAV');
 if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end>track.duration+.01||Math.min(end,track.duration)-start<.01)throw Error('选段超出音频时长');
 const label=escapeXml(track.name);
 return [
 '<?xml version="1.0" encoding="UTF-8"?>','<!DOCTYPE fcpxml>','<fcpxml version="1.10">',
 ' <resources><asset id="a1" name="'+label+'" start="0s" duration="'+fcpxTime(track.duration)+'" hasAudio="1" hasVideo="0">',
 '  <media-rep kind="original-media" src="'+escapeXml(pathToFileURL(track.path).href)+'"/>',
 ' </asset></resources>',
 ' <event name="音乐工作台选段"><asset-clip ref="a1" name="'+label+'" start="'+fcpxTime(start)+'" duration="'+fcpxTime(Math.min(end,track.duration)-start)+'" srcEnable="audio" audioRole="music"/></event>',
 '</fcpxml>'].join('\n')
}
