/* Presentation adapter only. No project, model, network or service calls. */
(() => {
  'use strict';
  if (!['127.0.0.1','localhost'].includes(location.hostname) || !['4312','43127','7860','43141','43152','43142','4313'].includes(location.port)) return;
  if (document.querySelector('#skin') || document.querySelector('#director-appearance-style')) return;
  const key='director-ui-skin';
  const style=document.createElement('style');style.id='director-appearance-style';
  style.textContent=`
  .director-skin-control{display:inline-flex;align-items:center;gap:6px;padding:4px 7px;border:1px solid #9994;border-radius:8px;font:12px -apple-system,BlinkMacSystemFont,sans-serif;flex-shrink:0;color:inherit;background:transparent}
  .director-skin-control select{font:inherit!important;min-width:90px!important;width:auto!important;max-width:130px;padding:3px!important;color:inherit;background:transparent;border:0!important}
  .director-skin-toolbar{display:flex;justify-content:flex-end;padding:6px 18px;border-bottom:1px solid #9993;position:relative;z-index:2}
  html[data-toolbox-skin=macos]{color-scheme:light;--bg:#f5f5f7;--sidebar:#ececf1;--panel:#fff;--panel-high:#f0f0f4;--panel-2:#f0f0f4;--line:#dcdce2;--line-strong:#c7c7ce;--text:#1d1d1f;--muted:#6e6e73;--faint:#898990;--accent:#007aff;--accent-dark:#e7f0ff;--accent-soft:#e7f0ff;--accent-rgb:0,122,255;--accent-line:#a7c8ef;--section-alt:#eef0f5;--section-line:#dcdce2;--surface:#fff;--surface-soft:#eef0f5;--field:#fff;--field-strong:#fafafd;--border:#dcdce2;--chrome:#fafafa;--topbar:#f5f5f7;--button-text:#fff;--shadow:0 8px 25px #00000012}
  html[data-theme=dark][data-toolbox-skin=macos]{color-scheme:dark;--bg:#1c1c1e;--sidebar:#242426;--panel:#2c2c2e;--panel-high:#363638;--panel-2:#363638;--line:#454548;--line-strong:#626267;--text:#f5f5f7;--muted:#adadb4;--faint:#909098;--accent:#0a84ff;--accent-dark:#183451;--accent-soft:#183451;--section-alt:#27272b;--section-line:#454548;--field:#262628;--surface:#2c2c2e;--surface-soft:#27272b;--chrome:#242426;--topbar:#1c1c1e;--border:#454548}
  html[data-toolbox-skin=macos] body{font-family:-apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif;background:var(--bg);color:var(--text)}
  html[data-toolbox-skin=macos] :is(.sidebar,.topbar,.settings-card,.stat-card,.tool-card,.copy-files,.copy-reader,.copy-composer,.cw-projectbar,.subtitle-section,.panel){border-color:var(--line);box-shadow:0 1px 4px #00000005}
  html[data-toolbox-skin=macos] :is(button,.button,select,input,textarea){border-radius:8px}
  html[data-toolbox-skin=macos] :is(.button.primary,button.primary){background:var(--accent);border-color:var(--accent);color:white}
  html[data-toolbox-skin=macos] .brand-mark{background:var(--accent);color:white}
  html[data-toolbox-skin=macos] :is(button,input,textarea,select,a):focus-visible{outline:2px solid var(--accent);outline-offset:2px}
  html[data-toolbox-skin=macos] .gradio-container{--body-background-fill:#f5f5f7;--background-fill-primary:#fff;--background-fill-secondary:#f0f0f4;--block-background-fill:#fff;--block-border-color:#dcdce2;--input-background-fill:#fff;--input-border-color:#c7c7ce;--body-text-color:#1d1d1f;--block-label-text-color:#6e6e73;--button-primary-background-fill:#007aff;--button-primary-background-fill-hover:#0068df;--button-primary-text-color:#fff;--border-color-primary:#dcdce2;--color-accent:#007aff;--font:-apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif;background:#f5f5f7;color:#1d1d1f}
  `;
  document.head.append(style);
  function apply(v){document.documentElement.dataset.toolboxSkin=v==='macos'?'macos':'original';try{localStorage.setItem(key,document.documentElement.dataset.toolboxSkin);}catch{}}
  try{apply(localStorage.getItem(key));}catch{apply('original');}
  function mount(){
    if(document.querySelector('#director-skin-choice') || document.querySelector('#skin'))return;
    const label=document.createElement('label');label.className='director-skin-control';label.textContent='外观 ';
    const select=document.createElement('select');select.id='director-skin-choice';select.setAttribute('aria-label','工作台皮肤');
    select.innerHTML='<option value="original">现有皮肤</option><option value="macos">macOS 风格</option>';select.value=document.documentElement.dataset.toolboxSkin;
    select.addEventListener('change',()=>apply(select.value));label.append(select);
    // Prefer the action group before its ancestor header in document order.
    const target=document.querySelector('.top-actions')||document.querySelector('#subtitle-navigation')||document.querySelector('.topbar-actions')||document.querySelector('.header-actions')||document.querySelector('.topbar');
    if(!target&&!document.querySelector('.gradio-container'))return;
    if(target)target.prepend(label);else{let bar=document.querySelector('.director-skin-toolbar');if(!bar){bar=document.createElement('div');bar.className='director-skin-toolbar';document.querySelector('.gradio-container').prepend(bar);}bar.append(label);}
  }
  mount();new MutationObserver(mount).observe(document.body,{childList:true,subtree:true});
  window.addEventListener('storage',e=>{if(e.key===key){apply(e.newValue);const el=document.querySelector('#director-skin-choice');if(el)el.value=document.documentElement.dataset.toolboxSkin;}});
})();
