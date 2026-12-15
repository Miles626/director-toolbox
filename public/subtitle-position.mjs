// Both FCP axes use percentages of project height: X right, Y up.
export function subtitlePosition(clientX, clientY, rect, {snapPixels=8, bypassSnap=false}={}) {
  if(![clientX,clientY,rect.left,rect.top,rect.width,rect.height].every(Number.isFinite)||rect.height<=0||rect.width<=0)throw new Error('参考画面尺寸不可用');
  const dx=clientX-(rect.left+rect.width/2),dy=clientY-(rect.top+rect.height/2);
  const snappedX=!bypassSnap&&Math.abs(dx)<=snapPixels,snappedY=!bypassSnap&&Math.abs(dy)<=snapPixels;
  const limitX=Math.min(100,rect.width/rect.height*50),round=n=>Math.round(n*10)/10;
  return {positionX:snappedX?0:round(Math.max(-limitX,Math.min(limitX,dx/rect.height*100))),positionY:snappedY?0:round(Math.max(-50,Math.min(50,-dy/rect.height*100))),snappedX,snappedY};
}
