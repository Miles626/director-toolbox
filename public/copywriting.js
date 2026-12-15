export function createCopyWorkbench({ api, render, escapeHtml: e, icons, showToast }) {
  const state = { overview: null, section: "brief", files: [], file: null, loading: false, fileLoading: false, error: "", fileError: "", command: "开始立项", brief: "", prompt: "", generating: false, limited: false };
  let requestId = 0;
  let documentId = 0;
  try { state.brief = sessionStorage.getItem("director-copy-brief") || ""; } catch { /* Optional draft persistence. */ }

  async function load(section = state.section) {
    const id = ++requestId;
    ++documentId;
    state.section = section;
    state.loading = true;
    state.error = "";
    state.fileError = "";
    state.file = null;
    state.fileLoading = false;
    state.files = [];
    render();
    try {
      const overview = await api("/api/copywriting");
      if (id !== requestId) return;
      state.overview = overview;
      if (!overview.available) throw new Error(overview.error);
      const result = await api(`/api/copywriting/files?section=${encodeURIComponent(section)}`);
      if (id !== requestId) return;
      state.files = result.files;
      state.limited = result.limited;
      state.command = overview.sections.find((item) => item.id === section)?.command || "查看进度";
      state.prompt = "";
    } catch (error) { if (id === requestId) state.error = error.message; }
    finally { if (id === requestId) { state.loading = false; render(); } }
  }

  async function preview(path) {
    const id = ++documentId;
    state.file = { path };
    state.fileLoading = true;
    state.fileError = "";
    render();
    try {
      const file = await api(`/api/copywriting/document?path=${encodeURIComponent(path)}`);
      if (id === documentId) state.file = file;
    } catch (error) { if (id === documentId) state.fileError = error.message; }
    finally { if (id === documentId) { state.fileLoading = false; render(); } }
  }

  function page() {
    const overview = state.overview;
    const section = overview?.sections.find((item) => item.id === state.section);
    return `<div class="page-header copy-header"><div><div class="eyebrow">COPYWRITING STUDIO</div><h1>宣传片文案全流程创作工作台</h1><p class="page-description">从需求到交付，沿用你的原项目与历史文稿。</p></div><div class="copy-toolbar"><button class="button" data-action="copy-refresh" ${state.loading ? "disabled" : ""}>${icons.refresh}刷新文稿</button><button class="button" data-action="copy-open-root" ${!overview?.available ? "disabled" : ""}>${icons.folder}项目文件夹</button></div></div>
      ${state.error ? `<div class="copy-notice error-message" role="alert">${e(state.error)}<button class="button small" data-action="copy-refresh">重新连接</button></div>` : ""}
      <div class="copy-notice"><span>${icons.spark}</span><div><strong>文稿在这里看，创作交给 Codex</strong><p>选择阶段、补充要求，点击“准备创作指令”，复制到该项目的 Codex 对话中执行。完成后点“刷新文稿”查看新版本。文件数量仅表示已有文稿，不代表阶段已经通过审核。</p></div><button class="button small" data-action="copy-guide" ${!overview?.available ? "disabled" : ""}>使用说明</button></div>
      <div class="copy-layout" aria-busy="${state.loading}">
        <nav class="copy-stages" aria-label="文案创作阶段">${(overview?.sections || []).map((item, index) => `<button class="copy-stage ${item.id === state.section ? "active" : ""}" aria-current="${item.id === state.section ? "step" : "false"}" data-action="copy-section" data-section="${item.id}"><span>${String(index + 1).padStart(2, "0")}</span><strong>${e(item.title)}</strong>${icons.chevron}</button>`).join("")}</nav>
        <section class="copy-files"><div class="copy-panel-heading"><h2>${e(section?.title || "项目文稿")}</h2><span>${state.loading ? "读取中…" : `${state.files.length} 份文件`}</span></div><p class="copy-description">${e(section?.description || "正在读取本机项目…")}</p><div class="copy-file-list">${state.loading ? `<p class="copy-empty" role="status">正在读取文稿…</p>` : state.files.length ? state.files.map((file) => `<button class="copy-file ${state.file?.path === file.path ? "active" : ""}" data-action="copy-preview" data-path="${e(file.path)}" title="${e(file.path)}"><strong>${e(file.name)}</strong><span>${e(file.path)}</span><time>${e(new Date(file.modifiedAt).toLocaleString("zh-CN"))}</time></button>`).join("") : `<p class="copy-empty">${state.error ? "暂时无法读取文稿。" : "这个阶段还没有文稿。可以在下方准备本阶段的创作指令。"}</p>`}</div>${state.limited ? `<p class="copy-description">文件较多，仅显示部分文稿；完整内容请打开项目文件夹。</p>` : ""}</section>
        <section class="copy-reader"><div class="copy-panel-heading"><h2>${e(state.file?.name || "文稿预览")}</h2>${state.file?.name ? `<button class="button small" data-action="copy-open-file" data-path="${e(state.file.path)}">${icons.external}打开原文件</button>` : ""}</div>${state.fileLoading ? `<p class="copy-empty" role="status">正在读取文稿…</p>` : state.fileError ? `<p class="error-message" role="alert">${e(state.fileError)}</p>` : state.file?.name ? `<pre class="copy-document" tabindex="0" aria-label="文稿内容">${e(state.file.text)}</pre>` : `<div class="copy-reader-empty">${icons.copywriting}<h3>让每一稿都有来处</h3><p>选择左侧文稿查看内容与历史版本。<br>Markdown 与文本可直接预览；Word、PDF 用本机应用打开。</p></div>`}</section>
      </div>
      <section class="copy-composer"><div class="copy-panel-heading"><div><h2>继续创作</h2><p class="copy-description">执行前由 Codex 检查前置阶段与项目规则。</p></div><span>原稿与历史版本保留</span></div><div class="copy-compose-fields"><div><label for="copy-command">本次要做什么</label><select id="copy-command">${(overview?.commands || ["开始立项"]).map((command) => `<option ${command === state.command ? "selected" : ""}>${e(command)}</option>`).join("")}</select></div><div><label for="copy-brief">补充要求或客户反馈</label><textarea id="copy-brief" rows="4" maxlength="30000" placeholder="例如：这次想突出真实人物的经历，整体控制在三分钟。">${e(state.brief)}</textarea></div></div><div class="copy-toolbar"><button class="button primary" data-action="copy-prepare" ${state.generating || !overview?.available ? "disabled" : ""}>${icons.spark}${state.generating ? "正在准备…" : "准备创作指令"}</button><span class="copy-description">补充要求暂存在本窗口，尚未写入项目。</span></div>${state.prompt ? `<div class="copy-prompt"><div class="copy-panel-heading"><h3>复制到该项目的 Codex 对话中</h3><button class="button" data-action="copy-clipboard">复制指令</button></div><textarea id="copy-prompt-text" readonly rows="7" aria-label="已准备的创作指令">${e(state.prompt)}</textarea></div>` : ""}</section>`;
  }

  function input(event) {
    if (event.target.id === "copy-brief") {
      state.brief = event.target.value;
      state.prompt = "";
      try { sessionStorage.setItem("director-copy-brief", state.brief); } catch { /* Draft still lives in memory. */ }
      document.querySelector(".copy-prompt")?.remove();
    }
    if (event.target.id === "copy-command") {
      state.command = event.target.value;
      state.prompt = "";
      document.querySelector(".copy-prompt")?.remove();
    }
  }

  async function action(button) {
    const action = button.dataset.action;
    try {
      if (action === "copy-refresh") return await load();
      if (action === "copy-section") return await load(button.dataset.section);
      if (action === "copy-preview") return await preview(button.dataset.path);
      if (action === "copy-guide") return await preview("user-guide.md");
      if (action === "copy-open-root" || action === "copy-open-file") return await api("/api/copywriting/open", { method: "POST", body: JSON.stringify({ path: action === "copy-open-root" ? "" : button.dataset.path, directory: action === "copy-open-root" }) });
      if (action === "copy-prepare") {
        if (state.generating) return;
        state.generating = true;
        render();
        try {
          const result = await api("/api/copywriting/prompt", { method: "POST", body: JSON.stringify({ command: state.command, brief: state.brief }) });
          state.prompt = result.prompt;
        } finally { state.generating = false; render(); }
        document.querySelector("#copy-prompt-text")?.scrollIntoView({ block: "nearest" });
      }
      if (action === "copy-clipboard") {
        try { await navigator.clipboard.writeText(state.prompt); }
        catch {
          const field = document.querySelector("#copy-prompt-text");
          field?.focus(); field?.select();
          if (!document.execCommand("copy")) throw new Error("请选中下方指令，按 ⌘C 复制。");
        }
        showToast("指令已复制，请粘贴到文案项目的 Codex 对话中");
      }
    } catch (error) { showToast(error.message); }
  }
  return { page, load, action, input };
}
