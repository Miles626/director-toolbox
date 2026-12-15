import {escapeXml as x} from './fcpxml.mjs';
import {normalizeSubtitleProject, SUBTITLE_RATES, subtitleOutputText, subtitleCueStyle} from '../public/subtitle-core.mjs';
import {subtitleFadeEdges,subtitleDelivery} from '../public/subtitle-timing.mjs';

export const BASIC_TITLE_UID = '.../Titles.localized/Bumper:Opener.localized/Basic Title.localized/Basic Title.moti';
// The browser's Chinese “基础渐隐” is Essential Fade, not the older Fade
// in Build In/Out (which publishes In Size/In Direction instead of Fade By).
export const BASIC_FADE_UID = '.../Titles.localized/Essential Titles.localized/Essential Fade.localized/Essential Fade.moti';
export function subtitleFrameTime(frames, fps) {
  const rate = SUBTITLE_RATES[fps];
  if (!rate || !Number.isSafeInteger(frames) || frames < 0) throw new Error('无效帧时间');
  return frames === 0 ? '0s' : `${frames * rate[1]}/${rate[0]}s`;
}
const color = (hex,alpha=1) => [1, 3, 5].map(i => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(6)).join(' ') + ' '+alpha;
export function buildSubtitleXml(input) {
  const p = subtitleDelivery(normalizeSubtitleProject(input)).project;
  const rate = SUBTITLE_RATES[p.fps];
  const frame = seconds => Math.round(seconds * rate[0] / rate[1]);
  const time = frames => subtitleFrameTime(frames, p.fps);
  const visible = p.cues.filter(c => c.text.trim());
  const fading=p.titleTemplate==='fade';
  // UI sizes are measured on a 1080-high reference canvas, regardless of the
  // delivery project's resolution. Essential Fade's canvas is 2160 high.
  const textUnits=fading?2:1;
  if (!visible.length) throw new Error('没有可输出的非空字幕');
  const rangeFrame = frame(p.rangeStart), tcFrame = frame(p.tcStart);
  const maxFrame = rangeFrame + Math.max(frame(p.duration), ...visible.map(c => frame(c.end)));
  const titles = visible.map((c, i) => {
    const style=subtitleCueStyle(p,c); const start = rangeFrame + frame(c.start), end = rangeFrame + frame(c.end);
    const edges=subtitleFadeEdges(p,visible,i);
    if(fading&&style.textBlur!==0)throw Error('基础渐隐模板目前只验证清晰文字（文字本体模糊为 0）；请先关闭文字本体模糊，或使用基础标题');
    const parameters=fading?`<param name="Fade By" key="9999/2979362530/2/100" value="0"/><param name="Build In" key="9999/10000/2/101" value="${edges.buildIn}"/><param name="Build Out" key="9999/10000/2/102" value="${edges.buildOut}"/><param name="Position" key="9999/10085/10086/1/100/101" value="0 0"/><param name="Layout Position" key="9999/10085/10086/2/358" value="0 0"/>`:`<param name="文字模糊" key="9999/999166631/999166633/5/999166635/14/74" value="${style.textBlur} ${style.textBlur}"/>`;
    if (end <= start) throw new Error(`第 ${i + 1} 句短于一帧，请调整时长`);
    // FCP's attributed-text convention: positive strokeWidth is outline-only;
    // negative keeps the fill as well. Verified against FCP 12.3 roundtrip XML.
    // FCP clamps strokeWidth=0 to -1 when stroke attributes are present.
    // Omit the entire stroke attribute group to actually turn Outline off.
    // NSStrokeWidth is % of font size, while the editor's stroke is in reference
    // pixels. Convert for Essential Fade; legacy Basic Title stays unchanged.
    const stroke=fading?style.strokeWidth/style.fontSize*100:style.strokeWidth;
    const outline=style.strokeEnabled&&style.strokeWidth>0?` strokeColor="${color(style.strokeColor)}" strokeWidth="${-Number(stroke.toFixed(6))}"`:'';
    // Apple's shadowOffset is distance + degrees, NOT an X/Y pair. Text-style
    // blur radius is twice the inspector's blur value (FCP roundtrip verified).
    const distance=Math.hypot(style.shadowX,style.shadowY)*textUnits,angle=(Math.atan2(style.shadowY,style.shadowX)*180/Math.PI+360)%360;
    const shadow=style.shadowEnabled?` shadowColor="${color(style.shadowColor,style.shadowOpacity/100)}" shadowOffset="${Number(distance.toFixed(6))} ${Number(angle.toFixed(6))}" shadowBlurRadius="${style.shadowBlur*2*textUnits}"`:'';
    return `          <title ref="titleEffect" lane="1" offset="${time(start)}" start="0s" duration="${time(end - start)}" name="${x(c.text.slice(0, 80))}" role="titles.字幕">
            ${parameters}
            <text><text-style ref="ts${i + 1}">${x(subtitleOutputText(c, p.mode))}</text-style></text>
            <text-style-def id="ts${i + 1}"><text-style font="${x(style.font)}" fontFace="${x(style.face)}" fontSize="${style.fontSize*textUnits}" fontColor="${color(style.color,style.textOpacity/100)}"${outline} alignment="center" kerning="${style.kerning*textUnits}" lineSpacing="${style.lineSpacing*textUnits}"${shadow}><param name="MotionSimpleValues" key="MotionTextStyle:SimpleValues"><param name="motionTextTracking" key="tracking" value="${style.kerning*textUnits}"/></param></text-style></text-style-def>
            <adjust-transform position="${style.positionX} ${style.positionY}"/>
            <adjust-blend amount="${style.opacity/100}"/>
          </title>`;
  });
  // A subtitle-only NEW project, never an in-place mutation of an existing edit.
  // gap.start=0 means connected title offsets are in gap-local time. Its root
  // offset and sequence tcStart carry the project's display timecode separately.
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE fcpxml>
<fcpxml version="1.10">
  <resources>
    <format id="subtitleFormat" name="FFVideoFormatRateUndefined" frameDuration="${time(1)}" width="${p.width}" height="${p.height}" colorSpace="1-1-1 (Rec. 709)"/>
    <effect id="titleEffect" name="${fading?'Essential Fade':'Basic Title'}" uid="${x(fading?BASIC_FADE_UID:BASIC_TITLE_UID)}"/>
  </resources>
  <library><event name="导演工具箱字幕"><project name="${x(p.name)} · 字幕副本"><sequence format="subtitleFormat" duration="${time(maxFrame)}" tcStart="${time(tcFrame)}" tcFormat="NDF" audioLayout="stereo" audioRate="48k">
      <spine><gap name="字幕定位底轨" offset="${time(tcFrame)}" start="0s" duration="${time(maxFrame)}">
${titles.join('\n')}
      </gap></spine>
    </sequence></project></event></library>
</fcpxml>
`;
}
