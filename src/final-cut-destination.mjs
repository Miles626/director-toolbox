export const DEFAULT_EVENT = '导演工具箱选片';
export const librarySet = context => [...new Set(context.candidates.map(item => item.path))].sort();
export const librarySession = context => JSON.stringify([context.pid, librarySet(context)]);

export function eventName(value = DEFAULT_EVENT) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 100 || /[\x00-\x1f\x7f]/.test(value)) throw new Error('事件名称须为 1–100 个字符，不能包含换行或控制字符');
  return value.trim();
}

export function defaultDestination(context, saved) {
  if (!context.running) return {destination:null, reason:'Final Cut 未运行，请先打开目标资源库。'};
  if (saved) {
    const exists = context.candidates.some(item => item.path === saved.libraryPath);
    if (exists && saved.session === librarySession(context)) {
      return {destination:{libraryPath:saved.libraryPath,eventName:eventName(saved.eventName)}, reason:'已沿用上次选择的资源库和事件。'};
    }
    return {destination:null, reason:exists ? '打开的资源库或 Final Cut 会话已变化，请确认本次目标。' : '上次选择的资源库已关闭或不可用，请重新选择目标。'};
  }
  return {destination:context.target ? {libraryPath:context.target.path,eventName:DEFAULT_EVENT} : null,
    reason:context.target ? '已识别当前资源库，确认发送后会记住此目标。' : '首次使用，请选择资源库；保存后会默认沿用，不必每次重选。'};
}
