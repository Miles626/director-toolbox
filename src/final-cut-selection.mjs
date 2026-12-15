import path from 'node:path';
import {frameRate} from '../public/clip-range.mjs';

// FCP's browser selection is UI state, not asset-clip.start/duration.
// Use frame-exact bounds and a per-delivery name to identify only this import.
export function selectionItems(items, deliveryId) {
  if (!/^[a-f0-9-]{36}$/i.test(deliveryId)) throw Error('选区交接标识无效');
  return items.map((item, index) => {
    const rate = frameRate(item.asset.fps);
    const startFrame = item.frameSelection?.startFrame ?? Math.ceil((item.startTime ?? 0) * rate.fps - 1e-6);
    const endFrame = item.frameSelection?.endFrame ?? Math.floor((item.endTime ?? item.asset.duration) * rate.fps + 1e-6);
    if (!Number.isSafeInteger(startFrame) || !Number.isSafeInteger(endFrame) || startFrame < 0 || endFrame <= startFrame || endFrame > Math.floor(item.asset.duration * rate.fps + 1e-6)) throw Error('镜头范围不足一帧或超出原素材');
    const startTime = startFrame / rate.fps, endTime = endFrame / rate.fps;
    const stem = path.basename(item.asset.name, item.asset.extension || path.extname(item.asset.name));
    const browserName = `${stem} · ${startTime.toFixed(2)}s–${endTime.toFixed(2)}s · 选片-${deliveryId}-${index + 1}`;
    return {...item, startTime, endTime, frameSelection:{startFrame,endFrame}, browserName, favoriteRange:true};
  });
}

export function selectionPlan(draft, index = 0) {
  if (!Number.isInteger(index) || index < 0 || index >= draft.selectionItems.length) throw Error('请选择本次发送中的一个镜头');
  const item = draft.selectionItems[index];
  return {pid:draft.context.pid, libraryPath:draft.result.libraryPath, eventName:draft.result.eventName,
    label:item.browserName, startTime:item.startTime, endTime:item.endTime,
    startFrame:item.frameSelection.startFrame, endFrame:item.frameSelection.endFrame,
    fps:frameRate(item.asset.fps).fps, itemCount:draft.selectionItems.length, index};
}
