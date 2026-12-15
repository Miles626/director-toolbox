const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const names={visual:'画面索引',asr:'台词识别',ocr:'画面文字'};
export function renderIndexFailures({report,busy,error,open=new Set()}) {
  const rows=report?.rows||[],job=report?.job||{},failed=rows.filter(r=>r.failures.length).length;
  return `<section class="settings-card index-repair-panel" id="index-failures-panel" aria-label="失败文件检查与单条重试"><div class="section-header"><div><h2 class="settings-title">失败文件检查与单条重试</h2><p class="settings-description">只检查失败记录；重试只处理所选视频的失败步骤，保留已完成结果和其他影片的任务。</p></div><button class="button primary" data-action="check-index-failures" ${busy||job.running?'disabled':''}>${busy==='check'?'正在开始检测…':job.running?'正在检查…':'检查失败文件'}</button></div>
  ${error||report?.unavailable?`<p class="error-message" role="alert">${esc(error||report.unavailable)}<button class="button small" data-action="refresh-index-failures">刷新失败列表</button></p>`:''}
  ${job.total?`<div class="repair-check-progress" role="status"><strong>失败文件检测 ${job.percent||0}%</strong><progress max="100" value="${job.percent||0}" aria-label="失败文件检测进度"></progress><span>${job.completed} / ${job.total} 条 · ${esc(job.running?job.current:'检测结束')}${job.error?' · '+esc(job.error):''}</span></div>`:''}
  <p class="settings-description">${report?`${failed} 条视频存在失败步骤${rows.length>failed?` · ${rows.length-failed} 条已提交重试`:''}`:'正在读取失败记录…'}</p>
  <div class="repair-file-list">${rows.map(row=>{
    const states=Object.values(row.retry?.states||{}),done=states.length&&states.every(s=>s==='ready');
    const grouped=[];
    for(const f of row.failures){const same=grouped.find(g=>g.title===f.title&&g.action===f.action&&g.cursor===f.cursor);if(same)same.labels.push(names[f.kind]);else grouped.push({...f,labels:[names[f.kind]]});}
    const retry=done?'本条重试完成':states.includes('error')?'本条重试仍有失败步骤':row.retry?.textPaused||row.retry?.visualPaused?'已排队，等待你继续对应索引':'已提交，只处理本条视频';
    return `<article class="repair-file" aria-label="${esc(row.name)}"><div class="repair-file-heading"><strong>${esc(row.name)}</strong><span class="repair-status">${done?'重试完成':row.failures.length?'需处理':'已提交'}</span></div><p class="repair-path">${esc(row.path)}</p>
    ${grouped.map(f=>`<div class="repair-step"><strong>${f.labels.join(' / ')}${f.cursor?` · ${Number(f.cursor).toFixed(1)} 秒`:''}：${esc(f.title)}</strong><p>${esc(f.action)}</p></div>`).join('')}
    ${row.check?`<div class="repair-check-result ${row.check.ok?'ok':'blocked'}"><strong>检测结果：${esc(row.check.title)}</strong><p>${esc(row.check.action)}</p></div>`:''}
    ${row.retry?`<p role="status" class="repair-retry-state">${esc(retry)} · ${Object.entries(row.retry.states||{}).map(([k,v])=>`${names[k]}：${({ready:'完成',pending:'等待处理',running:'处理中',error:'失败',unknown:'等待确认'})[v]||'等待确认'}`).join(' / ')}</p>`:''}
    <div class="repair-actions"><button class="button small" data-action="reveal-failed-file" data-id="${esc(row.id)}">定位原文件</button><button class="button small primary" data-action="retry-index-file" data-id="${esc(row.id)}" ${busy||job.running||!row.failures.length?'disabled':''}>${busy===row.id?'正在检测并提交…':'重新检测并重试'}</button></div>
    <details data-repair-detail="${esc(row.id)}" ${open.has(row.id)?'open':''}><summary>技术详情</summary><pre>${esc(row.failures.map(f=>`${names[f.kind]}：${f.error}`).concat(row.check?.detail||[]).join('\n'))}</pre></details></article>`;
  }).join('')}${report&&!rows.length&&!report.unavailable?'<p class="repair-empty">目前没有失败记录。尚未处理的视频仍会按原队列继续。</p>':''}</div></section>`;
}
