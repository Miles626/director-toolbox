// Upgrade protection is about unfinished work and user intent, not just PID state.
export function visualNeedsResume(status) {
  const ai = status.ai || {}, settings = status.settings || {};
  if (settings.indexJobIntent === 'pause' || ai.intent === 'pause') return false;
  if ((ai.paused || settings.indexJobPaused) &&
      (ai.pauseReason || settings.indexJobPauseReason) !== 'maintenance') return false;
  return Boolean(ai.running || settings.indexJobActive ||
    (ai.library?.remaining ?? status.stats?.pendingVideoCount ?? 0) > 0);
}

export function verifyIndexRestore(before, after) {
  const sourcePaths = s => (s.sources || []).map(x => `${x.id}:${x.path}`).sort();
  if (JSON.stringify(sourcePaths(before)) !== JSON.stringify(sourcePaths(after))) throw Error('素材目录与升级前不一致，未通过恢复验收');
  if (after.stats.vectorCount < before.stats.vectorCount) throw Error('索引数量减少，未通过恢复验收');
  const pending = after.ai?.library?.remaining ?? after.stats?.pendingVideoCount ?? 0;
  if (visualNeedsResume(before) && pending > 0) {
    if (!after.ai?.running || after.ai.paused) throw Error(`全库还有 ${pending} 个视频未完成，但视觉任务未恢复`);
    if (!after.ai.library || after.ai.library.queued < pending) throw Error(`全库还有 ${pending} 个视频未完成，但没有全部进入续建队列`);
  }
  if (!visualNeedsResume(before) && (before.ai?.paused || before.settings?.indexJobIntent === 'pause') && after.ai?.running) throw Error('用户暂停状态未被保留');
  return { vectors: after.stats.vectorCount, remaining: pending, queued: after.ai?.library?.queued || 0 };
}

export async function restoreIndexJobs(api, before) {
  let after = await api('/api/status');
  if (visualNeedsResume(before) && !after.ai.running) {
    try { await api('/api/ai/index', {}); }
    catch (error) { if (!(await api('/api/status')).ai.running) throw error; }
  }
  if (before.retrieval?.job?.enabled && !before.retrieval.job.paused && after.retrieval?.job?.paused) {
    await api('/api/retrieval/start', {});
  }
  after = await api('/api/status');
  verifyIndexRestore(before, after);
  return after;
}
