// Loaded by the media component on demand. A dialog survives shell status refreshes.
export function openScreenshotSearch() {
  if (document.querySelector('#screenshot-search')) return;
  const panel = document.createElement('dialog');
  panel.id = 'screenshot-search';
  panel.setAttribute('aria-labelledby', 'screenshot-heading');
  panel.innerHTML = `<style>
    #screenshot-search {
      box-sizing:border-box; width:min(1240px,calc(100vw - 32px)); max-width:none;
      max-height:92vh; padding:0; overflow:hidden; color:var(--text); background:var(--panel);
      border:1px solid var(--line); border-radius:16px; box-shadow:var(--shadow);
    }
    #screenshot-search[open] {display:flex;flex-direction:column}
    #screenshot-search::backdrop {background:rgb(0 0 0 / .38)}
    #screenshot-search header, #screenshot-search .shot-body {padding:18px clamp(16px,2vw,28px)}
    #screenshot-search header {display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid var(--line)}
    #screenshot-search h2 {margin:0;font-size:21px}
    #screenshot-search .shot-body {overflow:auto;overscroll-behavior:contain}
    #screenshot-search [data-drop] {
      display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;
      width:100%;min-height:146px;padding:16px;cursor:pointer;border:1.5px dashed var(--line-strong);
      border-radius:12px;color:inherit;background:var(--panel-high);overflow-wrap:anywhere;
    }
    #screenshot-search [data-drop]:is(:hover,:focus-visible), #screenshot-search.dragging [data-drop] {border-color:var(--accent);outline:2px solid var(--accent);outline-offset:-2px}
    #screenshot-search [data-drop] strong {font-size:17px}
    #screenshot-search [data-drop] small, #screenshot-search figcaption {color:var(--muted)}
    #screenshot-search [data-drop] .button {pointer-events:none}
    #screenshot-search [data-drop].received {min-height:58px;flex-direction:row;flex-wrap:wrap}
    #screenshot-search .received small {display:none}
    #screenshot-search canvas {max-width:100%;width:auto;max-height:min(32vh,340px);touch-action:none;cursor:crosshair;margin-top:14px}
    #screenshot-search .shot-modes, #screenshot-search [data-index] {display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin:14px 0 0}
    #screenshot-search [role=status]:empty {display:none}
    #screenshot-search section {border-top:1px solid var(--line);padding:16px 0;overflow-wrap:anywhere}
    #screenshot-search .shot-match {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:14px}
    #screenshot-search figure {margin:0;min-width:0}
    #screenshot-search figure:only-of-type {grid-column:1/-1;width:100%;max-width:600px}
    @media (max-width:640px) { #screenshot-search .shot-match {grid-template-columns:minmax(0,1fr)} }
    #screenshot-search figure img {display:block;width:100%;height:clamp(145px,25vh,290px);object-fit:contain;background:var(--panel-high);border-radius:8px}
    #screenshot-search figcaption {margin-top:5px}
    #screenshot-search .shot-match > button, #screenshot-search video {grid-column:1/-1;justify-self:start}
    #screenshot-search video {width:min(100%,780px);max-height:46vh}
  </style>
  <header><h2 id="screenshot-heading">截图检索</h2><button class="button" data-close>关闭</button></header>
  <div class="shot-body">
    <input type="file" accept="image/png,image/jpeg,image/webp" hidden>
    <button type="button" data-drop><strong>将截图拖到这里</strong><span class="button">点击选择图片</span><small>也可以直接粘贴截图</small></button>
    <canvas hidden aria-label="查询截图，可拖动框选画面"></canvas>
    <p data-hint hidden>可在截图上拖动框选画面。 <button class="button small" data-reset>使用整张截图</button></p>
    <div class="shot-modes"><button class="button primary" data-mode="source" disabled>找原片</button><button class="button" data-mode="similar" disabled>找相似画面</button></div>
    <p data-index><span></span> <button class="button small" hidden></button></p>
    <p role="status" aria-live="polite"></p><div data-results></div></div>`;
  document.body.append(panel);
  const $ = selector => panel.querySelector(selector);
  const status = $('[role=status]'), results = $('[data-results]'), canvas = $('canvas');
  const ctx = canvas.getContext('2d');
  const original = document.createElement('canvas');
  let crop = null, anchor = null, revision = 0, controller;
  function clearResults() {
    revision++;
    controller?.abort();
    results.replaceChildren();
    status.textContent = '';
  }
  function draw() {
    ctx.drawImage(original, 0, 0);
    if (crop) {
      ctx.strokeStyle = '#1689ff';
      ctx.lineWidth = Math.max(2, canvas.width / 240);
      ctx.strokeRect(...crop);
    }
  }
  function point(e) {
    const box = canvas.getBoundingClientRect();
    return [Math.min(canvas.width, Math.max(0,(e.clientX-box.left)*canvas.width/box.width)),
      Math.min(canvas.height, Math.max(0,(e.clientY-box.top)*canvas.height/box.height))];
  }
  canvas.onpointerdown = e => {
    clearResults(); anchor = point(e); crop = null; draw(); canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove = e => {
    if (!anchor) return;
    const [x,y] = point(e);
    crop = [Math.min(anchor[0],x),Math.min(anchor[1],y),Math.abs(x-anchor[0]),Math.abs(y-anchor[1])];
    draw();
  };
  canvas.onpointerup = canvas.onpointercancel = () => {
    anchor = null;
    if (crop && Math.min(crop[2], crop[3]) < 8) crop = null;
    draw();
  };
  $('[data-reset]').onclick = () => {clearResults(); crop = null; draw();};
  const modes = [...panel.querySelectorAll('[data-mode]')];
  const drop = $('[data-drop]');
  function showFile(name) {
    drop.classList.toggle('received', Boolean(name));
    drop.querySelector('strong').textContent = name ? '已接收 ' + name : '将截图拖到这里';
    drop.querySelector('span').textContent = name ? '更换图片' : '点击选择图片';
  }
  async function receive(file) {
    if (!file) return;
    clearResults();
    const token = revision;
    for (const b of modes) b.disabled = true;
    canvas.hidden = $('[data-hint]').hidden = true;
    showFile();
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      if (token !== revision) return;
      const scale = Math.min(1, 960 / Math.max(image.width, image.height));
      canvas.width = original.width = Math.round(image.width * scale);
      canvas.height = original.height = Math.round(image.height * scale);
      if (Math.min(canvas.width,canvas.height)<8) throw Error('图片尺寸太小');
      original.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
      crop = anchor = null; draw();
      canvas.hidden = $('[data-hint]').hidden = false;
      showFile(file.name || '粘贴的截图');
      for (const b of modes) b.disabled = false;
    } catch { if (token === revision) status.textContent = '无法读取图片，请使用 PNG、JPEG 或 WebP 截图。'; }
    finally { URL.revokeObjectURL(url); }
  }
  const file = $('input');
  file.onchange = () => {receive(file.files[0]);file.value='';};
  drop.onclick = () => file.click();
  panel.ondragover = e => {
    e.preventDefault();
    panel.classList.add('dragging');
  };
  panel.ondragleave = e => {
    if (!panel.contains(e.relatedTarget)) panel.classList.remove('dragging');
  };
  panel.ondrop = e => {e.preventDefault();panel.classList.remove('dragging');receive(e.dataTransfer.files[0]);};
  panel.onpaste = e => {
    const image = [...e.clipboardData.items].find(item=>item.type.startsWith('image/'));
    if (image) { e.preventDefault(); receive(image.getAsFile()); }
  };
  function element(parent, type, value) {
    const el = document.createElement(type);
    if (value != null) el.textContent = value;
    parent.append(el);
    return el;
  }
  function display(rows, source, image) {
    const groups = new Map();
    for (const row of rows) {
      let group = groups.get(row.assetId);
      if (!group) {
        group = element(results,'section');
        element(group,'strong',row.name);
        element(group,'p',row.path).style.overflowWrap='anywhere';
        const reveal = element(group,'button','在访达中显示');
        reveal.className='button small';
        reveal.onclick=async()=>{
          try { const r=await fetch('/api/assets/'+encodeURIComponent(row.assetId)+'/reveal',{method:'POST'});if(!r.ok)throw Error((await r.json()).error); }
          catch(e){status.textContent=e.message;}
        };
        const basket=element(group,'button',row.inBasket?'已在素材篮':'加入素材篮');
        basket.className='button small'; basket.disabled=row.inBasket;
        basket.onclick=async()=>{
          try {
            const r=await fetch('/api/basket/'+encodeURIComponent(row.assetId),{method:'POST'});
            if (!r.ok) throw Error((await r.json()).error);
            basket.textContent='已在素材篮';basket.disabled=true;
          } catch(e){status.textContent=e.message;}
        };
        groups.set(row.assetId,group);
      }
      const time = source ? row.matchTime : row.startTime;
      const line = element(group,'div');
      line.className='shot-match';
      for (const [url,label] of [[source && image,'查询截图'],[row.frameImage || row.thumbnailUrl,'影片画面']]) {
        if (!url) continue;
        const figure=element(line,'figure');
        const img=element(figure,'img'); img.src=url;img.alt=label;
        if (source) element(figure,'figcaption',label);
      }
      const play = element(line,'button','播放 '+Math.floor(time/60)+'分'+(time%60).toFixed(2)+'秒附近');
      play.className='button small';
      play.onclick=()=>{
        results.querySelector('video')?.remove();
        const video=element(line,'video');video.controls=true;
        video.src=row.mediaUrl;video.onloadedmetadata=()=>{video.currentTime=time;video.play().catch(()=>{});};
      };
    }
  }
  async function search(mode) {
    clearResults();
    const token=revision;
    controller=new AbortController();
    const area=crop || [0,0,canvas.width,canvas.height];
    const query=document.createElement('canvas');query.width=Math.round(area[2]);query.height=Math.round(area[3]);
    query.getContext('2d').drawImage(original,...area,0,0,query.width,query.height);
    const image=query.toDataURL('image/jpeg',.82);
    const source=mode==='source';
    status.textContent=source?'正在核对原片画面，首轮未匹配时会自动扩大范围…':'正在查找相似镜头…';
    try {
      const r=await fetch('/api/search/screenshot',{method:'POST',headers:{'Content-Type':'application/json'},signal:controller.signal,body:JSON.stringify({image:image.split(',')[1],mode})});
      const data=await r.json();
      if (token!==revision) return;
      if (!r.ok) throw Error(data.error || '检索失败');
      const rows=source ? data.scenes.filter(row=>row.frameScore>=.78) : data.scenes;
      status.textContent=rows.length ? (source?'以下候选画面与截图接近，请对照确认来源。':'找到相似镜头，按画面相关度排列。') :
        (source?'已检索的候选中没有找到可核对的匹配画面。':'当前可检索的视频索引中没有结果。');
      if (source && data.expanded) status.textContent+=' 已扩大范围，共核对 '+(data.attempted-data.unavailable)+' 个可读片段。';
      if (data.unavailable) status.textContent+=' 有 '+data.unavailable+' 个候选片段无法读取原片。';
      display(rows,source,image);
    } catch(e) {if(token===revision)status.textContent='检索失败：'+e.message;}
  }
  for (const b of modes) b.onclick=()=>search(b.dataset.mode);
  $('[data-close]').onclick=()=>panel.close();
  panel.onclose=()=>{clearTimeout(timer);clearResults();panel.remove();};
  const indexText = $('[data-index] span'), indexButton = $('[data-index] button');
  let timer;
  async function updateIndex() {
    clearTimeout(timer);
    try {
      const res = await fetch('/api/search/screenshot-index');
      if (!res.ok || !panel.isConnected) return;
      const state = await res.json();
      indexText.textContent = '截图索引已完成 '+state.ready+' / '+state.total+' 部';
      if (state.partial) indexText.textContent+='，部分时段可查 '+state.partial+' 部';
      if (state.error) indexText.textContent+='，读取失败 '+state.error+' 部';
      if (state.paused) indexText.textContent+='，已请求暂停';
      const active = state.exists && !state.paused && state.ready+state.partial+state.error < state.total;
      indexButton.hidden = state.ready === state.total;
      indexButton.textContent = active ? '暂停补建' : '补建截图索引';
      indexButton.onclick = async () => {
        indexButton.disabled = true;
        try {
          const res = await fetch('/api/search/screenshot-index',{method:'POST',headers:{'Content-Type':'application/json'},
            body:JSON.stringify({action:active?'pause':'start'})});
          if (!res.ok) throw Error('索引操作未完成');
          await updateIndex();
        } catch(error) {status.textContent=error.message;}
        finally {indexButton.disabled=false;}
      };
    } catch {indexText.textContent='暂时无法读取截图索引进度';}
    finally {if (panel.isConnected) timer=setTimeout(updateIndex,15000);}
  }
  updateIndex();
  panel.showModal();
}
