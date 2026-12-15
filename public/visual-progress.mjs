// Library totals remain visible even if the current run is empty or stopped.
export function visualProgress(status = {}) {
  const ai = status.ai || {}, stats = status.stats || {}, library = ai.library || {};
  const total = Math.max(0, library.total ?? stats.videoCount ?? 0);
  const remaining = Math.max(0, library.remaining ?? stats.pendingVideoCount ?? 0);
  const ready = Math.max(0, library.ready ?? stats.readyVideoCount ?? total - remaining);
  return { total, remaining, ready, visible: total > 0 || Boolean(ai.running),
    percent: total ? Math.min(100, ready / total * 100) : 0,
    roundRemaining: Math.max(0, (ai.totalAssets || 0) - (ai.completedAssets || 0)),
    queued: Math.max(0, library.queued || 0), outsideQueue: Math.max(0, library.outsideQueue || 0),
    failed: Math.max(0, library.failed || 0), error: ai.error || '',
    maintenance: ai.pauseReason === 'maintenance', paused: Boolean(ai.paused || ai.phase === 'paused') };
}
