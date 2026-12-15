// Standalone subtitle pages share the backend's package.json release metadata.
for(const node of document.querySelectorAll('[data-app-version]')){
 fetch('/api/version',{cache:'no-store'}).then(r=>{if(!r.ok)throw Error('版本读取失败');return r.json();}).then(p=>{node.textContent=`导演工具箱 v${p.version} · 构建 ${p.build}`;}).catch(()=>{node.textContent='版本暂不可读';});
}
