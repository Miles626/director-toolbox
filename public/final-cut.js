import { preciseTime as time } from './clip-range.mjs';
import {selectionReceiptMatches} from './final-cut-selection.mjs';
import {dispatchWithRangePermission} from './final-cut-preflight.mjs';
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));

export function openFinalCutTransfer({api, items, query, onMessage}) {
  if (document.querySelector('.final-cut-dialog')) return;
  const previousFocus = document.activeElement;
  const dialog = document.createElement('dialog');
  dialog.className = 'final-cut-dialog';
  dialog.setAttribute('aria-labelledby', 'final-cut-title');
  dialog.innerHTML = `<form method="dialog"><div class="fcp-heading"><div><p class="eyebrow">FINAL CUT PRO</p><h2 id="final-cut-title">发送到选定资源库</h2></div><button type="button" class="button" data-fcp-close aria-label="关闭发送窗口">关闭</button></div><div class="fcp-content" aria-live="polite"></div><p class="fcp-feedback" role="status"></p><div class="fcp-footer"><button type="button" class="button" data-fcp-refresh>重新识别</button><button type="submit" class="button primary" data-fcp-send disabled>确认发送</button></div></form>`;
  document.body.append(dialog);
  const content = dialog.querySelector('.fcp-content'), feedback = dialog.querySelector('.fcp-feedback');
  const send = dialog.querySelector('[data-fcp-send]'), refresh = dialog.querySelector('[data-fcp-refresh]'), close = dialog.querySelector('[data-fcp-close]');
  let draft = null, destination = null, busy = false, editing = false, generation = 0;
  function finish(restoreFocus = true) {
    if (busy) return;
    generation++; dialog.close(); dialog.remove();
    if (restoreFocus && previousFocus?.isConnected) previousFocus.focus();
  }
  function controls() {
    send.disabled = busy || editing || !draft || !destination;
    refresh.disabled = close.disabled = busy;
    for (const input of content.querySelectorAll('button,input,select')) input.disabled = busy || (!draft && !input.matches('[data-fcp-select]'));
  }
  function renderDestination() {
    const candidates = draft.context.candidates;
    const library = candidates.find(item => item.path === destination?.libraryPath);
    content.innerHTML = `<p>${escape(draft.reason)}</p>
      ${library ? `<div class="fcp-destination"><span>发送至 · 下次默认沿用</span><strong>${escape(library.name)}</strong><strong class="fcp-event-name">→ ${escape(destination.eventName)}</strong><code>${escape(library.path)}</code></div>` : ''}
      <button type="button" class="button" data-fcp-change aria-expanded="${editing}">＋ ${destination ? '更换目标' : '选择目标'}</button>
      ${editing ? `<section class="fcp-target-editor" aria-label="更换投递目标"><label for="fcp-library">资源库（Final Cut 当前已打开）</label><select id="fcp-library"><option value="">请选择资源库</option>${candidates.map(item => `<option value="${escape(item.path)}" ${item.path === destination?.libraryPath ? 'selected' : ''}>${escape(item.name)}</option>`).join('')}</select><code class="fcp-selected-path">${escape(destination?.libraryPath || '')}</code><label for="fcp-event-name">事件名称</label><input id="fcp-event-name" value="${escape(destination?.eventName || draft.eventName)}" maxlength="100" autocomplete="off"/><p class="fcp-policy">已有同名事件则继续追加，否则新建。这里按名称指定事件，不读取资源库内部数据库。</p><div class="fcp-target-actions"><button type="button" class="button primary" data-fcp-apply>保存并使用此目标</button>${destination ? '<button type="button" class="button" data-fcp-cancel>取消更换</button>' : ''}</div></section>` : ''}
      <ul class="fcp-clips">${draft.items.map(item => `<li><span>${escape(item.name)}</span><strong>${time(item.startTime)} – ${time(item.endTime)}</strong></li>`).join('')}</ul><p class="fcp-policy">链接原素材，不移动文件、不修改剪辑时间线。目标会保存在本机；打开的资源库发生变化时需重新确认。</p>`;
    content.querySelector('[data-fcp-change]').addEventListener('click', () => {
      if (busy) return;
      editing = !editing || !destination; renderDestination(); content.querySelector('select')?.focus();
    });
    content.querySelector('select')?.addEventListener('change', event => {content.querySelector('.fcp-selected-path').textContent = event.target.value;});
    content.querySelector('[data-fcp-cancel]')?.addEventListener('click', () => {editing = false; renderDestination();});
    content.querySelector('[data-fcp-apply]')?.addEventListener('click', async () => {
      const libraryPath = content.querySelector('select').value;
      const eventName = content.querySelector('input').value.trim();
      if (!libraryPath || !eventName) {feedback.textContent = '请选择资源库并填写事件名称。'; return;}
      busy = true; controls(); feedback.textContent = '正在校验并保存目标…';
      try {
        const result = await api('/api/final-cut/destination', {method:'POST',body:JSON.stringify({id:draft.id,libraryPath,eventName,confirmed:true})});
        destination = result.destination; editing = false; draft.reason = '已记住此目标，后续选片默认发往这里。';
        feedback.textContent = '目标已保存，尚未发送素材。'; renderDestination();
      } catch (error) {feedback.textContent = error.message;}
      finally {busy = false; controls();}
    });
    controls();
  }
  async function identify() {
    const current = ++generation;
    draft = destination = null; editing = false;
    send.disabled = refresh.disabled = true; send.textContent = '确认发送'; feedback.textContent = '';
    content.innerHTML = '<p class="fcp-loading">正在检查打开的资源库及上次投递目标…</p>';
    try {
      const result = await api('/api/final-cut/prepare', {method:'POST',body:JSON.stringify({items,query})});
      if (!dialog.isConnected || current !== generation) return;
      if (!result.id || !result.context || !('destination' in result)) throw new Error('后台尚未更新，请稍后刷新导演工具箱再试。');
      draft = result; destination = result.destination; editing = !destination; renderDestination();
    } catch (error) {
      if (current === generation && dialog.isConnected) {content.textContent = ''; feedback.textContent = error.message;}
    } finally {if (current === generation) refresh.disabled = false;}
  }
  dialog.querySelector('form').addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || editing || !draft || !destination) return;
    busy = true; controls(); send.textContent = '正在复核并发送…'; feedback.textContent = '正在检查目标资源库，请稍候。';
    try {
      const result = await dispatchWithRangePermission(window.webkit?.messageHandlers?.mediaRange,
        ()=>api('/api/final-cut/send', {method:'POST',body:JSON.stringify({id:draft.id,...destination,confirmed:true})}));
      content.innerHTML = `<div class="fcp-destination"><strong>素材已发送 · 正在准备选区</strong><code>${escape(result.libraryPath)}</code><span>事件：${escape(result.eventName)}</span></div>
        <p data-fcp-selection-status role="status">等待 Final Cut 导入并选中范围…</p>
        <ul class="fcp-clips">${(result.selections || []).map((item,index)=>`<li><span>${escape(item.label)}<br>${time(item.startTime)} – ${time(item.endTime)}</span><button class="button" type="button" data-fcp-select="${index}">${result.itemCount===1?'重试选区':'选中这一段'}</button></li>`).join('')}</ul>
        <p class="fcp-policy">链接原素材并选中对应范围，后续由你在 Final Cut 中操作。</p>`;
      const heading=content.querySelector('.fcp-destination strong'), status=content.querySelector('[data-fcp-selection-status]');
      async function choose(index) {
        const expected=result.selections[index];
        if(!expected)return;
        const native=window.webkit?.messageHandlers?.mediaRange;
        if(!native){heading.textContent='素材已发送 · 选区未就绪';status.textContent='自动选区请使用正式版导演工具箱 App。浏览器中可在 FCP 点击本次镜头的收藏范围，核对入出点后再按 Q；不要重复发送。';return;}
        busy=true;controls();heading.textContent='素材已发送 · 正在选中范围';status.textContent='正在 Final Cut 中选中这一段，请暂时不要切换窗口…';
        try{
          let timer;
          const locate=async()=>{
            for(let attempt=0;attempt<4;attempt++){
              try{return await native.postMessage({id:result.selectionId,index});}
              catch(error){
                // Import may temporarily hide FCP's main editor. Only retry
                // this read-only preflight, never import or a partial selection.
                if(attempt===3||!String(error.message).includes('无法确认当前项目和播放头'))throw error;
                status.textContent='Final Cut 正在完成导入，等待项目窗口就绪…';
                await new Promise(resolve=>setTimeout(resolve,1000));
              }
            }
          };
          const receipt=await Promise.race([locate(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('选区核验等待超时，请检查 FCP 窗口后重试')),60000);})]).finally(()=>clearTimeout(timer));
          if(!selectionReceiptMatches(expected,receipt))throw Error('入出点核验未通过，选区尚未就绪');
          // Selection is the end of this handoff. Keep verification internal;
          // don't bring the toolbox forward or add a success acknowledgement.
          if(result.itemCount===1){busy=false;finish(false);}
          else {heading.textContent='素材已发送';status.textContent=`已选中 ${time(receipt.startTime)} – ${time(receipt.endTime)}`;}
        }catch(error){heading.textContent='素材已发送 · 选区未就绪';status.textContent=`${error.message}。可以“重试选区”，不会重复导入；请在 Final Cut 中确认范围后继续操作。`;}
        finally{busy=false;controls();}
      }
      for(const button of content.querySelectorAll('[data-fcp-select]'))button.addEventListener('click',()=>{if(!busy)choose(Number(button.dataset.fcpSelect));});
      feedback.textContent = '原素材未搬动；重试选区不会重新发送素材。';
      const note = document.querySelector('.drawer .final-cut-note');
      if (note) note.textContent = `发送至：${result.libraryPath} → ${result.eventName}。后续默认沿用，可通过“＋ 更换目标”切换。`;
      draft = null; refresh.hidden = send.hidden = true; refresh.style.display=send.style.display='none';close.textContent = '完成';
      if(result.selections?.length===1)await choose(0);
      else {heading.textContent='素材已发送 · 请选择一个镜头';status.textContent='批量发送后，点击某一条“选中这一段”，再到 Final Cut 继续操作。';}
    } catch (error) {
      feedback.textContent = error.message;
      if(error.beforeImport)send.textContent='确认发送';
      else {draft=null;send.textContent='请重新识别后发送';}
    } finally {busy = false; controls(); if(dialog.isConnected)close.focus();}
  });
  close.addEventListener('click', () => finish()); refresh.addEventListener('click', identify);
  dialog.addEventListener('cancel', event => {event.preventDefault(); finish();});
  dialog.showModal(); identify();
}
