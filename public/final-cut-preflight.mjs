// Preflight is performed by the exact native component that will set the range.
// Its authority name is returned by the host bridge; legacy hosts retain their message.
export async function dispatchWithRangePermission(native, dispatch) {
  if(native){
    const permission=await native.postMessage({action:'preflight'});
    const authority=permission?.authority==='fcp-bridge'?'导演工具箱 FCP 交接':'导演工具箱';
    const message=permission?.trusted!==true
      ? `尚未发送素材：${authority}的辅助功能授权未生效。请到“系统设置 → 隐私与安全性 → 辅助功能（设备控制和数据访问）”开启${authority}，然后再点“确认发送”。`
      : permission.busy ? '尚未发送素材：已有片段正在设置入出点，请等待完成后再发送。' : null;
    if(message)throw Object.assign(new Error(message),{beforeImport:true});
  }
  return dispatch();
}
