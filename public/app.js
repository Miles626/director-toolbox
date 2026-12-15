import {isMediaView} from './view-scope.mjs';
import {plate, deskGlyph} from './plates.js';
let groupVisualScenes,visualProgress,renderIndexFailures,openFinalCutTransfer,newClipSelection,selectionRequest,preciseTime,bindCardSkimmers,bindTrimPlayer,trimControls;
let copyWorkbench=null;
const failed=new Map();
const loaded=new Map();
async function ensureClient(id){
  if(!['media','copywriting'].includes(id))return true;
  if(!loaded.has(id))loaded.set(id,(async()=>{
    try{
      if(id==='copywriting'){
        const {createCopyWorkbench}=await import('./copy-studio.js?v=0.9.0');
        copyWorkbench=createCopyWorkbench({api,render,escapeHtml,icons,showToast});
      }else{
        const parts=await Promise.all([import('./search-results.mjs'),import('./visual-progress.mjs'),import('./index-failures.mjs'),import('./final-cut.js'),import('./clip-range.mjs'),import('./media-skimmer.js')]);
        const methods=Object.assign({},...parts);
        for(const name of ['groupVisualScenes','visualProgress','renderIndexFailures','openFinalCutTransfer','newClipSelection','selectionRequest','preciseTime','bindCardSkimmers','bindTrimPlayer','trimControls'])
          if(typeof methods[name]!=='function')throw Error('接口不兼容 · '+name);
        ({groupVisualScenes,visualProgress,renderIndexFailures,openFinalCutTransfer,newClipSelection,selectionRequest,preciseTime,bindCardSkimmers,bindTrimPlayer,trimControls}=methods);
      }
      failed.delete(id);return true;
    }catch(error){failed.set(id,error.message);return false;}
  })());
  return loaded.get(id);
}
let disposeSkimmers = () => {};
let trimPlayer = null;

const app = document.querySelector("#app");
const appSurface = new URLSearchParams(window.location.search).get("surface") === "final-cut" ? "final-cut" : "app";
document.documentElement.dataset.surface = appSurface;

const icons = {
  copywriting: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M14 3H5v18h14V9zM14 3v6h5M8 13h8M8 17h5"/></svg>`,
  logo: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 8h18v12H3z"/><path d="m4 3 17 3-1 5L3 8z"/><path d="m7 4 3 5m4-3 3 5M7 13h4v3H7zm6 0h4v3h-4z"/></svg>`,
  home: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="m3 10 9-7 9 7v10H3z"/><path d="M9 20v-6h6v6"/></svg>`,
  search: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="11" cy="11" r="7"/><path d="m16 16 5 5"/></svg>`,
  grid: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>`,
  basket: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 8h16l-1.5 12h-13z"/><path d="m8 8 4-5 4 5"/></svg>`,
  settings: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a2 2 0 0 0 .4 2.2l.1.1-2.6 2.6-.1-.1a2 2 0 0 0-2.2-.4 2 2 0 0 0-1.2 1.8V21h-3.6v-.2A2 2 0 0 0 9 19a2 2 0 0 0-2.2.4l-.1.1-2.6-2.6.1-.1a2 2 0 0 0 .4-2.2A2 2 0 0 0 2.8 13H2v-3.6h.8A2 2 0 0 0 4.6 8a2 2 0 0 0-.4-2.2l-.1-.1 2.6-2.6.1.1A2 2 0 0 0 9 3.6a2 2 0 0 0 1.2-1.8V2h3.6v.2A2 2 0 0 0 15 4a2 2 0 0 0 2.2-.4l.1-.1 2.6 2.6-.1.1a2 2 0 0 0-.4 2.2 2 2 0 0 0 1.8 1.2H22V13h-.8a2 2 0 0 0-1.8 2Z"/></svg>`,
  folder: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 6h7l2 2h9v11H3z"/></svg>`,
  plus: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M12 5v14M5 12h14"/></svg>`,
  refresh: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M20 7v5h-5"/><path d="M18.5 16A8 8 0 1 1 20 12"/></svg>`,
  film: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16m10-16v16M3 9h4m10 0h4M3 15h4m10 0h4"/></svg>`,
  image: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m3 17 5-4 4 3 3-2 6 5"/></svg>`,
  clock: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>`,
  drive: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 15h18M7 18h.01"/></svg>`,
  close: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="m6 6 12 12M18 6 6 18"/></svg>`,
  external: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M14 4h6v6M20 4l-9 9"/><path d="M19 14v6H4V5h6"/></svg>`,
  finder: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M12 3c-1 5-1 13 1 18M7 9h.01M16 9h.01M7 16c3 2 7 2 10 0"/></svg>`,
  trash: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 7h16M9 3h6l1 4H8zM6 7l1 14h10l1-14M10 11v6m4-6v6"/></svg>`,
  spark: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="m12 3 1.5 5.5L19 10l-5.5 1.5L12 17l-1.5-5.5L5 10l5.5-1.5z"/><path d="m19 16 .7 2.3L22 19l-2.3.7L19 22l-.7-2.3L16 19l2.3-.7z"/></svg>`,
  pause: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M8 5v14M16 5v14"/></svg>`,
  play: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="m8 5 11 7-11 7z"/></svg>`,
  sun: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>`,
  moon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M20.4 15.2A8.5 8.5 0 0 1 8.8 3.6 8.5 8.5 0 1 0 20.4 15.2Z"/></svg>`,
  chevron: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="m9 18 6-6-6-6"/></svg>`,
  toolbox: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 8h16v12H4z"/><path d="M8 8V5h8v3M4 13h16M10 11v4h4v-4"/></svg>`,
  visual: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 5h16v14H4z"/><path d="m4 15 5-5 4 4 3-3 4 4"/><circle cx="15.5" cy="8.5" r="1.5"/></svg>`,
  voice: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 13v-2m4 6V7m4 13V4m4 13V7m4 6v-2"/></svg>`,
  power: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 2v10"/><path d="M7.2 5.8a8 8 0 1 0 9.6 0"/></svg>`,
  arrow: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M5 12h14m-5-5 5 5-5 5"/></svg>`
};

const state = {
  view: appSurface === "final-cut" ? "search" : "toolbox",
  status: null,
  modules: [],
  musicService: null,
  modulesError: null,
  moduleBusy: null,
  workbenchSaving: false,
  workbenchDraft: null,
  moduleOperation: null,
  moduleStartSequence: 0,
  indexFailures: null,
  indexFailureBusy: null,
  indexFailureError: null,
  indexFailureOpen: new Set(),
  assets: [],
  resultTotal: 0,
  segmentTotal: 0,
  query: "",
  type: "all",
  sort: "recent",
  searchMode: "hybrid",
  precision: false,
  precisionPending: false,
  searchWarnings: [],
  theme: document.documentElement.dataset.theme === "light" ? "light" : "dark",
  fontSize: ["compact", "standard", "large", "xlarge"].includes(document.documentElement.dataset.fontSize) ? document.documentElement.dataset.fontSize : "standard",
  searchPending: false,
  selected: null,
  activeSegmentId: null,
  clipSelection: null,
  modal: null,
  toast: null,
  loading: true,
  error: null
};

function applyTheme(theme, { remember = true } = {}) {
  state.theme = theme === "light" ? "light" : "dark";
  document.documentElement.dataset.theme = state.theme;
  document.querySelector("#theme-color")?.setAttribute("content", state.theme === "light" ? "#f4f3ee" : "#111312");
  if (remember) {
    try { localStorage.setItem("director-media-theme", state.theme); } catch { /* 浏览器禁用存储时仍可正常切换 */ }
  }
}

applyTheme(state.theme, { remember: false });

function applyFontSize(fontSize, { remember = true } = {}) {
  const allowed = ["compact", "standard", "large", "xlarge"];
  state.fontSize = allowed.includes(fontSize) ? fontSize : "standard";
  document.documentElement.dataset.fontSize = state.fontSize;
  if (remember) {
    try { localStorage.setItem("director-media-font-size", state.fontSize); } catch { /* 浏览器禁用存储时仍可正常调整 */ }
  }
}

applyFontSize(state.fontSize, { remember: false });

async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: options.body ? { "Content-Type": "application/json", ...(options.headers || {}) } : options.headers
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `请求失败 (${response.status})`);
  return data;
}

function escapeHtml(value = "") {
  return String(value).replace(/[&<>'"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" }[character]));
}



function formatDuration(value) {
  if (value == null || !Number.isFinite(Number(value))) return "—";
  const seconds = Math.round(value);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remaining = seconds % 60;
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${String(remaining).padStart(2, "0")}` : `${minutes}:${String(remaining).padStart(2, "0")}`;
}

function formatLibraryDuration(value) {
  if (!value) return "0 小时";
  const hours = value / 3600;
  return hours >= 10 ? `${Math.round(hours)} 小时` : `${hours.toFixed(1)} 小时`;
}

function formatBytes(value) {
  if (!value) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const index = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
  return `${(value / 1024 ** index).toFixed(index > 2 ? 1 : 0)} ${units[index]}`;
}

function formatNumber(value) {
  return new Intl.NumberFormat("zh-CN").format(Number(value) || 0);
}

function formatProgress(value) {
  const percent = Math.max(0, Math.min(100, Number(value) || 0));
  return percent > 0 && percent < 1 ? `${percent.toFixed(1)}%` : `${Math.round(percent)}%`;
}

function aiProgress(ai) {
  if (!ai?.totalAssets) return 0;
  let current = 0;
  if (ai.phase === "detecting") current = 0.12;
  if (ai.phase === "embedding") {
    const sceneProgress = ai.currentSceneTotal ? ai.currentSceneCompleted / ai.currentSceneTotal : 0;
    current = 0.18 + sceneProgress * 0.82;
  }
  return ((ai.completedAssets + current) / ai.totalAssets) * 100;
}

function formatDate(value) {
  if (!value) return "尚未扫描";
  return new Intl.DateTimeFormat("zh-CN", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

function showToast(message) {
  state.toast = message;
  document.querySelector('.toast')?.remove();
  const toast = document.createElement('div');
  toast.className = 'toast'; toast.role = 'status'; toast.textContent = message;
  app.append(toast);
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => { state.toast = null; document.querySelector('.toast')?.remove(); }, 3500);
}

async function loadStatus({ quiet = false } = {}) {
  try {
    state.status = await api("/api/status");
    state.error = null;
    if (!quiet) state.loading = false;
  } catch (error) {
    state.error = error.message;
    state.loading = false;
  }
}

let moduleRequest=0, lastModuleResult=0;
async function loadModules() {
  const sequence=++moduleRequest;
  try {
    const result = await api("/api/modules");
    if(sequence<lastModuleResult)return !state.modulesError;
    lastModuleResult=sequence;
    state.modules = result.modules || [];
    state.musicService = result.music || {id:'music',phase:'stopped',running:false};
    state.modulesError = null;
    return true;
  } catch (error) {
    if(sequence<lastModuleResult)return !state.modulesError;
    lastModuleResult=sequence;
    state.modulesError = error.message;
    return false;
  }
}

function workbenchInstalled(id) { return !state.status?.workbenches || state.status.workbenches.installed.includes(id); }
const workbenchNames = {media:"素材检索",subtitles:"Final Cut 字幕",copywriting:"宣传片文案",visual:"可视化导演",tts:"TTS 配音",qwen:"Qwen3 配音",replication:"视频分镜复刻",storyboard:"分镜创作"};
function workbenchSettings() {
  const configured = state.status?.workbenches?.configured;
  return `<section class="settings-card" id="workbench-settings"><h2 class="settings-title">${configured ? "使用的工作台" : "先选择这台电脑需要的工作台"}</h2><p class="settings-description">按这台电脑的用途选择。未选中的工作台不启动；不安装素材检索也能使用字幕、文案、可视化导演和配音。已有素材、项目和模型保留在原处。</p><fieldset class="workbench-options" ${state.workbenchSaving ? "disabled" : ""}><legend>本机工作台</legend>${Object.entries(workbenchNames).map(([id,name])=>`<label><input type="checkbox" data-workbench-selected="${id}" ${state.status?.workbenches?.available&&!state.status.workbenches.available.includes(id)?"disabled title=\"需另装模型组件包\"":""} ${(state.workbenchDraft ? state.workbenchDraft.includes(id) : workbenchInstalled(id))?"checked":""}> <strong>${name}</strong><span>${id==="media"?"需要本机素材目录与索引模型":id==="tts"?"需要本机配音环境与模型":"按需启动"}</span></label>`).join("")}</fieldset><p class="settings-description">取消选择前请先保存并停止该模块的任务。取消后隐藏入口、停用后台，已有项目和模型保留。</p><button class="button primary" data-action="save-workbenches" ${state.workbenchSaving?"disabled":""}>${state.workbenchSaving?"正在保存…":"保存工作台选择"}</button></section>`;
}

function moduleById(id) {
  if(id==='music')return state.musicService;
  return state.modules.find((module) => module.id === id);
}

let searchRequestSequence = 0;
async function loadAssets() {
  if (!workbenchInstalled("media") || state.status?.mediaUnavailable) { state.assets=[];state.resultTotal=0;state.segmentTotal=0;return; }
  const sequence = ++searchRequestSequence;
  const visualReady = (state.status?.stats?.vectorCount || 0) > 0;
  if (state.view === "search" && state.query && state.searchMode !== "metadata") {
    const query = state.query, mode = state.searchMode;
    state.searchPending = true;
    state.precisionPending = false;
    state.searchWarnings = [];
    render();
    try {
      const params = new URLSearchParams({ q: query, mode, limit: '100' });
      const result = await api(`/api/search/local?${params}`);
      if (sequence !== searchRequestSequence) return;
      state.assets = groupVisualScenes(result.scenes);
      state.segmentTotal = result.total;
      state.resultTotal = state.assets.length;
      state.searchWarnings = result.warnings || [];
      state.searchPending = false;
      if (state.precision) {
        state.precisionPending = true; render();
        params.set('precision', '1');
        const precise = await api(`/api/search/local?${params}`);
        if (sequence !== searchRequestSequence) return;
        state.assets = groupVisualScenes(precise.scenes);
        state.segmentTotal = precise.total;
        state.resultTotal = state.assets.length;
        state.searchWarnings = precise.warnings || [];
      }
    } catch (error) {
      if (sequence === searchRequestSequence) showToast(`本机搜索失败：${error.message}`);
    } finally {
      if (sequence === searchRequestSequence) { state.searchPending = false; state.precisionPending = false; }
    }
    return;
  }
  state.searchPending = false;
  state.precisionPending = false;
  const params = new URLSearchParams({ q: state.query, type: state.type, sort: state.sort, limit: "300" });
  if (state.view === "basket") params.set("basket", "true");
  try {
    const result = await api(`/api/assets?${params}`);
    state.assets = result.assets;
    state.resultTotal = result.total;
    state.segmentTotal = 0;
  } catch (error) {
    showToast(error.message);
  }
}

async function refreshAll(options) {
  await loadStatus(options);
  await Promise.all([loadModules(),(async()=>{
    if(isMediaView(state.view)&&await ensureClient('media'))await loadAssets();
    if(state.view==='settings'&&workbenchInstalled('media'))await ensureClient('media');
  })()]);
  if (state.status?.workbenches?.configured === false) state.view = "settings";
  render();
}

function sidebar() {
  const basketCount = state.status?.stats?.basketCount || 0;
  const mediaActive = isMediaView(state.view) && workbenchInstalled("media");
  const mediaNav = [["home", "home", "素材总览"], ["library", "grid", "全部素材"], ["search", "search", "智能搜索"], ["basket", "basket", "素材篮", basketCount]];
  return `
    <aside class="sidebar">
      <div class="brand"><div class="brand-mark">${icons.toolbox}</div><div class="brand-copy"><div class="brand-title">导演工具箱</div><div class="brand-subtitle">DIRECTOR TOOLBOX</div><div class="brand-version" aria-label="导演工具箱版本">${state.status?.app?.version ? `v${escapeHtml(state.status.app.version)} · 构建 ${escapeHtml(state.status.app.build)}` : '正在读取版本…'}</div></div></div>
      <nav class="nav"><button class="nav-item ${state.view === "toolbox" ? "active" : ""}" data-view="toolbox" title="工具首页" aria-label="工具首页">${icons.toolbox}<span class="nav-label">工具首页</span></button></nav>
      <div class="sidebar-section-title">创作工具</div>
      <nav class="nav module-nav">
        ${workbenchInstalled("copywriting") ? `<button class="nav-item ${state.view === "copywriting" ? "active" : ""}" data-view="copywriting" title="宣传片文案" aria-label="宣传片文案">${deskGlyph("copywriting")}<span class="nav-label">宣传片文案</span></button>` : ""}
        ${workbenchInstalled("visual") ? `<button class="nav-item ${state.view === "visual" ? "active" : ""}" data-view="visual" title="可视化导演" aria-label="可视化导演">${deskGlyph("visual")}<span class="nav-label">可视化导演</span><span class="module-dot ${moduleById("visual")?.running ? "online" : ""}"></span></button>` : ""}
        ${workbenchInstalled("replication") ? `<button class="nav-item ${state.view === "replication" ? "active" : ""}" data-view="replication" title="视频分镜复刻" aria-label="视频分镜复刻">${deskGlyph("replication")}<span class="nav-label">视频分镜复刻</span><span class="module-dot ${moduleById("replication")?.running ? "online" : ""}"></span></button>` : ""}
        ${workbenchInstalled("storyboard") ? `<button class="nav-item ${state.view === "storyboard" ? "active" : ""}" data-view="storyboard" title="分镜创作" aria-label="分镜创作">${deskGlyph("storyboard")}<span class="nav-label">分镜创作</span></button>` : ""}
        ${workbenchInstalled("media") ? `<button class="nav-item ${mediaActive ? "active" : ""}" data-view="home" title="素材检索" aria-label="素材检索">${deskGlyph("media")}<span class="nav-label">素材检索</span><span class="module-dot ${moduleById("media")?.running?"online":""}"></span></button>` : ""}
        <button class="nav-item ${state.view === "music" ? "active" : ""}" data-view="music" title="音乐工作台" aria-label="音乐工作台">${deskGlyph("music")}<span class="nav-label">音乐工作台</span><span class="module-dot ${state.musicService?.running?"online":""}"></span></button>
        ${workbenchInstalled("qwen") ? `<button class="nav-item ${state.view === "qwen" ? "active" : ""}" data-view="qwen" title="Qwen3 配音" aria-label="Qwen3 配音">${deskGlyph("qwen")}<span class="nav-label">Qwen3 配音</span><span class="module-dot ${moduleById("qwen")?.running ? "online" : ""}"></span></button>` : ""}
        ${workbenchInstalled("tts") ? `<button class="nav-item ${state.view === "tts" ? "active" : ""}" data-view="tts" title="TTS 配音" aria-label="TTS 配音">${deskGlyph("tts")}<span class="nav-label">TTS 配音</span><span class="module-dot ${moduleById("tts")?.running ? "online" : ""}"></span></button>` : ""}
        ${workbenchInstalled("subtitles") ? `<button class="nav-item ${state.view === "subtitles" ? "active" : ""}" data-view="subtitles" title="Final Cut 字幕" aria-label="Final Cut 字幕">${deskGlyph("subtitles")}<span class="nav-label">Final Cut 字幕</span></button>` : ""}
      </nav>
      ${mediaActive ? `<div class="sidebar-section-title">素材检索</div><nav class="nav media-subnav">${mediaNav.map(([view, icon, label, count]) => `<button class="nav-item ${state.view === view ? "active" : ""}" data-view="${view}">${icons[icon]}<span class="nav-label">${label}</span>${count ? `<span class="count">${count}</span>` : ""}</button>`).join("")}</nav>` : ""}
      <nav class="nav"><button class="nav-item ${state.view === "settings" ? "active" : ""}" data-view="settings" title="设置与工作台" aria-label="设置与工作台">${icons.settings}<span class="nav-label">设置与工作台</span></button></nav>
      <div class="sidebar-bottom">
        <div class="engine-card"><div class="engine-row"><span class="status-dot ${state.status?.ai?.engine?.modelPresent ? "ai" : ""}"></span><span>本机工具服务</span></div><div class="engine-copy">素材和模型保留在本机<br/>${state.modules.filter((module) => module.running).length + Number(!!state.musicService?.running)} 个服务在线</div></div>
      </div>
    </aside>`;
}

function topbar() {
  if (["toolbox", "visual", "tts", "qwen", "replication", "storyboard", "copywriting", "subtitles", "settings", "music"].includes(state.view)) {
    const titles = { music:["音乐工作台","本机音乐库 · 听音找原曲 · 配乐解析"], replication:["视频分镜复刻","参考片分析、复刻设计与提示词"], qwen:["Qwen3 配音","独立本机声音克隆 · 试听与下载"], storyboard:["分镜创作","独立后台 · 分镜、故事板与拍摄计划"], settings: ["设置与工作台", "选择本机工作台，管理索引与外观"], subtitles: ["Final Cut 字幕工作台", "开发预览 · 本机校对、系统字体与独立标题导出"], toolbox: ["工具首页", "Director Toolbox"], copywriting: ["宣传片文案", "需求、策略、创意与文案交付"], visual: ["可视化导演工作台", "剧本、视觉开发与分镜制作"], tts: ["TTS 配音工作台", "IndexTTS 2.5 本机配音"] };
    return `<header class="topbar toolbox-topbar"><div class="toolbox-heading"><strong>${titles[state.view][0]}</strong><span>${titles[state.view][1]}</span></div><div class="top-actions"><button class="button ghost theme-toggle" data-action="toggle-theme">${state.theme === "dark" ? icons.sun : icons.moon}<span class="button-label">${state.theme === "dark" ? "浅色" : "深色"}</span></button><button class="button ghost" data-view="settings">${icons.settings}<span class="button-label">设置</span></button></div></header>`;
  }
  const placeholder = state.view === "search" ? "描述你想找的画面，例如：夜晚高速上行驶的重卡" : "搜索文件名、项目、文件夹…";
  const nextThemeLabel = state.theme === "dark" ? "切换到浅色界面" : "切换到深色界面";
  return `
    <header class="topbar">
      <form class="search-box" id="global-search-form" role="search">${icons.search}<input id="global-search" class="search-input" value="${escapeHtml(state.query)}" placeholder="${placeholder}" aria-label="搜索素材" autocomplete="off"/>${state.view === "search" && state.searchMode === "visual" && (state.status?.stats?.vectorCount || 0) > 0 ? `<span class="search-engine-badge">${icons.spark} WeMM</span>` : `<span class="shortcut">⌘ K</span>`}<button class="search-submit" type="submit" aria-label="搜索" title="搜索（回车）" ${state.searchPending ? "disabled" : ""}>${icons.search}</button></form>
      <div class="top-actions">
        <button class="button ghost theme-toggle" data-action="toggle-theme" aria-label="${nextThemeLabel}" title="${nextThemeLabel}">${state.theme === "dark" ? icons.sun : icons.moon}<span class="button-label">${state.theme === "dark" ? "浅色" : "深色"}</span></button>
        <button class="button ghost" data-action="scan" ${state.status?.scan?.running ? "disabled" : ""} title="查找新增、修改和移除的素材">${icons.refresh}<span class="button-label">更新索引</span></button>
        <button class="button primary" data-action="add-source">${icons.plus}<span class="button-label">添加素材位置</span></button>
      </div>
    </header>`;
}

function statCards() {
  const stats = state.status?.stats || {};
  const cards = [
    [icons.film, "视频素材", stats.videoCount || 0, "条"],
    [icons.image, "图片素材", stats.imageCount || 0, "张"],
    [icons.spark, "视觉镜头", stats.vectorCount || 0, "段"],
    [icons.clock, "视频总时长", formatLibraryDuration(stats.duration), ""]
  ];
  return `<div class="stats-grid">${cards.map(([icon, label, value, suffix]) => `<div class="stat-card"><div class="stat-label">${icon}${label}</div><div class="stat-value">${value}<span class="stat-suffix">${suffix}</span></div></div>`).join("")}</div>`;
}

function emptyState(mode = "library") {
  if (mode === "search") return `<div class="empty"><div><div class="empty-icon">${icons.search}</div><div class="empty-title">当前索引中没有相关结果</div><p class="empty-copy">可以换用综合搜索或调整描述；未完成分析的影片暂时不在台词、字幕或画面检索范围内。</p></div></div>`;
  if (mode === "basket") return `<div class="empty"><div><div class="empty-icon">${icons.basket}</div><div class="empty-title">素材篮还是空的</div><p class="empty-copy">浏览素材时点右上角的收藏按钮，把候选镜头集中到这里，方便选片和交接。</p></div></div>`;
  return `<div class="empty"><div><div class="empty-icon">${icons.folder}</div><div class="empty-title">建立你的第一个素材库</div><p class="empty-copy">添加广告、成片、拍摄原始素材或图片所在的文件夹。助手会在本机扫描并生成缩略图，不会上传文件。</p><button class="button primary" data-action="add-source">${icons.plus}添加素材位置</button></div></div>`;
}

function mediaAssetKey(asset) {
  return asset.matches ? asset.id : asset.sceneId || asset.id;
}

function openMediaPreview(key, frame = null) {
  const asset = state.assets.find(item => mediaAssetKey(item) === key);
  if (!asset) return showToast('这条结果已更新，请重新搜索后再打开');
  state.selected = asset;
  state.activeSegmentId = asset.sceneId || asset.matches?.[0]?.sceneId || null;
  if (frame?.sceneId) state.activeSegmentId = frame.sceneId;
  const segment = asset.matches?.find(item => item.sceneId === state.activeSegmentId) || (asset.sceneId ? asset : null);
  state.clipSelection = null;
  if (asset.type === 'video') {
    try { state.clipSelection = newClipSelection(asset, segment, frame?.time); }
    catch (error) { showToast(error.message); }
  }
  render();
  document.querySelector('.drawer-close')?.focus({preventScroll:true});
}

async function useMediaFile(action, asset) {
  if (!asset) throw new Error('没有找到原素材，请刷新结果');
  if (action === 'reveal' || action === 'open') {
    await api(`/api/assets/${encodeURIComponent(asset.id)}/${action}`, {method:'POST'});
    return showToast(action === 'reveal' ? '已请求 Finder 定位原文件' : '已请求系统打开原视频');
  }
  const segment = asset.matches?.find(item => item.sceneId === state.activeSegmentId) || asset;
  const chosen = state.selected === asset && state.clipSelection ? selectionRequest(state.clipSelection) : segment;
  const text = action === 'copy-match' && chosen.startTime != null
    ? `${asset.path}\n${preciseTime(chosen.startTime)} – ${preciseTime(chosen.endTime)}` : asset.path;
  await navigator.clipboard.writeText(text);
  showToast(action === 'copy-match' ? '路径与匹配时间码已复制' : '原文件路径已复制');
}

let mediaMenu = null;
function closeMediaMenu() { mediaMenu?.remove(); mediaMenu = null; }
function showMediaMenu(card, x, y) {
  const asset = state.assets.find(item => mediaAssetKey(item) === card.dataset.assetKey);
  if (!asset) return;
  closeMediaMenu();
  mediaMenu = document.createElement('div');
  mediaMenu.className = 'media-context-menu';
  mediaMenu.setAttribute('role','menu'); mediaMenu.setAttribute('aria-label','素材操作');
  mediaMenu.innerHTML = [['preview','预览匹配镜头'],['reveal','在 Finder 中显示原文件'],['open','系统打开原视频'],['copy-path','复制文件路径'],['copy-match','复制路径与时间码']].map(([action,label])=>`<button type="button" role="menuitem" data-media-action="${action}">${label}</button>`).join('');
  document.body.append(mediaMenu);
  mediaMenu.style.left = `${Math.max(8,Math.min(x,window.innerWidth-mediaMenu.offsetWidth-8))}px`;
  mediaMenu.style.top = `${Math.max(8,Math.min(y,window.innerHeight-mediaMenu.offsetHeight-8))}px`;
  mediaMenu.addEventListener('click',async event=>{
    const action = event.target.closest('[data-media-action]')?.dataset.mediaAction;
    if(!action)return;
    closeMediaMenu();card.focus({preventScroll:true});
    try { if(action==='preview')openMediaPreview(mediaAssetKey(asset));else await useMediaFile(action,asset); }
    catch(error){ showToast(`操作未完成：${error.message}`); }
  });
  mediaMenu.addEventListener('keydown',event=>{
    const buttons=[...mediaMenu.querySelectorAll('button')], index=buttons.indexOf(document.activeElement);
    if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){
      event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:(index+(event.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length;buttons[next].focus();
    }else if(event.key==='Escape'||event.key==='Tab'){event.preventDefault();closeMediaMenu();card.focus({preventScroll:true});}
  });
  mediaMenu.querySelector('button')?.focus();
}
app.addEventListener('contextmenu',event=>{
  const card=event.target.closest('[data-asset-key]');if(!card)return;
  event.preventDefault();showMediaMenu(card,event.clientX,event.clientY);
});
document.addEventListener('pointerdown',event=>{if(mediaMenu&&!mediaMenu.contains(event.target))closeMediaMenu();});
window.addEventListener('resize',closeMediaMenu);
document.addEventListener('scroll',event=>{if(mediaMenu&&!mediaMenu.contains(event.target))closeMediaMenu();},true);

function mediaCard(asset) {
  const resolution = asset.width && asset.height ? `${asset.width}×${asset.height}` : asset.type === "image" ? "图片" : "视频";
  const assetKey = mediaAssetKey(asset);
  const range = asset.sceneId ? `${formatDuration(asset.startTime)}–${formatDuration(asset.endTime)}` : null;
  const matchCount = asset.matches?.length || 0;
  return `<article class="media-card" data-asset-key="${escapeHtml(assetKey)}" tabindex="0" aria-label="预览：${escapeHtml(asset.name)}" aria-haspopup="dialog">
    <div class="media-visual" data-preview="${assetKey}">
      ${asset.thumbnailUrl ? `<img src="${asset.thumbnailUrl}" alt="${escapeHtml(asset.name)}" loading="lazy"/>` : `<div class="media-fallback">${asset.type === "video" ? icons.film : icons.image}</div>`}
      <div class="card-overlay"></div><span class="media-badge">${asset.extension.replace(".", "")}</span>
      ${asset.type === "video" ? `<span class="duration">${range || formatDuration(asset.duration)}</span>` : ""}
      <button class="basket-button ${asset.inBasket ? "active" : ""}" data-action="toggle-basket" data-id="${asset.id}" title="${asset.inBasket ? "移出素材篮" : "加入素材篮"}">${icons.basket}</button>
    </div>
    <div class="card-info"><div class="card-name" title="${escapeHtml(asset.name)}">${escapeHtml(asset.name)}</div>${asset.sceneId ? `<div class="card-timecode">${icons.clock}<strong>${asset.matchKind === 'metadata' ? '文件信息命中 · 整片' : range}</strong>${matchCount > 1 ? `<span>另有 ${matchCount - 1} 个匹配时间点</span>` : `<span>点击直接定位</span>`}</div>` : ""}<div class="card-meta"><span>${matchLabel(asset) || resolution}</span><i class="dot"></i><span title="${escapeHtml(asset.relativePath)}">${asset.sceneId ? `${matchCount || 1} 个匹配镜头` : escapeHtml(asset.relativePath)}</span></div>${asset.matchedText ? `<p class="matched-evidence" title="${escapeHtml(asset.matchedText)}">${escapeHtml(asset.matchedText)}</p>` : ""}</div>
    <div class="card-actions"><button class="card-action" data-action="preview-asset" data-key="${escapeHtml(assetKey)}">${icons.play}预览${range ? '匹配镜头' : '素材'}</button><button class="card-action" data-action="reveal" data-id="${asset.id}" title="在 Finder 中显示原文件">${icons.finder}定位原文件</button></div>
  </article>`;
}

function mediaSection({ title = "最近素材", description = "", showFilters = true } = {}) {
  return `<section>
    <div class="section-header"><div><h2 class="section-title">${title}</h2>${description ? `<div class="result-info">${description}</div>` : ""}</div>
      ${showFilters ? `<div class="filters"><button class="filter ${state.type === "all" ? "active" : ""}" data-type="all">全部</button><button class="filter ${state.type === "video" ? "active" : ""}" data-type="video">视频</button><button class="filter ${state.type === "image" ? "active" : ""}" data-type="image">图片</button><select id="sort-select" class="filter"><option value="recent" ${state.sort === "recent" ? "selected" : ""}>最近修改</option><option value="name" ${state.sort === "name" ? "selected" : ""}>文件名</option><option value="duration" ${state.sort === "duration" ? "selected" : ""}>时长</option><option value="relevance" ${state.sort === "relevance" ? "selected" : ""}>相关度</option></select></div>` : ""}
    </div>
    ${state.assets.length ? `<div class="media-grid">${state.assets.map(mediaCard).join("")}</div>` : emptyState(state.query ? "search" : state.view === "basket" ? "basket" : "library")}
  </section>`;
}

function homePage() {
  const hasAssets = (state.status?.stats?.assetCount || 0) > 0;
  return `<div class="page-header"><div><div class="eyebrow">Local Media Intelligence</div><h1>晚上好，开始找镜头吧</h1><div class="page-description">所有素材与索引均保留在这台 Mac 上。</div></div></div>
    <section class="hero"><div><div class="hero-kicker">导演搜索</div><h2 class="hero-title">用一句话，找到脑海里的那个画面</h2><p class="hero-copy">综合检索画面、台词、字幕与品牌文字，结果保留来源和时间码；需要更细致的画面核对时，可开启本机精准排序。</p><div class="hero-chips"><button class="query-chip">夜晚高速上的重卡</button><button class="query-chip">工厂焊接的蓝色火花</button><button class="query-chip">有力量感的出发画面</button></div></div></section>
    ${statCards()}
    ${hasAssets ? mediaSection({ title: "最近入库", showFilters: false }) : emptyState("library")}`;
}

function libraryPage() {
  return `<div class="page-header"><div><div class="eyebrow">Media Library</div><h1>全部素材</h1><div class="page-description">${state.resultTotal} 条已索引素材，来自 ${state.status?.stats?.sourceCount || 0} 个位置。</div></div></div>${mediaSection({ title: "素材浏览器" })}`;
}

function searchPage() {
  const title = state.query ? `“${escapeHtml(state.query)}”` : "智能搜索";
  const visualReady = (state.status?.stats?.vectorCount || 0) > 0;
  const videoCount = state.status?.stats?.videoCount || 0;
  const retrieval = state.status?.retrieval || {};
  const modeLabel = ({ hybrid: '画面＋台词＋字幕＋文件信息', visual: 'WeMM 画面语义', dialogue: '本机台词转写', subtitle: '画面文字与品牌名', metadata: '文件名与目录' })[state.searchMode];
  const description = state.searchPending ? '正在本机检索…' : state.query ? `找到 ${state.segmentTotal || state.resultTotal} 个匹配，来自 ${state.resultTotal} 部素材 · ${modeLabel}` : '描述画面，或输入台词、品牌文字';
  const modes = [['hybrid', '综合搜索'], ['visual', '画面语义'], ['dialogue', '台词'], ['subtitle', '字幕／品牌文字'], ['metadata', '文件信息']];
  const controls = `<div class="search-mode-switch">${modes.map(([id, label]) => `<button class="filter ${state.searchMode === id ? 'active' : ''}" data-search-mode="${id}" ${id === 'visual' && !visualReady ? 'disabled' : ''}>${label}</button>`).join('')}</div>`;
  const notice = `<div class="retrieval-note">全部在 Mac 本地处理 · 视觉覆盖 ${state.status?.stats?.indexedVideoCount || 0} / ${videoCount} 部 · 台词完成 ${retrieval.readyAssets?.asr || 0} 部 · 画面文字完成 ${retrieval.readyAssets?.ocr || 0} 部。文字索引逐步补齐；每秒抽样 OCR，不保证识别所有瞬时字幕或纯图形 Logo。<button class="text-button" data-action="open-ai-settings">查看分析进度</button></div>`;
  const precise = state.query && state.searchMode !== 'metadata' ? `<div class="precision-controls"><button class="button small ${state.precision ? 'primary' : ''}" data-action="precision-search" ${state.searchPending || state.precisionPending ? 'disabled' : ''}>${state.precisionPending ? '本机精准排序中…' : state.precision ? '切回快速搜索' : '对前 12 个候选精准排序'}</button><span>先显示快速结果，再用本机 MLX 核对画面；精排分数不是准确率。</span></div>` : '';
  return `<div class="page-header"><div><div class="eyebrow">Intelligent Search</div><h1>${title}</h1><div class="page-description">${description}</div></div>${controls}</div>${notice}${precise}${state.searchWarnings.map(w => `<p class="error-message" role="status">${escapeHtml(w)}</p>`).join('')}${state.searchPending ? `<div class="empty"><div><div class="scan-pulse" style="margin:auto"></div><div class="empty-title" style="margin-top:16px">正在本机搜索</div><p class="empty-copy">搜索优先于后台分析；已有索引和素材不会重建。</p></div></div>` : mediaSection({ title: state.query ? '搜索结果' : '全部素材', description, showFilters: state.searchMode === 'metadata' })}`;
}

function matchLabel(match) {
  if (match.rerankScore != null) return `精排分数 ${match.rerankScore.toFixed(3)}`;
  if (match.matchKind === 'asr') return '台词转写';
  if (match.matchKind === 'ocr') return '画面文字';
  if (match.matchKind === 'metadata') return '文件信息';
  return match.similarity != null ? `视觉相似度 ${match.similarity.toFixed(3)}` : '';
}

let failureLoading=false;
async function loadIndexFailures() {
  if(failureLoading||!workbenchInstalled('media'))return;
  failureLoading=true;
  try {state.indexFailures=await api('/api/index-failures');state.indexFailureError=null;}
  catch(error){state.indexFailureError=error.message;}
  finally{failureLoading=false;}
}
function indexFailuresPanel() {if(!renderIndexFailures)return "";return renderIndexFailures({report:state.indexFailures,busy:state.indexFailureBusy,error:state.indexFailureError,open:state.indexFailureOpen});}
function localRetrievalSettings() {
  const r = state.status?.retrieval || {}, job = r.job || {};
  return `<div class="settings-card" id="text-index-panel"><div class="section-header"><div><h2 class="settings-title">本机台词与画面文字索引</h2><div class="settings-description">Whisper MLX 语音转写 · Apple Vision 字幕识别 · 本地视频精排。不会上传素材；暂停会完成当前 30 秒段后保存进度。</div></div><span class="setting-value">${job.paused ? (job.running ? '正在安全暂停' : '已暂停') : job.running ? '分析中' : job.phase === 'blocked' ? '剩余失败项待处理' : job.phase === 'complete' ? '当前已完成' : '待处理'}</span></div><div class="ai-metrics"><div><span>台词完成影片</span><strong>${r.readyAssets?.asr || 0} / ${r.totalAssets || 0}</strong></div><div><span>字幕完成影片</span><strong>${r.readyAssets?.ocr || 0} / ${r.totalAssets || 0}</strong></div><div><span>台词记录</span><strong>${r.snippets?.asr || 0}</strong></div><div><span>画面文字记录</span><strong>${r.snippets?.ocr || 0}</strong></div></div><div class="setting-line"><div><div class="setting-name">${escapeHtml(job.currentAsset || '按影片分段增量分析')}</div><div class="settings-description">${job.kind === 'asr' ? '语音转写' : job.kind === 'ocr' ? '画面文字识别' : '仅分析新增、变化及未完成内容'} · ${formatDuration(job.cursor || 0)}${job.activeJobs?.[0]?.duration ? ` / ${formatDuration(job.activeJobs[0].duration)} · 该片本步骤 ${Math.min(99,Math.floor((job.cursor||0)/job.activeJobs[0].duration*100))}% · 本段已用 ${job.activeJobs[0].chunkElapsed||0} 秒` : ''}</div></div><button class="button primary" data-action="${job.enabled && !job.paused && !['complete','blocked'].includes(job.phase) ? 'text-index-pause' : 'text-index-start'}">${job.enabled && !job.paused && !['complete','blocked'].includes(job.phase) ? '暂停文字分析' : '继续文字分析'}</button></div>${job.error ? `<p class="error-message">${escapeHtml(job.error)}</p>` : ''}${r.errorAssets ? `<p class="error-message">${r.errorAssets} 部影片有失败步骤；已完成结果保留。下方可查看具体原因并只重试其中一条。<button class="button small" data-action="show-index-failures">查看并处理失败文件</button></p>` : ''}<div class="settings-description">OCR 每秒抽样，纯图形 Logo 和一闪而过的字幕可能漏检；机器转写可能有误，结果应结合原片核对。</div></div>`;
}

function basketPage() {
  return `<div class="page-header"><div><div class="eyebrow">Selects</div><h1>素材篮</h1><div class="page-description">集中整理候选镜头，不改变源文件。</div></div></div>${mediaSection({ title: `已选 ${state.resultTotal} 条素材` })}`;
}

function moduleStatusBadge(module, alwaysRunning = false) {
  const running = alwaysRunning || module?.running;
  const busy = state.moduleBusy === module?.id;
  const unknown = !alwaysRunning && (state.modulesError || !module || module.phase === "unknown");
  const label = module?.phase === "stopping" ? "正在停止" : busy ? (state.moduleOperation === "stop" ? "正在停止" : "正在启动") : unknown ? "状态待确认" : running ? "运行中" : module?.installed === false ? "未找到" : "按需启动";
  return `<span class="tool-status ${running && !busy && !unknown ? "online" : ""}"><i></i>${label}</span>`;
}

function stopControl(id) {
  const m = moduleById(id);
  const name = id === 'music' ? '音乐工作台' : workbenchNames[id];
  const stopping = m?.phase === 'stopping' || (state.moduleBusy === id && state.moduleOperation === 'stop');
  const cancelStart = id === 'tts' && state.moduleBusy === id && state.moduleOperation === 'start';
  const unknown = !!state.modulesError || !m || m.phase === 'unknown';
  const enabled = cancelStart || (!state.moduleBusy && !stopping && !unknown && m.running === true);
  const title = stopping ? '等待后台安全退出' : enabled
    ? (id === 'music' ? '停止音乐后台，保留曲库，下次打开时继续' : '停止' + name + '，保留项目和文件')
    : unknown ? '状态待确认，请刷新' : state.moduleBusy ? '请等待当前操作完成' : '启动后可停止';
  return `<button type="button" id="desk-stop-${id}" class="tool-control desk-stop" data-action="stop-module" data-module="${id}" aria-label="停止${name}" title="${title}" ${enabled?'':'disabled'}><span aria-hidden="true"></span>${stopping?'停止中':'停止'}</button>`;
}
window.directorPrepareQuit=async()=>{
 if(state.moduleBusy)throw Error('工作台正在启动或停止，请稍后退出');
 if(!await saveStoryboardFrame())throw Error('分镜尚未保存，请先完成保存');
 const frame=document.querySelector('#subtitle-workbench');if(frame?.contentWindow?.subtitlePrepareExit)await frame.contentWindow.subtitlePrepareExit();
 await copyWorkbench?.prepareExit();
};
const order=['copywriting','visual','replication','storyboard','media','music','subtitles','qwen','tts'];
const descriptions={music:'选乐、识曲与分轨',copywriting:'取材、写稿与版本对比',visual:'镜头设计与回片精查',replication:'切点回看与声画证据',storyboard:'故事板编排与拍摄计划',media:'文字搜索、截图找原片',subtitles:'字幕识别、校对与回传',qwen:'声音设计与多语种配音',tts:'音色、情绪与对画计时'};
function moduleAuditRows(modules,names,previous={}){
 const rows=[];
 for(const [id,name] of Object.entries(names)){
  const m=modules.find(m=>m.id===id),version=m?.version?String(m.version)+(m.build?' / '+m.build:''):'未知';
  const issue=m?.error||(!m||m.phase==='unknown'?'状态待确认':m.installed===false?'未安装':'');
  const status=issue||(m.active?'任务进行中':m.running?'运行中':'按需启动');
  const old=previous[id],changes=[];
  if(old&&old.version!==version)changes.push(old.version+' → '+version);
  if(old&&old.status!==(issue?'需核验':status))changes.push(old.status+' → '+status);
  rows.push({name,id,version,status,issue,change:changes.join(' · ')});
 }
 return rows;
}
async function auditDesk(){
 if(!await loadModules()){showToast('状态读取失败，未变更上次记录');return;}
 const key='director.modules.check.v1';let previous;
 try{previous=JSON.parse(localStorage.getItem(key)||'null');}catch{}
 const rows=moduleAuditRows(state.modules,workbenchNames,previous?.rows);
 const popup=document.createElement('dialog');popup.className='desk-check';
 popup.innerHTML=`<header><h2>升级核对</h2><button type="button" class="button" data-close>关闭</button></header>
 <p>${previous?'与 '+escapeHtml(previous.time)+' 对比 · '+rows.filter(x=>x.change).length+' 项变化':'保存当前版本和运行状态，升级后再来对比。'} 仅查询状态，不启动或停止工作台。</p>
 <div class="check-line"><strong>工作台</strong><strong>版本 / 构建</strong><strong>状态及变化</strong></div>
 ${rows.map(x=>`<div class="check-line"><b>${escapeHtml(x.name)}</b><span>${escapeHtml(x.version)}</span><span class="${x.issue?'warn':''}">${escapeHtml(x.status)}${x.change?`<small>${escapeHtml(x.change)}</small>`:''}</span></div>`).join('')}
 <footer><span role="status">未知版本需要单独核验。状态对比不能代替功能测试。</span><button class="button primary" data-save>${previous?'更新对照记录':'保存对照记录'}</button></footer>`;
 document.body.append(popup);popup.onclose=()=>popup.remove();popup.querySelector('[data-close]').onclick=()=>popup.close();
 popup.querySelector('[data-save]').onclick=()=>{
   try{
     localStorage.setItem(key,JSON.stringify({time:new Date().toLocaleString(),rows:Object.fromEntries(rows.map(x=>[x.id,{version:x.version,status:x.issue?'需核验':x.status}]))}));
     popup.querySelector('[role=status]').textContent='已保存在本机，升级后请再次核对。';
   }catch{popup.querySelector('[role=status]').textContent='未能写入本机记录。';}
 };
 popup.showModal();
}
function toolboxPage() {
  const storyboard = moduleById("storyboard");
  const visual = moduleById("visual");
  const tts = moduleById("tts");
  const ai = state.status?.ai || {};
  const aiPaused = ai.paused || ai.phase === "paused";
  const vectorCount = state.status?.stats?.vectorCount || 0;
  const cards = [
    {id:"replication",icon:icons.film,eyebrow:"VIDEO REPLICATION",title:"视频分镜复刻",copy:"参考片证据、原片拉片、复刻分镜与成果审阅。Gemini网页接力与Codex共享本地影片项目，独立运行。",meta:moduleById("replication")?.version?`V${moduleById("replication").version}`:"独立组件",status:moduleStatusBadge(moduleById("replication")),control:stopControl("replication")},
    { id: "subtitles", icon: icons.copywriting, eyebrow: "FINAL CUT SUBTITLE STUDIO", title: "Final Cut 字幕工作台", copy: "FCP 选区音频自动导出与专属目录接收、听悟网页独立接力、逐句试听校对与系统字体对位；回传独立可编辑标题，失败可手动接续。", meta: moduleById("subtitles")?.version ? `V${moduleById("subtitles").version}` : "音频接收 / 听悟 / 字幕校对", status: moduleStatusBadge(moduleById("subtitles")), control: stopControl("subtitles") },
    { id: "copywriting", icon: icons.copywriting, eyebrow: "COPYWRITING STUDIO", title: "宣传片文案全流程创作工作台", copy: "新建影片项目，在 App 内与 Codex 讨论、编辑文稿，逐版比较并保留每次修改。", meta: moduleById("copywriting")?.version ? `V${moduleById("copywriting").version}` : "项目 · 对话 · 版本历史", status: moduleStatusBadge(moduleById("copywriting")), control: stopControl("copywriting") },
    { id: "visual", icon: icons.visual, eyebrow: "AIGC DIRECTING", title: "可视化导演工作台", copy: "从项目需求、剧本和视觉设定一路推进到分镜与制作任务。", meta: visual?.version ? `V${visual.version}` : "本机工作台", status: moduleStatusBadge(visual), control: stopControl('visual') },
    { id:"storyboard",icon:icons.film,eyebrow:"STORYBOARD & SHOOTING PLAN",title:"分镜创作",copy:"大图分镜编排、故事板与拍摄计划。后台独立运行，在工具箱内编辑与交付。",meta:storyboard?.version?`V${storyboard.version}`:"本机独立后台",status:moduleStatusBadge(storyboard),control:stopControl('storyboard') },
    { id: "media", icon: icons.film, eyebrow: "MEDIA INTELLIGENCE", title: "素材检索", copy: "用 WeMM 理解本机广告案例与视频镜头，搜索结果精确到时间码。", meta: `${moduleById("media")?.version ? "V"+moduleById("media").version+" · " : ""}${formatNumber(vectorCount)} 个视觉镜头`, status: `<span class="tool-status online"><i></i>${ai.running ? "视觉索引中" : aiPaused ? "索引已暂停" : "后台在线"}</span>`, control: ai.running ? `<button class="tool-control" data-action="ai-pause">${icons.pause}暂停索引</button>` : aiPaused ? `<button class="tool-control" data-action="ai-index">${icons.play}继续索引</button>` : '<span class="desk-persistent" title="素材服务常驻，索引运行时可在此暂停">常驻服务</span>' },
    { id:"qwen",icon:icons.voice,eyebrow:"QWEN3 VOICE STUDIO",title:"Qwen3 配音",copy:"上传参考声音与原文，在本机生成克隆配音。环境、模型与后台独立，完成后自动释放模型内存。",meta:moduleById("qwen")?.version?`V${moduleById("qwen").version} · MLX`:"Qwen3-TTS · Apple Silicon",status:moduleStatusBadge(moduleById("qwen")),control:stopControl("qwen") },
    { id: "tts", icon: icons.voice, eyebrow: "VOICE STUDIO", title: "TTS 配音工作台", copy: "使用 IndexTTS 2.5 完成本机声音克隆、多语言与情绪化配音。", meta: "IndexTTS 2.5 · MPS", status: moduleStatusBadge(tts), control: stopControl('tts') }
  ].filter(card => workbenchInstalled(card.id));
  cards.push({id:'music',title:'音乐工作台',eyebrow:'MUSIC & SOUND',status:moduleStatusBadge(state.musicService),control:stopControl('music')});
  return `${state.status?.mediaUnavailable ? `<div class="copy-notice" role="alert">素材检索后台暂不可用：${escapeHtml(state.status.mediaUnavailable)}。其他工作台可继续使用。</div>` : ""}${!cards.length ? `<section class="settings-card"><h2>这台电脑尚未选择工作台</h2><button class="button primary" data-view="settings">选择工作台</button></section>` : ""}<div class="desk-heading"><h1>创作工作台</h1><button type="button" class="desk-refresh" style="margin-left:auto" data-action="audit-desk">升级核对</button><button id="desk-refresh" class="desk-refresh" data-action="refresh-modules" title="刷新工作台状态">${icons.refresh}刷新状态</button></div>
  ${state.modulesError?'<p role="alert">'+escapeHtml(state.modulesError)+'</p>':''}
  <section class="desk-grid">${cards.sort((a,b)=>order.indexOf(a.id)-order.indexOf(b.id)).map(card=>{
    const m=moduleById(card.id),problem=failed.get(card.id)||m?.error;
    return `<article class="desk-card" data-tool="${card.id}">
      <button id="desk-open-${card.id}" class="desk-open" data-action="enter-tool" data-module="${card.id}" aria-label="进入${card.title}" aria-describedby="desk-copy-${card.id}">
        <span class="desk-art">${plate(card.id)}</span>
        <span class="desk-title">${workbenchNames[card.id]||card.title}${icons.arrow}</span>
        <span id="desk-copy-${card.id}" class="desk-copy">${escapeHtml(problem||descriptions[card.id])}</span>
      </button>
      <footer>${problem?'<span class="desk-alert">需检查</span>':card.status}<span class="desk-meta">${escapeHtml(m?.version?'v'+m.version:'')}</span>${card.control}</footer>
    </article>`;
  }).join("")}</section>`;
}

function externalModulePage(id) {
  const module = moduleById(id);
  const config = id === "replication" ? {eyebrow:"VIDEO REPLICATION",icon:icons.film,detail:"从参考片证据到复刻分镜、提示词和成果。独立后台，通过本地项目文件与官方Codex衔接。",load:"按需启动；不读取ChatGPT或Codex账号，不改变其他工作台。"} : id === "qwen" ? {eyebrow:"QWEN3 VOICE STUDIO",icon:icons.voice,detail:"参考声音与原文驱动的本机声音克隆，使用独立MLX环境。",load:"界面按需启动；生成完成后自动释放模型内存。"} : id === "storyboard" ? {eyebrow:"STORYBOARD & SHOOTING PLAN",icon:icons.film,detail:"在导演工具箱内编排分镜与拍摄计划；后台、项目与其他工作台独立。",load:"按需启动独立分镜后台，保留原项目目录。"} : id === "visual"
    ? { eyebrow: "AIGC DIRECTING", icon: icons.visual, detail: "进入现有 V3 可视化导演工作台，继续使用原来的影片项目、剧本版本、分镜资产和 Codex 绑定。", load: "Node 本机服务，启动通常只需数秒。" }
    : { eyebrow: "VOICE STUDIO", icon: icons.voice, detail: "模型已迁移至外置盘 DirectorTools；原音色参考与配音成品保留。", load: "界面先打开，语音模型首次生成时加载并复用；已启用内存保护。" };
  const busy = state.moduleBusy === id;
  const unavailable = !module || !module.installed || state.modulesError || module.phase === "unknown";
  const actions = module?.running
    ? `<button class="button primary large" data-action="open-module" data-module="${id}" ${busy ? "disabled" : ""}>${icons.arrow}在导演工具箱中打开</button><button class="button large" data-action="stop-module" data-module="${id}" ${busy ? "disabled" : ""}>${icons.power}${busy ? "正在停止…" : "停止模块"}</button>`
    : `<button class="button primary large" data-action="start-module" data-module="${id}" ${busy || unavailable ? "disabled" : ""}>${icons.play}${busy ? "正在启动…" : "启动并打开"}</button>${id === "tts" && busy && state.moduleOperation === "start" ? `<button class="button large" data-action="stop-module" data-module="tts">${icons.power}取消启动</button>` : ""}`;
  return `<div class="module-stage"><div class="module-stage-icon">${config.icon}</div><div class="eyebrow">${config.eyebrow}</div><h1>${module?.name || (id === "visual" ? "可视化导演工作台" : "TTS 配音工作台")}</h1><p>${config.detail}</p><div class="module-state-line">${moduleStatusBadge(module)}<span>${unavailable ? "原项目路径不可用，请检查是否移动过项目。" : config.load}</span></div><div class="module-actions">${actions}</div><button class="text-button" data-view="toolbox">返回工具首页</button></div>`;
}

function sourceRow(source) {
  const scan = state.status?.scan || {};
  const updating = scan.running && (!scan.sourceId || scan.sourceId === source.id);
  const summary = source.lastScanSummary;
  const summaryText = summary
    ? `上次增量：新增 ${summary.added || 0} · 修改 ${summary.updated || 0} · 移除 ${summary.removed || 0}${summary.visualQueued ? ` · 视觉队列 ${summary.visualQueued}` : ""}`
    : "尚未执行增量更新";
  return `<div class="source-row"><div class="source-icon">${icons.folder}</div><div><div class="source-name">${escapeHtml(source.name)}</div><div class="source-path">${escapeHtml(source.path)}</div><div class="source-meta">${source.assetCount || 0} 条素材 · ${formatDate(source.lastScannedAt)}</div><div class="source-update-summary">${summaryText}</div></div><div class="source-actions"><button class="button small source-update" data-action="scan" data-source-id="${source.id}" ${scan.running ? "disabled" : ""}>${icons.refresh}${updating ? "更新中" : "更新"}</button><button class="button icon danger" data-action="remove-source" data-id="${source.id}" title="移除索引">${icons.trash}</button></div></div>`;
}

function settingsPage() {
  const sources = state.status?.sources || [];
  const ai = state.status?.ai || {};
  const engine = ai.engine || {};
  const pausing = ai.running && ai.phase === "pausing";
  const paused = ai.phase === "paused" || ai.paused;
  const backgroundService = state.status?.app?.backgroundService;
  const modelState = !engine.installed ? "环境未安装" : !engine.modelPresent ? "模型未找到" : engine.modelLoaded ? `已加载 · ${engine.device || "本机"}` : "已安装 · 待加载";
  return `<div class="page-header"><div><div class="eyebrow">Index & Settings</div><h1>设置与工作台</h1><div class="page-description">选择本机工作台，管理素材索引与外观。</div></div>${workbenchInstalled("media") ? `<button class="button primary" data-action="add-source">${icons.plus}添加素材位置</button>` : ""}</div>
    ${workbenchSettings()}
    <div class="settings-card"><div class="section-header"><div><h2 class="settings-title">macOS 后台服务</h2><div class="settings-description">工具箱只负责入口；素材检索、字幕和文案分别由独立后台运行，可视化导演与配音保持原有独立进程。关闭工具箱窗口不停止索引。</div></div><span class="setting-value">${backgroundService ? "已启用" : "未启用"}</span></div></div>
    <div class="settings-card appearance-settings"><div class="appearance-grid"><div class="appearance-group"><div><h2 class="settings-title">显示外观</h2><div class="settings-description">选择适合当前环境的界面亮度。</div></div><div class="theme-options"><button class="filter ${state.theme === "dark" ? "active" : ""}" data-theme-choice="dark">${icons.moon}深色</button><button class="filter ${state.theme === "light" ? "active" : ""}" data-theme-choice="light">${icons.sun}浅色</button></div></div><div class="appearance-group font-size-group"><div><h2 class="settings-title">界面字号</h2><div class="settings-description">同步放大文字、数字和操作控件，适合大尺寸与高分辨率屏幕。</div></div><div class="font-size-options" role="group" aria-label="界面字号"><button class="filter ${state.fontSize === "compact" ? "active" : ""}" data-font-size="compact"><strong>紧凑</strong><span>90%</span></button><button class="filter ${state.fontSize === "standard" ? "active" : ""}" data-font-size="standard"><strong>标准</strong><span>100%</span></button><button class="filter ${state.fontSize === "large" ? "active" : ""}" data-font-size="large"><strong>大</strong><span>115%</span></button><button class="filter ${state.fontSize === "xlarge" ? "active" : ""}" data-font-size="xlarge"><strong>特大</strong><span>130%</span></button></div></div></div></div>
    ${workbenchInstalled("media") ? `<div class="settings-card ai-settings"><div class="section-header"><div><h2 class="settings-title">WeMM 视觉搜索引擎</h2><div class="settings-description">WeMM-Embedding-2B · 256维 · LanceDB · 所有计算均在本机完成</div></div><span class="setting-value ${paused ? "paused" : ""}">${paused ? "已暂停" : modelState}</span></div><div class="ai-metrics"><div><span>模型位置</span><strong>${escapeHtml(engine.modelPath || "~/Library/Application Support/DirectorToolbox/WeMM-Embedding-2B")}</strong></div><div><span>已切分镜头</span><strong>${state.status?.stats?.sceneCount || 0}</strong></div><div><span>已生成向量</span><strong>${state.status?.stats?.vectorCount || 0}</strong></div><div><span>向量维度</span><strong>256</strong></div></div><div class="setting-line"><div><div class="setting-name">镜头视觉索引</div><div class="settings-description">${paused ? "索引已安全暂停，已完成的镜头和向量全部保留；新增影片会等待你继续后再处理。" : "自动切镜头；超过 10 秒的长镜头拆成带重叠的搜索窗口，结果仍保留精确时间码。后台服务重启后会自动从未完成位置继续。"}</div></div>${ai.running ? `<button class="button ${pausing ? "" : "primary"}" data-action="ai-pause" ${pausing ? "disabled" : ""}>${pausing ? "正在安全暂停…" : `${icons.pause}暂停索引`}</button>` : `<button class="button primary" data-action="ai-index" ${!engine.installed || !engine.modelPresent || !(state.status?.stats?.videoCount || 0) ? "disabled" : ""}>${paused ? icons.play : icons.spark}${paused ? "继续视觉索引" : "建立视觉索引"}</button>`}</div>${ai.error ? `<div class="error-message">${escapeHtml(ai.error)}</div>` : ""}</div>
    ${localRetrievalSettings()}${indexFailuresPanel()}<div class="settings-card"><div class="section-header"><div><h2 class="settings-title">素材位置</h2><div class="settings-description">点击更新后只处理新增、修改和移除的文件；新视频会自动加入 WeMM 视觉索引队列。扫描只读取素材，不会移动或改写源文件。已隐藏 ${state.status?.stats?.duplicateCount || 0} 个重复版本。</div></div><button class="button small" data-action="scan" ${state.status?.scan?.running ? "disabled" : ""}>${icons.refresh}全部更新</button></div>
      ${sources.length ? `<div class="source-list">${sources.map(sourceRow).join("")}</div>` : emptyState("library")}
      <h3>排除目录</h3><p class="settings-description">这些目录及子目录不参与搜索或后续分析。原文件与已有索引保留，取消排除后可恢复。当前已排除 ${state.status?.stats?.excludedCount || 0} 条素材。</p>
      <div class="source-list">${(state.status?.settings?.excludedPaths || []).map(folder=>`<div class="source-row"><div class="source-icon">${icons.folder}</div><div class="source-path">${escapeHtml(folder)}</div><button class="button small" data-action="remove-exclusion" data-path="${escapeHtml(folder)}">取消排除</button></div>`).join('')}</div>
      <div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:16px"><input id="exclusion-path" aria-label="要排除的目录完整路径" placeholder="粘贴目录完整路径" style="flex:1;min-width:220px"><button class="button" data-action="add-exclusion">排除该目录</button></div>
    </div>` : `<section class="settings-card"><h2 class="settings-title">这台电脑未启用素材检索</h2><p class="settings-description">无需广告案例库、素材索引或 WeMM 模型，可以直接进入其他已选择的工作台。</p></section>`}`;
}

function page() {
  if (state.loading) return `<div class="empty"><div><div class="scan-pulse" style="margin:auto"></div><p class="empty-copy">正在连接本机素材引擎…</p></div></div>`;
  if (isMediaView(state.view)&&failed.has("media"))return '<div role="alert">素材模块加载失败，其他工作台可继续使用。</div>';
  if (state.error && isMediaView(state.view)) return `<div class="empty"><div><div class="empty-title">无法连接素材引擎</div><p class="empty-copy">${escapeHtml(state.error)}</p></div></div>`;
  if (state.view === "music") return `<iframe id="music-workbench" title="音乐工作台" src="/music.html" style="display:block;width:100%;height:100%;border:0"></iframe>`;
  if (state.view === "toolbox") return toolboxPage();
  if (state.view === "copywriting") return copyWorkbench?.page()||"";
  if (state.view === "subtitles") return `<iframe id="subtitle-workbench" title="Final Cut 字幕工作台" src="/subtitle-studio.html" style="display:block;width:100%;height:100%;min-height:0;border:0;border-radius:12px"></iframe>`;
  if (state.view === "storyboard") {const module=moduleById('storyboard');return module?.running?`<div class="storyboard-embedded"><div class="storyboard-tools"><span>分镜创作 · V${escapeHtml(module.version||'')}</span><button class="button small" data-action="stop-module" data-module="storyboard">停止分镜创作</button></div><iframe id="storyboard-workbench" title="分镜创作" data-src="${escapeHtml(module.url)}"></iframe></div>`:externalModulePage('storyboard');}
  if (state.view === "visual" || state.view === "tts" || state.view === "qwen" || state.view === "replication") return externalModulePage(state.view);
  if (state.view === "library") return libraryPage();
  if (state.view === "search") return searchPage();
  if (state.view === "basket") return basketPage();
  if (state.view === "settings") return settingsPage();
  return homePage();
}

function scanBar() {
  // Shared by full renders and background polling; hidden modules stay hidden
  // even while indexing continues or changes between running/paused states.
  if (!isMediaView(state.view)||!visualProgress) return "";
  if (state.status?.mediaUnavailable) return `<div class="copy-notice" role="status">素材索引状态暂不可读：${escapeHtml(state.status.mediaUnavailable)}。${state.status.mediaStatusStale ? "保留上次读取的目录和数量，等待恢复；当前进度尚未确认。" : "请检查素材后台；其他工作台可继续使用。"}</div>`;
  const scan = state.status?.scan;
  const ai = state.status?.ai;
  const pausing = ai?.running && ai.phase === "pausing";
  const visual = visualProgress(state.status || {});
  let scanMarkup = '';
  if (scan?.running) {
    const discovering = scan.phase === "discovering";
    const handoff = scan.phase === "handoff";
    const percent = discovering ? 0 : handoff ? 100 : scan.discovered ? (scan.scanned / scan.discovered) * 100 : 0;
    const label = discovering ? "正在查找新增与变化" : handoff ? "正在加入视觉索引队列" : "正在读取新增素材";
    const detail = discovering ? `已发现 ${formatNumber(scan.discovered)} 条素材` : `${formatNumber(scan.scanned)} / ${formatNumber(scan.discovered)} 个文件`;
    scanMarkup = `<div class="index-progress-shell scan" role="status" aria-live="polite"><div class="progress-ring ${discovering ? "indeterminate" : ""}" style="--progress:${percent * 3.6}deg"><div><strong>${discovering ? "…" : formatProgress(percent)}</strong><span>扫描</span></div></div><div class="progress-main"><div class="progress-heading"><strong>${label}</strong><span>${detail}</span></div><div class="progress-track"><i style="width:${discovering ? 18 : percent}%"></i></div><div class="progress-file">${escapeHtml(scan.current || "正在读取素材位置…")}</div></div><div class="progress-stats"><span><strong>${scan.added || 0}</strong> 新增</span><span><strong>${scan.updated || 0}</strong> 修改</span><span><strong>${scan.removed || 0}</strong> 移除记录</span></div></div>`;
  }
  if (!visual.visible) return scanMarkup;
  const phaseLabel = ai?.running ? (ai.phase === 'detecting' ? '正在切分镜头' : ai.phase === 'embedding' ? 'WeMM 正在理解画面' : pausing ? '正在安全暂停' : '正在启动视觉引擎') : visual.paused ? (visual.maintenance ? '升级维护中 · 待恢复视觉索引' : '视觉索引已暂停') : visual.error ? '视觉索引出错 · 进度已保留' : visual.remaining ? '仍有未完成的视觉索引' : '全库视觉索引已完成';
  const sceneDetail = ai?.running ? (ai.currentSceneTotal ? `当前视频 ${ai.currentSceneCompleted} / ${ai.currentSceneTotal} 个镜头` : '正在准备本轮任务') : visual.failed ? `${formatNumber(visual.failed)} 个视频需重试` : '已完成的结果持续保留';
  const round = ai?.running ? ` · 本轮剩余 ${formatNumber(visual.roundRemaining)} 个` : '';
  const outside = ai?.running && visual.outsideQueue ? ` · 另有 ${formatNumber(visual.outsideQueue)} 个待续接` : '';
  const control = ai?.running ? `<button class="button small progress-control" data-action="ai-pause" ${pausing ? 'disabled' : ''}>${icons.pause}${pausing ? '暂停中' : '暂停'}</button>` : visual.remaining ? `<button class="button primary small" data-action="ai-index">${icons.play}继续／重试索引</button>` : '';
  return scanMarkup + `<div class="index-progress-shell ai ${visual.paused ? 'paused' : ''}" role="status" aria-live="polite"><div class="progress-ring" style="--progress:${visual.percent * 3.6}deg"><div><strong>${formatProgress(visual.percent)}</strong><span>全库视觉</span></div></div><div class="progress-main"><div class="progress-heading"><strong>${phaseLabel}</strong><span>${sceneDetail}</span></div><div class="progress-track"><i style="width:${visual.percent}%"></i></div><div class="progress-library">全库完成 ${formatNumber(visual.ready)} / ${formatNumber(visual.total)} 个视频 · <strong>全库剩余 ${formatNumber(visual.remaining)} 个</strong>${round}${outside}</div><div class="progress-file">${escapeHtml(ai?.currentAsset || '已完成的镜头和向量均已保存，不会重建索引库。')}</div>${visual.error ? `<div class="progress-error" role="alert">${escapeHtml(visual.error)}</div>` : ''}</div><div class="progress-actions"><div class="progress-stats"><span><strong>${formatNumber(visual.ready)}</strong> 全库完成</span><span><strong>${formatNumber(visual.remaining)}</strong> 全库剩余</span><span><strong>${formatNumber(ai?.embeddedScenes || 0)}</strong> 本轮新向量</span></div>${visual.failed || state.status?.retrieval?.errorAssets ? `<button class="button small" data-action="show-index-failures">检查失败文件</button>` : ""}${control}</div></div>`;
}

function addSourceModal() {
  if (state.modal !== "add-source") return "";
  return `<div class="modal-layer" data-action="close-modal"><form class="modal" id="source-form"><div class="modal-header"><h2 class="modal-title">添加素材位置</h2><button type="button" class="modal-close" data-action="close-modal">${icons.close}</button></div><label class="field-label" for="source-path">素材文件夹</label><div class="path-picker"><input class="field" id="source-path" name="path" placeholder="选择文件夹，或粘贴完整路径" autofocus required/><button type="button" class="button pick-directory" data-action="pick-directory">${icons.folder}<span>选择文件夹</span></button></div><div class="field-help">点击“选择文件夹”会打开 macOS 目录窗口；也可以在 Finder 中按 ⌥⌘C 复制完整路径后粘贴。扫描只读取素材，不会移动或改写源文件。</div><div id="source-error" class="error-message"></div><div class="modal-actions"><button type="button" class="button" data-action="close-modal">取消</button><button class="button primary" type="submit">添加并开始扫描</button></div></form></div>`;
}

function detailDrawer() {
  const asset = state.selected;
  if (!asset) return "";
  const matches = asset.matches?.length ? asset.matches : asset.sceneId ? [asset] : [];
  const activeSegment = matches.find((match) => match.sceneId === state.activeSegmentId) || matches[0] || asset;
  const preview = asset.type === "video" ? `<video src="${asset.mediaUrl}" controls preload="metadata" poster="${activeSegment.thumbnailUrl || asset.thumbnailUrl || ""}" ${activeSegment.sceneId ? `data-scene-start="${activeSegment.startTime}" data-scene-end="${activeSegment.endTime}"` : ""}></video>` : asset.thumbnailUrl ? `<img src="${asset.mediaUrl}" alt="${escapeHtml(asset.name)}"/>` : `<div class="media-fallback">${icons.image}</div>`;
  const metadata = [
    ["格式", asset.extension.replace(".", "").toUpperCase()],
    [activeSegment.sceneId ? "原匹配范围" : "时长", activeSegment.sceneId ? `${preciseTime(activeSegment.startTime)} – ${preciseTime(activeSegment.endTime)}` : asset.type === "video" ? formatDuration(asset.duration) : "静态图片"],
    ["分辨率", asset.width ? `${asset.width} × ${asset.height}` : "—"],
    ["帧率", asset.fps ? `${asset.fps} fps` : "—"],
    ["编码", asset.codec || "—"],
    ["文件大小", formatBytes(asset.size)],
    ["相机", asset.camera || "—"],
    [activeSegment.sceneId ? "视觉匹配" : "修改时间", activeSegment.sceneId && activeSegment.similarity != null ? matchLabel(activeSegment) : formatDate(asset.modifiedAt)]
  ];
  const segmentList = matches.length ? `<section class="segment-section"><div class="segment-heading"><div><h3>匹配时间点</h3><p>点击任意时间段，预览会直接跳到对应画面。</p></div><span>${matches.length} 段</span></div><div class="segment-list">${matches.map((match, index) => `<button class="segment-item ${match.sceneId === activeSegment.sceneId ? "active" : ""}" data-action="seek-segment" data-scene-id="${match.sceneId}" data-start="${match.startTime}" data-end="${match.endTime}"><span class="segment-index">${String(index + 1).padStart(2, "0")}</span><strong>${formatDuration(match.startTime)} – ${formatDuration(match.endTime)}</strong><span>${matchLabel(match)}</span>${icons.chevron}</button>`).join("")}</div></section>` : "";
  const finalCutLabel = "发送选定片段到 Final Cut";
return `<div class="drawer-layer" data-action="close-drawer"><aside class="drawer" role="dialog" aria-modal="true" aria-label="素材预览"><div class="drawer-preview">${preview}<button class="drawer-close" aria-label="关闭素材预览" data-action="close-drawer">${icons.close}</button></div><div class="drawer-body"><h2 class="drawer-name">${escapeHtml(asset.name)}</h2><div class="drawer-path">${escapeHtml(asset.path)}</div><p class="preview-status" role="status">${asset.type === 'video' ? '正在读取原视频，加载后定位匹配画面…' : ''}</p>${state.clipSelection ? trimControls() : ""}${activeSegment.matchedText ? `<p class="matched-evidence">${escapeHtml(activeSegment.matchedText)}</p>` : ""}${segmentList}<div class="drawer-actions"><button class="button primary" data-action="send-final-cut" data-id="${asset.id}" data-scene-id="${activeSegment.sceneId || ""}">${icons.film}${finalCutLabel}</button><button class="button" data-action="reveal" data-id="${asset.id}">${icons.finder}在 Finder 中显示</button><button class="button" data-action="open" data-id="${asset.id}">${icons.external}${matches.length ? "系统打开整片" : "打开原素材"}</button><button class="button" data-action="toggle-basket" data-id="${asset.id}">${icons.basket}${asset.inBasket ? "移出素材篮" : "加入素材篮"}</button><button class="button" data-action="copy-path">复制文件路径</button><button class="button" data-action="copy-match">复制路径与时间码</button></div><div class="final-cut-note">默认沿用上次资源库和事件，可通过“＋ 更换目标”切换。链接原素材，保留镜头时间码，不改动剪辑时间线。</div><div class="metadata">${metadata.map(([key, value]) => `<div class="meta-cell"><div class="meta-key">${key}</div><div class="meta-value">${escapeHtml(value)}</div></div>`).join("")}</div></div></aside></div>`;
}

function render() {
  document.body.dataset.workbench=state.view;
  if (searchComposing && document.activeElement?.id === "global-search") return;
  if (copyComposing) return;
  if(state.view==='music'&&document.querySelector('#music-workbench')){
    document.querySelector('.topbar').outerHTML=topbar();
    document.querySelector('#music-workbench').contentWindow?.postMessage({type:'director-theme'},location.origin);return;
  }
  if(state.view==='storyboard'&&document.querySelector('#storyboard-workbench')&&moduleById('storyboard')?.running){
    const slot=document.querySelector('#progress-slot');if(slot)slot.innerHTML=scanBar();
    const stop=document.querySelector('.storyboard-tools button');if(stop){stop.disabled=state.moduleBusy==='storyboard';stop.textContent=state.moduleBusy==='storyboard'?'正在停止…':'停止分镜创作';}
    let toast=document.querySelector('.toast');if(state.toast){if(!toast){toast=document.createElement('div');toast.className='toast';app.after(toast);}toast.textContent=state.toast;}else toast?.remove();return;
  }
  disposeSkimmers();
  trimPlayer?.dispose();
  trimPlayer = null;
  const workspaceScroll = document.querySelector(".workspace")?.scrollTop || 0;
  const copyScroll = [...document.querySelectorAll("[data-copy-scroll]")].map((node) => [node.dataset.copyScroll, node.scrollTop]);
  const active = document.activeElement;
  const focusId = active?.id;
  const textSelection = active?.tagName === "TEXTAREA" || (active?.tagName === "INPUT" && active.type === "text") ? [active.selectionStart, active.selectionEnd] : null;
  const editorScroll = active?.scrollTop || 0;
  const activeSearch = document.activeElement?.id === "global-search" ? document.activeElement : null;
  const selection = activeSearch ? {
    start: activeSearch.selectionStart,
    end: activeSearch.selectionEnd,
    direction: activeSearch.selectionDirection
  } : null;
  app.innerHTML = `<div class="app-shell">${sidebar()}<main class="main">${topbar()}<div id="progress-slot">${scanBar()}</div><div class="workspace">${page()}</div></main></div>${addSourceModal()}${detailDrawer()}${state.toast ? `<div class="toast" role="status">${escapeHtml(state.toast)}</div>` : ""}`;
  const storyboardFrame=document.querySelector('#storyboard-workbench');
  if(storyboardFrame){
    let attempts=0;
    const navigate=()=>{if(!storyboardFrame.isConnected||storyboardFrame.dataset.ready)return;storyboardFrame.src=storyboardFrame.dataset.src;
      setTimeout(()=>{if(!storyboardFrame.isConnected||storyboardFrame.dataset.ready)return;if(++attempts<3)navigate();else showToast('分镜页面尚未连接，请返回首页后重新进入；项目文件保留');},2500);};
    requestAnimationFrame(navigate);
  }
  bindPreviewEvents();
  for (const nav of document.querySelectorAll(".nav-item")) {
    const label = nav.querySelector(".nav-label")?.textContent;
    if (label) { nav.setAttribute("aria-label", label); nav.title = label; }
  }
  document.querySelector(".workspace").scrollTop = workspaceScroll;
  for (const [name, scrollTop] of copyScroll) {
    const element = document.querySelector(`[data-copy-scroll="${name}"]`);
    if (element) element.scrollTop = scrollTop;
  }
  if (focusId && focusId !== "global-search") {
    const element = document.getElementById(focusId);
    element?.focus({ preventScroll: true });
    if (textSelection && element?.setSelectionRange) { element.setSelectionRange(...textSelection); element.scrollTop = editorScroll; }
  }
  if (selection) {
    const nextSearch = document.querySelector("#global-search");
    nextSearch?.focus({ preventScroll: true });
    nextSearch?.setSelectionRange(selection.start, selection.end, selection.direction || "none");
  }
}

function renderBackground() {
  if(state.view==="music")return;
  // A focused shortcut must not suppress a status change indefinitely.
  // render() restores the same control using its stable DOM id.
  if(state.view==='toolbox'&&!state.selected&&!state.modal&&document.activeElement?.id?.startsWith('desk-'))return render();
  const failurePanel=document.querySelector('#index-failures-panel');
  if(failurePanel&&!failurePanel.contains(document.activeElement))failurePanel.outerHTML=indexFailuresPanel();
  const textPanel = document.querySelector('#text-index-panel');
  if (textPanel && !textPanel.contains(document.activeElement)) textPanel.outerHTML = localRetrievalSettings();
  // Polling must not replace an editor, an open player, or a focused control.
  if (isMediaView(state.view) || state.view === "copywriting" || state.view === "subtitles" || state.view === "storyboard" || state.selected || state.modal || app.contains(document.activeElement) || searchComposing || copyComposing) {
    const slot = document.querySelector("#progress-slot");
    if (slot && !slot.contains(document.activeElement)) slot.innerHTML = scanBar();
    return;
  }
  render();
}

function bindPreviewEvents() {
  if(!isMediaView(state.view)||!bindCardSkimmers)return;
  disposeSkimmers = bindCardSkimmers({root: app, findAsset: key => state.assets.find(item => mediaAssetKey(item) === key), openPreview: openMediaPreview, notify: showToast});
  const player = document.querySelector('.drawer-preview video');
  if(player) {
    trimPlayer = bindTrimPlayer({player, panel: document.querySelector('.clip-trim'), getSelection: () => state.clipSelection, notify: showToast});
    const status = document.querySelector('.preview-status');
    player.addEventListener('loadeddata', () => { if(status) status.textContent = '用下方滑条锁定发送入点；播放只浏览，按 I / O 设置入点和出点。'; });
    player.addEventListener('error', () => { if(status) status.textContent = '内置预览无法读取此视频。请检查硬盘连接，或点击“系统打开整片 / 在 Finder 中显示”。'; });
  }
}

async function switchView(view) {
  if (view === 'music' && (state.moduleBusy === 'music' || state.musicService?.phase === 'stopping')) return showToast('音乐工作台正在停止，请稍后再打开');
  const moduleId = ({home:"media",library:"media",search:"media",basket:"media"})[view] || view;
  if (Object.hasOwn(workbenchNames,moduleId) && !workbenchInstalled(moduleId)) { state.view="settings";render();return showToast("请先选择这台电脑需要的工作台"); }
  if(['media','copywriting'].includes(moduleId)&&!await ensureClient(moduleId)){
    showToast(workbenchNames[moduleId]+'暂时无法载入。其他工作台可继续使用，修复后请重新打开工具箱。');return;
  }
  if(view==='settings'&&workbenchInstalled('media'))await ensureClient('media');
  if (state.view === "subtitles" && view !== "subtitles") {
    const frame = document.querySelector('#subtitle-workbench');
    if (frame?.contentWindow?.subtitleCanLeave && !frame.contentWindow.subtitleCanLeave() && !confirm('字幕仍有未保存的输入或正在保存。建议先保存；当前输入也会保留在本机恢复草稿中。仍要切换？')) return;
  }
  if(state.view==='storyboard'&&view!=='storyboard'&&!await saveStoryboardFrame())return;
  state.view = view;
  document.querySelector(".workspace")?.scrollTo(0, 0);
  state.selected = null;
  if (view === "copywriting") { state.query = ""; return copyWorkbench.load(); }
  if (view === "music") { state.query="";render();return; }
  if (view === "subtitles") { state.query = ""; render(); return; }
  if (["toolbox", "visual", "tts", "qwen", "replication", "storyboard", "home"].includes(view)) state.query = "";
  if (view !== "search" && state.query) state.query = "";
  state.sort = view === "search" ? "relevance" : "recent";
  if (["toolbox", "visual", "tts", "qwen", "replication", "storyboard"].includes(view)) await loadModules();
  else await loadAssets();
  if(view==="settings"&&workbenchInstalled("media"))await loadIndexFailures();
  render();
}

window.addEventListener('message',event=>{
  const frame=document.querySelector('#subtitle-workbench');
  if(event.origin!==window.location.origin||!frame||event.source!==frame.contentWindow||event.data?.type!=='director-subtitle-home'||state.view!=='subtitles')return;
  void switchView('toolbox').catch(error=>showToast(error.message));
});

function openExternalModule(id) {
  if(id==='storyboard'){state.view='storyboard';render();return;}
  const module = moduleById(id);
  if (!module?.running || !module.url) return showToast("模块尚未启动完成");
  window.location.assign(module.url);
}

async function startExternalModule(id) {
  if (state.moduleBusy) return showToast("请等待当前模块操作完成");
  const sequence = ++state.moduleStartSequence;
  state.moduleBusy = id;
  state.moduleOperation = "start";
  render();
  try {
    await api(`/api/modules/${id}/start`, { method: "POST", body: "{}" });
    if (sequence !== state.moduleStartSequence) return;
    const attempts = id === "tts" ? 180 : 40;
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      if (sequence !== state.moduleStartSequence) return;
      if (!await loadModules()) throw new Error("无法读取启动状态，请恢复连接后重试");
      if (sequence !== state.moduleStartSequence) return;
      if(moduleById(id)?.phase==="unknown"&&id==="visual")throw Error(moduleById(id).error);
      if (moduleById(id)?.running) {
        state.moduleBusy = null;
        state.moduleOperation = null;
        render();
        return openExternalModule(id);
      }
      if (attempt % 3 === 0) render();
    }
    throw new Error(id === "tts" ? "TTS 模型仍在加载，请稍后再打开" : "模块启动超时，请检查原工作台日志");
  } catch (error) {
    if (sequence !== state.moduleStartSequence) return;
    state.moduleBusy = null;
    state.moduleOperation = null;
    render();
    showToast(error.message);
  }
}

async function stopExternalModule(id) {
  if(id==='storyboard'&&!await saveStoryboardFrame())return;
  try{if(id==='copywriting')await copyWorkbench?.prepareExit();
  if(id==='subtitles'){const f=document.querySelector('#subtitle-workbench');if(f?.contentWindow?.subtitlePrepareExit)await f.contentWindow.subtitlePrepareExit();}}catch(error){return showToast(error.message);}
  if(['subtitles','copywriting'].includes(id)&&state.view===id)state.view='toolbox';
  if (state.moduleBusy && !(id === "tts" && state.moduleBusy === id && state.moduleOperation === "start")) return showToast("请等待当前模块操作完成");
  state.moduleStartSequence += 1;
  state.moduleBusy = id;
  state.moduleOperation = "stop";
  render();
  try {
    if (id === 'music') {
      await api('/api/music/stop', {method:'POST',headers:{'Content-Type':'application/json','X-Director-Music':'1'},body:'{}'});
    } else {
      await api(`/api/modules/${id}/stop`, { method: "POST", body: "{}" });
    }
    for (let attempt = 0; attempt < 15; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      if (!await loadModules()) throw new Error("无法确认停止结果，请恢复连接后重试");
      if (moduleById(id)?.phase === "stopped") break;
    }
    state.moduleBusy = null;
    state.moduleOperation = null;
    render();
    const name = id === 'music' ? '音乐工作台' : workbenchNames[id];
    showToast(moduleById(id)?.phase === "stopped" ? name + (id==='music'?'已停止，曲库已保留':'已停止') : '尚未确认停止，请刷新状态');
  } catch (error) {
    state.moduleBusy = null;
    state.moduleOperation = null;
    render();
    showToast(error.message);
  }
}

async function toggleBasket(id) {
  const asset = state.assets.find((item) => item.id === id) || state.selected;
  const remove = asset?.inBasket;
  await api(`/api/basket/${id}`, { method: remove ? "DELETE" : "POST" });
  if (asset) asset.inBasket = !remove;
  if (state.selected?.id === id) state.selected.inBasket = !remove;
  await loadStatus({ quiet: true });
  if (state.view === "basket" && remove) { await loadAssets(); render(); }
  else for (const button of app.querySelectorAll('[data-action="toggle-basket"]')) {
    if(button.dataset.id!==id)continue;
    button.classList.toggle('active',!remove);
    button.title=remove?'加入素材篮':'移出素材篮';
    if(!button.classList.contains('basket-button'))button.innerHTML=icons.basket+button.title;
  }
  showToast(remove ? "已移出素材篮" : "已加入素材篮");
}

app.addEventListener("click", async (event) => {
  const viewButton = event.target.closest("[data-view]");
  if (viewButton) return switchView(viewButton.dataset.view);
  const actionButton = event.target.closest("[data-action]");
  const action = actionButton?.dataset.action;
  if(action==='show-index-failures') {
    if(state.view!=='settings')await switchView('settings');
    await loadIndexFailures();render();document.querySelector('#index-failures-panel')?.scrollIntoView({behavior:'smooth',block:'start'});return;
  }
  if(['check-index-failures','refresh-index-failures','retry-index-file','reveal-failed-file'].includes(action)) {
    if(action==='reveal-failed-file') {
      try{await api('/api/assets/'+encodeURIComponent(actionButton.dataset.id)+'/reveal',{method:'POST',body:'{}'});}catch(error){showToast(error.message);}return;
    }
    if(state.indexFailureBusy)return;
    state.indexFailureBusy=action==='retry-index-file'?actionButton.dataset.id:'check';
    state.indexFailureError=null;render();
    try {
      if(action==='check-index-failures')await api('/api/index-failures/check',{method:'POST',body:'{}'});
      if(action==='retry-index-file') {
        const result=await api('/api/index-failures/'+encodeURIComponent(actionButton.dataset.id)+'/retry',{method:'POST',body:'{}'});
        showToast(result.accepted?'已提交该视频的失败步骤；其他影片保持原队列':result.check.title+'：'+result.check.action);
      }
      await loadIndexFailures();
    }catch(error){state.indexFailureError=error.message;}
    finally{state.indexFailureBusy=null;render();}return;
  }
  if (action === "save-workbenches") {
    const installed=[...app.querySelectorAll('[data-workbench-selected]:checked')].map(e=>e.dataset.workbenchSelected);
    state.workbenchSaving=true;
    try { await api('/api/workbenches',{method:'POST',body:JSON.stringify({installed})}); state.workbenchDraft=null;await refreshAll({quiet:true});showToast('已保存本机工作台选择，原有项目与数据保留'); }
    catch(error) { showToast(error.message); }
    finally { state.workbenchSaving=false;render(); }
    return;
  }
  if (action === 'precision-search') {
    state.precision = !state.precision;
    await loadAssets(); render(); return;
  }
  if (action === 'text-index-start' || action === 'text-index-pause') {
    try {
      state.status.retrieval = await api(`/api/retrieval/${action === 'text-index-start' ? 'start' : 'pause'}`, { method: 'POST', body: '{}' });
      render(); showToast(action === 'text-index-start' ? '本机台词与画面文字后台分析已启动' : '完成当前 30 秒分析段后暂停');
    } catch (error) { showToast(error.message); }
    return;
  }
  if (action?.startsWith("copy-") && !['copy-path','copy-match'].includes(action)) return copyWorkbench.action(actionButton);
  if (action === 'preview-asset') return openMediaPreview(actionButton.dataset.key);
  if (action === "audit-desk") return auditDesk();
  if (action === "refresh-modules") { await loadModules(); return render(); }
  if(action==='launch-storyboard'||(action==='enter-tool'&&actionButton.dataset.module==='storyboard')){await switchView('storyboard');return;}

  if(action==="enter-tool"&&["visual","storyboard","qwen","replication","tts"].includes(actionButton.dataset.module)){
    const id=actionButton.dataset.module;
    if(!await loadModules())return showToast("暂时无法确认服务状态");
    const m=moduleById(id);
    if(m?.running)return openExternalModule(id);
    if(m?.installed&&m.phase!=="unknown")return startExternalModule(id);
  }
  if (action === "enter-tool") return switchView(actionButton.dataset.module === "media" ? "home" : actionButton.dataset.module);
  if (action === "start-module") return startExternalModule(actionButton.dataset.module);
  if (action === "stop-module") return stopExternalModule(actionButton.dataset.module);
  if (action === "open-module") return openExternalModule(actionButton.dataset.module);
  if (action === "toggle-theme") {
    applyTheme(state.theme === "dark" ? "light" : "dark");
    if (state.view === 'subtitles') {
      document.querySelector('.topbar').outerHTML = topbar();
      document.querySelector('#subtitle-workbench')?.contentWindow?.postMessage({type: 'director-theme'}, window.location.origin);
    } else render();
    return showToast(`已切换为${state.theme === "light" ? "浅色" : "深色"}界面`);
  }
  if (action === "add-source") { state.modal = "add-source"; render(); setTimeout(() => document.querySelector("#source-path")?.focus(), 0); return; }
  if (action === "pick-directory") {
    const input = document.querySelector("#source-path");
    const errorElement = document.querySelector("#source-error");
    const label = actionButton.querySelector("span");
    actionButton.disabled = true;
    if (label) label.textContent = "等待选择…";
    if (errorElement) errorElement.textContent = "";
    try {
      const result = await api("/api/system/select-directory", { method: "POST", body: "{}" });
      if (result.path && input) {
        input.value = result.path;
        input.focus();
      }
    } catch (error) {
      if (errorElement) errorElement.textContent = error.message;
    } finally {
      actionButton.disabled = false;
      if (label) label.textContent = "选择文件夹";
    }
    return;
  }
  if (action === "close-modal" && (event.target === actionButton || actionButton.matches("button"))) { state.modal = null; render(); return; }
  if (action === "close-drawer" && (event.target === actionButton || event.target.closest("button"))) { state.selected = null; render(); return; }
  if (action === "toggle-basket") { event.stopPropagation(); return toggleBasket(actionButton.dataset.id); }
  if (action === "seek-segment") {
    const sceneId = actionButton.dataset.sceneId;
    const match = state.selected?.matches?.find((item) => item.sceneId === sceneId);
    const video = document.querySelector(".drawer-preview video");
    if (!match || !video) return;
    state.activeSegmentId = sceneId;
    try { state.clipSelection = newClipSelection(state.selected, match); }
    catch (error) { return showToast(error.message); }
    video.dataset.sceneStart = String(match.startTime);
    video.dataset.sceneEnd = String(match.endTime);
    trimPlayer?.changeSegment();
    for (const button of document.querySelectorAll(".segment-item")) button.classList.toggle("active", button === actionButton);
    for (const cell of document.querySelectorAll('.meta-cell')) {
      if(cell.querySelector('.meta-key')?.textContent==='原匹配范围') cell.querySelector('.meta-value').textContent=`${preciseTime(match.startTime)} – ${preciseTime(match.endTime)}`;
    }
    return;
  }
  if (action === 'copy-path' || action === 'copy-match') {
    try { await useMediaFile(action,state.selected); } catch(error) {showToast(`复制未完成：${error.message}`);} return;
  }
  if (action === "send-final-cut") {
    if (!state.clipSelection || !trimPlayer?.canSend()) return showToast('请等待预览画面定位完成，再发送选定片段');
    document.querySelector('.drawer-preview video')?.pause();
    const requestItem = selectionRequest(state.clipSelection);
    return openFinalCutTransfer({api, items: [requestItem], query: state.query, onMessage: showToast});
  }
  if (action === "reveal" || action === "open") {
    try { await useMediaFile(action,state.assets.find(item=>item.id===actionButton.dataset.id)||state.selected); }
    catch(error) {showToast(`操作未完成：${error.message}`);} return;
  }
  if (action === "add-exclusion" || action === "remove-exclusion") {
    const folder = action === "add-exclusion" ? document.querySelector('#exclusion-path').value.trim() : actionButton.dataset.path;
    if (!folder) return showToast('请填写目录完整路径');
    try {
      await api('/api/exclusions', {method:action==='add-exclusion'?'POST':'DELETE', body:JSON.stringify({path:folder})});
      await refreshAll({quiet:true});render();showToast(action==='add-exclusion'?'目录已排除，原文件和已有索引保留':'已取消排除，可继续使用已有索引');
    } catch(error) {showToast(error.message);}
    return;
  }
  if (action === "scan") {
    const sourceId = actionButton?.dataset.sourceId || null;
    try {
      await api("/api/scan", { method: "POST", body: JSON.stringify(sourceId ? { sourceId } : {}) });
      await refreshAll({ quiet: true });
      showToast(sourceId ? "正在增量更新这个素材位置" : "正在增量更新全部素材位置");
    } catch (error) { showToast(error.message); }
    return;
  }
  if (action === "ai-index") {
    try {
      await api("/api/ai/index", { method: "POST", body: "{}" });
      await refreshAll({ quiet: true });
      showToast("视觉索引已开始，可在顶部查看进度");
    } catch (error) { showToast(error.message); }
    return;
  }
  if (action === "ai-pause") {
    try {
      await api("/api/ai/pause", { method: "POST", body: "{}" });
      await loadStatus({ quiet: true });
      render();
      showToast("正在完成当前镜头，随后安全暂停");
    } catch (error) { showToast(error.message); }
    return;
  }
  if (action === "open-ai-settings") {
    state.view = "settings";
    state.query = "";
    await loadAssets();
    render();
    return;
  }
  if (action === "remove-source") {
    if (!confirm("只会移除索引，不会删除硬盘里的源文件。确定继续吗？")) return;
    await api(`/api/sources/${actionButton.dataset.id}`, { method: "DELETE" });
    await refreshAll({ quiet: true });
    return showToast("素材位置已从索引移除");
  }
  const chip = event.target.closest(".query-chip");
  if (chip) { state.query = chip.textContent.trim(); state.view = "search"; state.sort = "relevance"; await loadAssets(); render(); return; }
  const modeButton = event.target.closest("[data-search-mode]");
  if (modeButton) {
    state.searchMode = modeButton.dataset.searchMode;
    state.precision = false;
    if (state.query) await loadAssets();
    render();
    return;
  }
  const themeButton = event.target.closest("[data-theme-choice]");
  if (themeButton) {
    applyTheme(themeButton.dataset.themeChoice);
    render();
    return showToast(`已切换为${state.theme === "light" ? "浅色" : "深色"}界面`);
  }
  const fontSizeButton = event.target.closest("button[data-font-size]");
  if (fontSizeButton) {
    applyFontSize(fontSizeButton.dataset.fontSize);
    render();
    return showToast(`界面字号已调整为${fontSizeButton.querySelector("strong")?.textContent || "标准"}`);
  }
  const card = event.target.closest("[data-asset-key]");
  if (card) openMediaPreview(card.dataset.assetKey);
});

app.addEventListener("submit", async (event) => {
  if (event.target.id === "global-search-form") {
    event.preventDefault();
    if (!searchComposing) await submitSearch();
    return;
  }
  if (event.target.id !== "source-form") return;
  event.preventDefault();
  const form = event.target;
  const errorElement = form.querySelector("#source-error");
  const submit = form.querySelector("button[type=submit]");
  submit.disabled = true;
  submit.textContent = "正在验证…";
  try {
    await api("/api/sources", { method: "POST", body: JSON.stringify({ path: new FormData(form).get("path") }) });
    state.modal = null;
    state.view = "settings";
    await refreshAll({ quiet: true });
    showToast("已添加，开始在后台建立索引");
  } catch (error) {
    errorElement.textContent = error.message;
    submit.disabled = false;
    submit.textContent = "添加并开始扫描";
  }
});

app.addEventListener("change", async (event) => {
  if (event.target.matches('[data-workbench-selected]')) { state.workbenchDraft=[...app.querySelectorAll('[data-workbench-selected]:checked')].map(e=>e.dataset.workbenchSelected);return; }
  if (event.target.id === "sort-select") { state.sort = event.target.value; await loadAssets(); render(); }
});

app.addEventListener("click", async (event) => {
  const filter = event.target.closest("[data-type]");
  if (!filter) return;
  state.type = filter.dataset.type;
  await loadAssets();
  render();
});

let searchTimer;
let searchComposing = false;

async function submitSearch() {
  clearTimeout(searchTimer);
  const input = document.querySelector("#global-search");
  if (input) state.query = input.value.trim();
  if (!state.query) {
    input?.focus();
    return;
  }
  state.view = "search";
  state.sort = "relevance";
  await loadAssets();
  render();
}

function scheduleSearchUpdate() {
  clearTimeout(searchTimer);
  const visualReady = (state.status?.stats?.vectorCount || 0) > 0;
  if (state.searchMode !== "metadata") {
    return;
  }
  searchTimer = setTimeout(async () => {
    if (state.query) state.view = "search";
    state.sort = state.query ? "relevance" : "recent";
    await loadAssets();
    render();
  }, 320);
}

app.addEventListener("input", (event) => {
  if (event.target.id !== "global-search") return;
  state.query = event.target.value;
  if (searchComposing || event.isComposing) return;
  scheduleSearchUpdate();
});

app.addEventListener("compositionstart", (event) => {
  if (event.target.id !== "global-search") return;
  searchComposing = true;
  clearTimeout(searchTimer);
});

app.addEventListener("compositionend", (event) => {
  if (event.target.id !== "global-search") return;
  searchComposing = false;
  state.query = event.target.value;
  scheduleSearchUpdate();
});

document.addEventListener("keydown", (event) => {
  if (document.querySelector('.final-cut-dialog[open]')) return;
  const card = event.target.closest?.('[data-asset-key]');
  if(card && event.target===card && (event.key==='Enter'||event.key===' ')) { event.preventDefault();openMediaPreview(card.dataset.assetKey);return; }
  if(card && (event.key==='ContextMenu'||(event.shiftKey&&event.key==='F10'))) {event.preventDefault();const bounds=card.getBoundingClientRect();showMediaMenu(card,bounds.left,bounds.top);return;}
  if(state.selected&&event.key==='Tab') {
    const controls=[...document.querySelectorAll('.drawer button,.drawer video[controls],.drawer input')].filter(node=>!node.disabled);
    const first=controls[0],last=controls.at(-1);
    if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}
    else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
  }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    document.querySelector("#global-search")?.focus();
  }
  if (event.key === "Escape") {
    if (state.view === 'subtitles' && !state.modal && !state.selected) return;
    if(mediaMenu){closeMediaMenu();return;}
    if (state.modal) state.modal = null;
    else if (state.selected) state.selected = null;
    render();
  }
  if (event.key === "Enter" && event.target?.id === "global-search" && !event.isComposing && !searchComposing) {
    event.preventDefault();
    submitSearch();
  }
});

let copyComposing = false;
app.addEventListener("input", event => copyWorkbench?.input(event));
app.addEventListener("change", event => copyWorkbench?.input(event));
app.addEventListener("compositionstart", (event) => { if (event.target.id?.startsWith("cw-")) copyComposing = true; });
app.addEventListener("compositionend", (event) => { if (event.target.id?.startsWith("cw-")) { copyComposing = false; copyWorkbench?.input(event); } });

app.addEventListener('toggle',event=>{const id=event.target.dataset?.repairDetail;if(id){if(event.target.open)state.indexFailureOpen.add(id);else state.indexFailureOpen.delete(id);}},true);
await refreshAll();
setInterval(async()=>{if(state.view==='settings'&&workbenchInstalled('media')&&!state.indexFailureBusy){await loadIndexFailures();renderBackground();}},4000);

setInterval(async () => {
  if(!state.status){await refreshAll();return;}
  const wasScanRunning = state.status.scan.running;
  const wasAiRunning = state.status.ai.running;
  const wasPaused = state.status.ai.paused || state.status.ai.phase === 'paused';
  await loadStatus({ quiet: true });
  const scanFinished = wasScanRunning && !state.status.scan.running;
  const aiFinished = wasAiRunning && !state.status.ai.running;
  const indexChanged = !!wasAiRunning !== !!state.status.ai.running || wasPaused !== (state.status.ai.paused || state.status.ai.phase === 'paused');
  if ((scanFinished || aiFinished)&&isMediaView(state.view)&&groupVisualScenes) await loadAssets();
  // Replacing the focused input resets the browser selection/caret and breaks
  // Chinese IME. Keep polling state in the background, but defer a full render
  // until the user leaves the search field or explicitly submits the query.
  const searchFocused = document.activeElement?.id === "global-search";
  if (!searchComposing && !searchFocused && (state.view!=="toolbox"||indexChanged||scanFinished||wasAiRunning)) renderBackground();
  if (scanFinished) {
    const scan = state.status.scan;
    showToast(scan.error ? `更新异常：${scan.error}` : `增量更新完成：新增 ${scan.added || 0} · 修改 ${scan.updated || 0} · 移除 ${scan.removed || 0}`);
  } else if (aiFinished) {
    showToast(state.status.ai.error ? `视觉索引异常：${state.status.ai.error}` : "视觉索引已更新");
  }
}, 1200);

setInterval(async () => {
  if (!["toolbox", "visual", "tts", "qwen", "replication", "storyboard"].includes(state.view) || state.moduleBusy) return;
  const before = JSON.stringify([state.modules, state.musicService, state.modulesError]);
  await loadModules();
  if (before !== JSON.stringify([state.modules, state.musicService, state.modulesError])) renderBackground();
}, 3000);

async function saveStoryboardFrame(){const frame=document.querySelector('#storyboard-workbench');if(!frame)return true;const origin=new URL(frame.dataset.src||frame.src).origin,requestId=crypto.randomUUID();return new Promise(resolve=>{const finish=(ok,error)=>{clearTimeout(timer);window.removeEventListener('message',listener);if(error)showToast(error);resolve(ok);};const listener=e=>{if(e.source!==frame.contentWindow||e.origin!==origin||e.data?.type!=='director-storyboard-saved'||e.data.requestId!==requestId)return;finish(e.data.ok,e.data.error);};const timer=setTimeout(()=>finish(false,'分镜尚未响应保存，请先在分镜工作台保存后再停止或切换'),12000);window.addEventListener('message',listener);frame.contentWindow.postMessage({type:'director-storyboard-save',requestId},origin);});}
window.addEventListener('message',e=>{const f=document.querySelector('#storyboard-workbench');if(f&&e.source===f.contentWindow&&e.origin===new URL(f.dataset.src||f.src).origin&&e.data?.type==='director-storyboard-home')void switchView('toolbox');});

let storyboardLayoutObserver=null;
function syncStoryboardViewport(){const f=document.querySelector('#storyboard-workbench');if(!f?.contentWindow||f.dataset.ready!=='1')return;f.contentWindow.postMessage({type:'director-storyboard-layout',width:f.clientWidth},new URL(f.dataset.src||f.src).origin);}
window.addEventListener('message',e=>{const f=document.querySelector('#storyboard-workbench');if(f&&e.source===f.contentWindow&&e.origin===new URL(f.dataset.src||f.src).origin&&e.data?.type==='director-storyboard-ready'){f.dataset.ready='1';storyboardLayoutObserver?.disconnect();storyboardLayoutObserver=new ResizeObserver(syncStoryboardViewport);storyboardLayoutObserver.observe(f);syncStoryboardViewport();}});
window.addEventListener('resize',syncStoryboardViewport);
