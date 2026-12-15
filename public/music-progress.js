// The catalogue excludes standalone references. Pending and failed files are not ready.
export function analysisProgress(ready, total) {
  if (!Number.isFinite(total) || total <= 0) return {percent: null, label: '—'};
  const done = Math.max(0, Math.min(total, Number.isFinite(ready) ? ready : 0));
  const percent = done * 100 / total;
  if (!done || done === total) return {percent, label: percent + '%'};
  // Small libraries can finish in one batch. Large ones should never look stuck or done early.
  if (percent < 0.01) return {percent, label: '<0.01%'};
  if (percent > 99.99) return {percent, label: '>99.99%'};
  const label = percent < 1 || percent >= 99.95 ? percent.toFixed(2) : String(+percent.toFixed(1));
  return {percent, label: label + '%'};
}
