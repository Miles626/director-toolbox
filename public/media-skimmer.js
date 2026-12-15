import { clipBounds, selectFrame, preciseTime } from './clip-range.mjs';

// These controls live in the media component even when the host supplies the header.
function mountSearchTools(form, button) {
  const header = form.closest('.topbar');
  const searches = document.createElement('div');
  searches.className = 'media-search-tools';
  header.classList.add('media-search-toolbar');
  if (!document.getElementById('media-search-toolbar-style')) {
    const style = document.createElement('style');
    style.id = 'media-search-toolbar-style';
    style.textContent = `
      .topbar.media-search-toolbar {
        display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px;
        container: media-toolbar / inline-size;
      }
      .media-search-tools {
        display: flex; align-items: center; gap: 8px; flex: 1 1 240px; min-width: 0;
      }
      .media-search-tools .search-box { flex: 1; min-width: 0; max-width: 720px; }
      .media-search-tools .button { flex: none; }
      .media-search-toolbar .top-actions { align-items: center; flex-wrap: wrap; margin-inline-start: auto; }
      .topbar.media-search-toolbar .top-actions .button[data-action="scan"] { display: inline-flex; }
      @container media-toolbar (max-width: 860px) {
        .media-search-toolbar .top-actions .button-label { display: none; }
        .media-search-toolbar .top-actions .button { min-width: 36px; padding-inline: 9px; justify-content: center; }
      }`;
    document.head.append(style);
  }
  // Keep compact icon buttons named for keyboard and screen-reader users.
  for (const action of header.querySelectorAll('[data-action="scan"], [data-action="add-source"]')) {
    action.setAttribute('aria-label', action.textContent.trim());
    if (!action.title) action.title = action.textContent.trim();
  }
  button.classList.add('ghost');
  button.title = '用截图查找原片或相似画面';
  form.before(searches);
  searches.append(form, button);
}

// Only the hovered card owns a decoder. No background playback or proxy files.
export function bindCardSkimmers({ root, findAsset, openPreview, notify }) {
  const searchBar = root.querySelector('#global-search-form');
  if (searchBar) {
    const button = document.createElement('button');
    button.className = 'button';
    button.type = 'button';
    button.textContent = '截图检索';
    button.onclick = async () => {
      try {
        const {openScreenshotSearch} = await import('/api/search/screenshot-ui.mjs');
        openScreenshotSearch();
      } catch (error) { notify('截图检索无法打开：' + error.message); }
    };
    button.setAttribute('aria-haspopup', 'dialog');
    if (document.documentElement.dataset.surface === 'final-cut') {
      searchBar.after(button);
    } else {
      mountSearchTools(searchBar, button);
    }
  }
  let active = null;
  const listeners = [];
  function stop() {
    if (!active) return;
    clearTimeout(active.timer);
    active.video.pause();
    active.video.removeAttribute('src');
    active.video.load();
    active.video.remove(); active.line.remove(); active.label.remove();
    active = null;
  }
  function start(visual, event) {
    stop();
    const asset = findAsset(visual.dataset.preview);
    if (asset?.type !== 'video') return;
    let bounds;
    try { bounds = clipBounds(asset, asset.sceneId ? asset : null); } catch { return; }
    const video = document.createElement('video');
    video.muted = true; video.playsInline = true; video.preload = 'metadata';
    const line = document.createElement('i'); line.className = 'skimmer-line';
    const label = document.createElement('span'); label.className = 'skimmer-label';
    label.textContent = '正在读取画面…';
    const session = active = { visual, asset, bounds, video, line, label, target: bounds.first, ready: false };
    const seek = () => {
      if (active !== session || video.readyState < 1 || video.seeking) return;
      if (!session.ready || Math.abs(video.currentTime * bounds.fps - session.target) > 0.1) {
        video.currentTime = session.target / bounds.fps;
      }
    };
    session.seek = seek;
    video.addEventListener('loadedmetadata', seek);
    video.addEventListener('loadeddata', () => { session.ready = true; seek(); });
    video.addEventListener('seeked', () => {
      if (active !== session) return;
      session.ready = true;
      label.textContent = `${preciseTime(video.currentTime)} · 点击锁定入点`;
      seek();
    });
    video.addEventListener('error', () => { if (active === session) label.textContent = '无法预览 · 点击查看原素材'; });
    visual.prepend(video); visual.append(line, label);
    move(visual, event);
    session.timer = setTimeout(() => { if (active === session) video.src = asset.mediaUrl; }, 180);
  }
  function move(visual, event) {
    if (active?.visual !== visual || event.target.closest('button')) return;
    const rect = visual.getBoundingClientRect();
    const fraction = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    active.target = Math.round(active.bounds.first + fraction * (active.bounds.last - active.bounds.first - 1));
    active.line.style.left = `${fraction * 100}%`;
    active.seek();
  }
  for (const visual of root.querySelectorAll('[data-preview]')) {
    const enter = event => start(visual, event);
    const moveHandler = event => move(visual, event);
    const leave = () => { if (active?.visual === visual) stop(); };
    const click = event => {
      if (event.target.closest('button') || active?.visual !== visual) return;
      if (active.video.error) return; // Fall back to the regular detail drawer.
      event.stopPropagation();
      if (!active.ready || active.video.seeking || Math.abs(active.video.currentTime * active.bounds.fps - active.target) > 0.1) {
        notify('正在定位这一帧，请画面加载后再点击锁定'); return;
      }
      const time = active.video.currentTime, sceneId = active.asset.sceneId;
      stop();
      openPreview(visual.dataset.preview, {time, sceneId});
    };
    for (const [name, handler] of [['pointerenter', enter], ['pointermove', moveHandler], ['pointerleave', leave], ['click', click]]) {
      visual.addEventListener(name, handler);
      listeners.push(() => visual.removeEventListener(name, handler));
    }
  }
  return () => { stop(); listeners.forEach(remove => remove()); };
}

export function trimControls() {
  return `<section class="clip-trim" aria-label="片段选点">
    <div class="trim-heading"><strong>选定发送片段</strong><output data-trim-cursor></output></div>
    <input class="trim-slider" type="range" step="1" aria-label="逐帧浏览并设置入点" disabled />
    <div class="trim-values"><span>入点 <strong data-trim-in></strong></span><span>出点 <strong data-trim-out></strong></span><span>时长 <strong data-trim-duration></strong></span></div>
    <div class="trim-buttons"><button class="button small" type="button" data-trim="prev" aria-label="上一帧">← 上一帧</button><button class="button small" type="button" data-trim="next" aria-label="下一帧">下一帧 →</button><button class="button small" type="button" data-trim="in">设为入点 I</button><button class="button small" type="button" data-trim="out">设为出点 O</button><button class="button small" type="button" data-trim="reset">重置</button></div>
    <p>拖动滑条或逐帧微调会锁定入点；播放只浏览，不改变已选入点。出点不含该帧，O 保留当前帧。时间为原片经过时间。</p>
  </section>`;
}

export function bindTrimPlayer({player, panel, getSelection, notify}) {
  if (!player || !panel) return null;
  const slider = panel.querySelector('.trim-slider');
  const send = document.querySelector('[data-action="send-final-cut"]');
  let target = null, disposed = false, ready = false;
  function update() {
    const s = getSelection(); if (!s) return;
    slider.min = s.bounds.first; slider.max = s.bounds.last - 1;
    slider.value = s.cursor;
    slider.setAttribute('aria-valuetext', preciseTime(s.cursor / s.bounds.fps));
    panel.querySelector('[data-trim-cursor]').textContent = `预览 ${preciseTime(s.cursor / s.bounds.fps)}`;
    panel.querySelector('[data-trim-in]').textContent = preciseTime(s.inFrame / s.bounds.fps);
    panel.querySelector('[data-trim-out]').textContent = preciseTime(s.outFrame / s.bounds.fps);
    panel.querySelector('[data-trim-duration]').textContent = `${((s.outFrame - s.inFrame) / s.bounds.fps).toFixed(3)} 秒`;
    slider.disabled = !ready;
    for (const button of panel.querySelectorAll('button')) button.disabled = !ready;
    if (send) send.disabled = !ready || target !== null || player.seeking;
  }
  function seek() {
    if (disposed || target === null || player.readyState < 1 || player.seeking) return;
    const s = getSelection();
    if (Math.abs(player.currentTime * s.bounds.fps - target) < 0.1 && player.readyState >= 2) {
      target = null; ready = true; update(); return;
    }
    player.currentTime = target / s.bounds.fps;
  }
  function select(frame, setIn = true) {
    const s = getSelection();
    s.cursor = Math.max(s.bounds.first, Math.min(s.bounds.last - 1, frame));
    if (setIn) { s.inFrame = s.cursor; s.outFrame = Math.max(s.outFrame, s.inFrame + 1); }
    player.pause(); target = s.cursor; update(); seek();
  }
  function perform(action) {
    if (!ready || target !== null || player.seeking) { notify('请等待画面定位完成'); return; }
    const s = getSelection();
    if (action === 'prev' || action === 'next') return select(s.cursor + (action === 'prev' ? -1 : 1));
    if (action === 'reset') { s.outFrame = s.bounds.last; return select(s.bounds.first); }
    if (action === 'in') return select(selectFrame(s.bounds, player.currentTime));
    if (action === 'out') {
      const out = selectFrame(s.bounds, player.currentTime) + 1;
      if (out <= s.inFrame) return notify('出点必须晚于入点，请先浏览到需要结束的位置');
      s.outFrame = out; player.pause(); update();
    }
  }
  const input = () => select(Number(slider.value));
  const click = event => {
    event.stopPropagation();
    const action = event.target.closest('[data-trim]')?.dataset.trim;
    if (action) perform(action);
  };
  const keys = event => {
    if (event.isComposing || event.metaKey || event.ctrlKey || event.altKey || document.querySelector('.final-cut-dialog[open]') || !event.target.closest('.drawer') || event.target.matches('input,textarea,[contenteditable="true"]')) return;
    if (['i','o'].includes(event.key.toLowerCase())) { event.preventDefault(); perform(event.key.toLowerCase() === 'i' ? 'in' : 'out'); }
  };
  const loaded = () => { ready = player.readyState >= 2; seek(); update(); };
  const seeked = () => {
    ready = true;
    if (target === null) {
      const s = getSelection();
      if (player.currentTime < s.bounds.first / s.bounds.fps || player.currentTime > (s.bounds.last - 1) / s.bounds.fps + 1e-6) {
        select(selectFrame(s.bounds, player.currentTime), false);
        notify('当前只浏览所选匹配片段，可在下方列表切换其他时间段');
        return;
      }
      s.cursor = selectFrame(s.bounds, player.currentTime);
    }
    seek(); update();
  };
  const seeking = () => { if (send) send.disabled = true; };
  const time = () => {
    if (target !== null) return;
    const s = getSelection();
    if (player.currentTime >= s.outFrame / s.bounds.fps && !player.paused) {
      player.pause(); select(s.outFrame - 1, false); return;
    }
    s.cursor = selectFrame(s.bounds, player.currentTime); update();
  };
  const play = () => {
    const s = getSelection();
    if (player.currentTime < s.inFrame / s.bounds.fps || player.currentTime >= s.outFrame / s.bounds.fps) {
      player.currentTime = s.inFrame / s.bounds.fps;
    }
  };
  const error = () => { ready = false; update(); notify('此视频无法在内置播放器中选帧，请检查原文件或用系统播放器打开'); };
  const events = {loadedmetadata: loaded, loadeddata: loaded, seeked, seeking, timeupdate: time, play, error};
  Object.entries(events).forEach(([name, handler]) => player.addEventListener(name, handler));
  slider.addEventListener('input', input); panel.addEventListener('click', click); document.addEventListener('keydown', keys);
  update(); select(getSelection().cursor, false);
  return {
    changeSegment() { select(getSelection().cursor, false); },
    canSend() { return ready && target === null && !player.seeking; },
    dispose() {
      disposed = true; player.pause(); player.removeAttribute('src'); player.load();
      Object.entries(events).forEach(([name, handler]) => player.removeEventListener(name, handler));
      document.removeEventListener('keydown', keys);
    }
  };
}
