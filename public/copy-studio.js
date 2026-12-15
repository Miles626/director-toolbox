export function paragraphDiff(before, after) {
  const a = before.split(/\n\s*\n/), b = after.split(/\n\s*\n/);
  if (a.length * b.length > 100000) return [...a.map(text => ({ type: "removed", text })), ...b.map(text => ({ type: "added", text }))];
  const dp = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  let i = 0, j = 0; const rows = [];
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { rows.push({ type: "same", text: a[i++] }); j++; }
    else if (i < a.length && (j === b.length || dp[i + 1][j] >= dp[i][j + 1])) rows.push({ type: "removed", text: a[i++] });
    else rows.push({ type: "added", text: b[j++] });
  }
  return rows;
}

export function createCopyWorkbench({ api, render, escapeHtml: e }) {
  const s = { projects: [], stages: [], project: null, detail: null, stage: "brief", mode: "read", selected: 0, compare: 0, editor: "", input: "", note: "", dirty: false, saved: "", busy: false, error: "", modal: null, threads: [], search: "", cursor: null, messages: [], status: null, files: [], file: null, candidate: null, chat: true, name: "", brand: "", brief: "", history: [] };
  const base = "/api/copy-studio";
  let timer, poll, saveChain = Promise.resolve(), composing = false;
  const route = (action, id = s.project?.id) => `${base}/projects/${id}/${action}`;
  const post = (url, body = {}) => api(url, { method: "POST", body: JSON.stringify(body) });
  const storage = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} }, remove(k) { try { localStorage.removeItem(k); } catch {} } };
  const key = () => `copy-draft:${s.project?.id}:${s.stage}`;
  const version = () => s.detail?.versions.find(v => v.number === s.selected);
  const currentText = () => s.selected ? version()?.content || "" : s.editor;
  const running = () => s.messages.some(m => ["starting", "running", "stopping"].includes(m.status));
  function statusLabel() { const n = document.querySelector("#cw-save-status"); if (n) n.textContent = s.saved; }
  function backup() { storage.set(key(), JSON.stringify({ text: s.editor, baseVersion: s.detail?.draft.baseVersion, revision: s.detail?.draft.revision })); }
  async function flush() {
    clearTimeout(timer);
    saveChain = saveChain.catch(() => {}).then(async () => {
      if (!s.dirty || !s.detail || composing) return;
      const value = s.editor, draftKey = key();
      s.saved = "正在保存草稿…"; statusLabel();
      try {
        const draft = await post(route("draft"), { stage: s.stage, content: value, revision: s.detail.draft.revision, baseVersion: s.detail.draft.baseVersion });
        s.detail.draft = draft; s.dirty = s.editor !== value;
        s.saved = s.dirty ? "还有输入待保存" : "草稿已保存到本机";
        if (!s.dirty) storage.remove(draftKey); else backup(); statusLabel();
      } catch (error) { s.saved = `未保存：${error.message}`; statusLabel(); backup(); throw error; }
    });
    return saveChain;
  }
  async function task(fn) {
    if (s.busy) return;
    s.busy = true; s.error = ""; render();
    try { await fn(); } catch (error) { s.error = error.message; }
    finally {
      s.busy = false; render();
      if (s.modal && !document.activeElement?.closest(".cw-modal")) document.querySelector(".cw-modal input, .cw-modal button")?.focus();
    }
  }
  async function refreshMessages() { if (s.project) s.messages = (await api(route("messages"))).messages; }
  async function open(id, stage = "brief") {
    await flush();
    const detail = await api(`${route("stage", id)}?stage=${stage}`);
    s.project = detail.project; s.detail = detail; s.stage = stage; s.editor = detail.draft.content; s.dirty = false;
    s.saved = detail.draft.savedAt ? "草稿已保存到本机" : "历史版本均保留";
    try {
      const draft = JSON.parse(storage.get(key()) || "null");
      if (draft && draft.text !== s.editor) {
        s.editor = draft.text; s.dirty = true; s.detail.draft.baseVersion = draft.baseVersion; s.detail.draft.revision = draft.revision;
        s.saved = "已恢复本窗口未保存草稿";
      }
    } catch {}
    const workingDraft = s.dirty || s.editor !== (detail.versions.at(-1)?.content || "");
    s.selected = workingDraft ? 0 : detail.latest; s.compare = Math.max(1, detail.latest - 1); s.candidate = null; s.mode = workingDraft ? "edit" : "read";
    s.input = storage.get(`copy-input:${id}:${stage}`) || ""; s.modal = null; s.history = []; s.restored = null;
    storage.set("copy-project", id); await refreshMessages(); startPolling();
  }
  async function load() {
    await task(async () => {
      const result = await api(`${base}/projects`); s.projects = result.projects; s.stages = result.stages;
      const id = s.project?.id || storage.get("copy-project");
      if (s.projects.some(p => p.id === id)) await open(id, s.stage);
    });
  }
  function prose(text) {
    return text.split(/\n\s*\n/).map(block => {
      const heading = /^(#{1,4})\s+(.+)$/.exec(block);
      return heading ? `<h3>${e(heading[2])}</h3>` : `<p>${e(block).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/\n/g, "<br>")}</p>`;
    }).join("");
  }
  function btn(action, label, extra = "", primary = false) { return `<button class="button ${primary ? "primary" : ""}" data-action="copy-${action}" ${s.busy ? "disabled" : ""} ${extra}>${label}</button>`; }
  function welcome() {
    return `<div class="cw-welcome"><div class="eyebrow">A PLACE FOR EVERY DRAFT</div><h1>从一个影片项目开始</h1><p>需求、讨论和每一版文案，放在同一个地方。<br>新建项目不会清空旧工作台；历史稿始终保留。</p><div class="cw-actions">${btn("new", "+ 新建影片项目", "", true)}${btn("examples", "体验三个样例")}${btn("source", "查看原工作台文稿")}</div><div class="cw-onboarding"><span><b>01</b> 填写项目名称与需求</span><span><b>02</b> 连接现有 Codex 对话</span><span><b>03</b> 讨论 → 对比 → 保存新版本</span></div><h2>我的影片项目</h2><div class="cw-project-grid">${s.projects.map(p => `<button data-action="copy-project" data-id="${p.id}" class="cw-project-card"><span>${p.demo ? "虚构演示 · 可自由试用" : "独立影片项目"}</span><strong>${e(p.name)}</strong><small>${e(p.brand || "待补充品牌")}</small><span>打开项目 →</span></button>`).join("") || `<p class="cw-muted">还没有项目。可以先用样例体验 V1 / V2 / V3 的切换。</p>`}</div></div>`;
  }
  function page() {
    const p = s.project, d = s.detail;
    return `<div class="copy-studio ${s.chat ? "" : "cw-chat-hidden"}">${s.busy ? '<div class="cw-busy" role="status">正在处理，请稍候…</div>' : ''}${s.error ? `<div class="cw-error" role="alert">${e(s.error)} ${btn("dismiss", "知道了")}</div>` : ""}${!p || !d ? welcome() : `<header class="cw-projectbar"><div><span class="eyebrow">${p.demo ? "虚构演示项目" : "COPYWRITING STUDIO"}</span><h1>${e(p.name)}</h1></div><div class="cw-actions">${btn("projects", "切换项目")}${btn("new", "+ 新建")}${btn("connect", p.thread ? "已连接 · 管理对话" : "连接 Codex 对话", "", !p.thread)}${btn("toggle-chat", s.chat ? "收起对话" : "展开对话")}</div></header>
      <div class="cw-layout"><aside class="cw-navigation"><div class="cw-nav-title">创作阶段</div><nav aria-label="创作阶段">${s.stages.map((stage, i) => `<button class="cw-stage ${stage.id === s.stage ? "active" : ""}" data-action="copy-stage" data-stage="${stage.id}" aria-current="${stage.id === s.stage ? "step" : "false"}"><span>${String(i + 1).padStart(2, "0")}</span>${e(stage.title)}</button>`).join("")}</nav><div class="cw-nav-bottom">${btn("source", "导入原工作台文稿")}${btn("open-folder", "打开项目文件夹")}<p>保存不等于阶段审核通过。<br>旧工作台与历史稿不被覆盖。</p></div></aside>
      <main class="cw-manuscript"><header class="cw-doc-heading"><div><span class="cw-muted">${e(s.stages.find(x => x.id === s.stage)?.title)}</span><h2>${s.selected ? `V${s.selected} ${s.selected === d.latest ? "· 最新保存版" : "· 历史版本"}` : "工作草稿"}</h2></div><div class="cw-actions">${btn("read", "阅读", `aria-pressed="${s.mode === "read"}"`)}${btn("edit", "编辑草稿", `aria-pressed="${s.mode === "edit"}"`)}${btn("diff", "版本对比", `aria-pressed="${s.mode === "diff"}"`)}</div></header>
      <nav class="cw-version-tabs" aria-label="文稿版本"><button data-action="copy-version" data-number="0" class="${!s.selected ? "active" : ""}">工作草稿</button>${d.versions.map(v => `<button data-action="copy-version" data-number="${v.number}" class="${s.selected === v.number ? "active" : ""}" title="${e(v.note)}">V${v.number}${v.number === d.latest ? " · 最新" : ""}</button>`).join("")}</nav>
      ${s.candidate ? `<div class="cw-candidate-notice"><strong>AI 建议尚未写入正文</strong><span>${e(s.candidate.note || "")}</span>${btn("adopt", `采纳并保存 V${d.latest + 1}`, "", true)}${btn("close-candidate", "暂不采纳")}</div>` : ""}<div class="cw-doc-body" data-copy-scroll="document">${documentPanel()}</div><footer class="cw-doc-footer"><span id="cw-save-status" role="status">${e(s.saved)}</span><span>${currentText().length.toLocaleString()} 字</span>${s.selected ? btn("restore", `将 V${s.selected} 载入草稿`) : `<input id="cw-note" placeholder="修改说明（可选）" aria-label="修改说明" maxlength="1000" value="${e(s.note)}">${btn("save", `保存为 V${d.latest + 1}`, "", true)}`}</footer></main>
      <aside class="cw-chat"><header><h2>创作对话</h2><span class="cw-muted">${e(p.thread?.title || "还未连接 Codex")}</span>${p.thread ? btn("history", "查看已有对话记录") : ""}</header><div class="cw-messages" id="cw-messages" data-copy-scroll="messages">${messagesPanel()}</div><div class="cw-chat-input"><label for="cw-request">你的要求 / 客户反馈</label><textarea id="cw-request" rows="5" maxlength="30000" placeholder="例如：第二段太空泛，用一个具体动作表现可靠，保留现在的结尾。">${e(s.input)}</textarea><div class="cw-actions">${btn("send", "发送给 Codex", `${!p.thread || running() ? "disabled" : ""} id="cw-send"`, true)}${btn("stop", "停止生成", `${!running() ? "hidden" : ""} id="cw-stop"`)}</div><p>⌘ Enter 发送 · 回车换行<br>发送当前项目上下文与草稿。建议经你确认才保存。</p></div></aside></div>`}${modalPanel()}</div>`;
  }
  function documentPanel() {
    if (s.candidate) return diffPanel(s.candidate.content, s.candidate.candidate || "", "发送时的草稿", "AI 建议稿");
    if (s.mode === "diff") {
      const previous = s.detail.versions.find(v => v.number === s.compare);
      return `<div class="cw-diff-toolbar"><label for="cw-compare">与哪版比较</label><select id="cw-compare">${s.detail.versions.map(v => `<option value="${v.number}" ${v.number === s.compare ? "selected" : ""}>V${v.number} · ${e(v.note)}</option>`).join("")}</select></div>${diffPanel(previous?.content || "", currentText(), previous ? `V${previous.number}` : "空白稿", s.selected ? `V${s.selected}` : "工作草稿")}`;
    }
    if (s.mode === "edit") return `<textarea id="cw-editor" class="cw-editor" aria-label="当前工作草稿" maxlength="100000" ${s.busy ? "readonly" : ""} placeholder="在这里写文稿，或者在右侧与 Codex 讨论。草稿自动保存；下方按钮生成正式版本。">${e(s.editor)}</textarea>`;
    const v = version();
    return `<article class="cw-reading">${v ? `<div class="cw-version-meta">${e(new Date(v.createdAt).toLocaleString("zh-CN"))}<br>${e(v.note)}${v.restoredFrom ? ` · 恢复自 V${v.restoredFrom}` : ""}</div>` : ""}${currentText() ? prose(currentText()) : `<div class="cw-empty"><h2>这一阶段，还没有文稿</h2><p>点击“编辑草稿”开始输入，或先连接右侧 Codex 对话。</p><p>也可以从原工作台导入已有稿件，原文件保持不变。</p></div>`}</article>`;
  }
  function diffPanel(before, after, a, b) {
    return `<div class="cw-diff-legend"><span>${e(a)} → ${e(b)}</span><span>− 原段落　＋ 新增 / 改写段落</span></div><div class="cw-diff">${paragraphDiff(before, after).map(r => `<div class="cw-diff-row ${r.type}"><span>${r.type === "added" ? "+" : r.type === "removed" ? "−" : "·"}</span><div>${prose(r.text)}</div></div>`).join("")}</div>`;
  }
  function messagesPanel() {
    const messages = s.messages.filter(m => m.stage === s.stage);
    return `${s.history.length ? `<details><summary>已有 Codex 对话（最近 8 回合）</summary>${s.history.flatMap(t => t.items).map(i => `<div class="cw-message ${i.role === "user" ? "user" : "assistant"}"><strong>${i.role === "user" ? "你" : "Codex"}</strong>${prose(i.text)}</div>`).join("")}</details>` : ""}${messages.map(m => `<div class="cw-message user"><strong>${m.threadId ? "你" : "演示反馈"}</strong>${prose(m.request)}</div><div class="cw-message assistant"><strong>${m.threadId ? "Codex" : "样例说明"}</strong>${m.basis?`<details><summary>本次依据 · ${m.basis.sources.length} 份上游材料</summary><p>当前草稿基于 V${e(String(m.basis.draftBase))} · 已保存材料的审核状态未知</p>${m.basis.sources.map(x=>`<p>${e(x.title)} V${e(String(x.version))} · ${e(x.why)}<br><small>${e(x.file)}</small></p>`).join('')}<small>会话模型 ${e(m.basis.sessionModel)} · 回合回报 ${e(m.basis.turnModel)}<br>沿用绑定对话，历史消息仍可能影响回复。</small></details>`:""}${m.reply ? prose(m.reply) : `<p role="status">${m.status === "starting" ? "正在连接…" : m.status === "stopping" ? "正在停止…" : ["failed", "interrupted"].includes(m.status) ? "本次生成未完成" : `正在创作${m.received ? ` · 已收到 ${m.received} 字符` : "…"}`}</p>`}${m.error ? `<p class="cw-error-text">${e(m.error)}</p>` : ""}${m.candidate ? btn("candidate", "查看建议稿与差异", `data-id="${m.id}"`) : ""}</div>`).join("") || `<div class="cw-empty"><h3>一边讨论，一边看稿</h3><p>提要求、补充事实、讨论方向。AI 建议不会覆盖任何版本。</p>${s.project?.thread ? "" : btn("connect", "选择 Codex 对话", "", true)}</div>`}`;
  }
  function modalPanel() {
    if (!s.modal) return "";
    let title, body;
    if (s.modal === "new") {
      title = "新建影片项目";
      body = `<p class="cw-muted">创建独立目录，不清空旧项目。品牌与详细需求可稍后在对话中补充。</p><label for="cw-name">项目名称 *</label><input id="cw-name" maxlength="100" placeholder="例如：远行重卡 2026 品牌片" value="${e(s.name)}"><label for="cw-brand">品牌名称</label><input id="cw-brand" maxlength="100" value="${e(s.brand)}"><label for="cw-brief">现有需求 / Brief（直接粘贴）</label><textarea id="cw-brief" rows="7" maxlength="30000">${e(s.brief)}</textarea><p class="cw-muted">原样保存为需求 V1。缺失资料保持待补充，不自动编造。</p>${btn("create", "初始化并进入项目", "", true)}`;
    } else if (s.modal === "connect") {
      title = "连接 Codex 创作对话";
      body = `<p>选择原文案工作台里的对话，再点“绑定这条对话”。只建立连接，不立即发送消息。</p><p class="cw-muted">${s.status?.authenticated ? "已检测到 Codex 登录，使用账号现有额度。" : e(s.status?.error || "尚未登录；请登录后刷新状态。")}</p><div class="cw-actions">${btn("refresh-threads", "刷新列表")}${!s.status?.authenticated ? btn("login", "登录 Codex") : ""}${!s.project.thread ? btn("new-thread", "为本影片新建独立对话") : btn("unbind", "解除当前绑定")}</div>${s.loginUrl ? `<p><a href="${e(s.loginUrl)}" target="_blank" rel="noopener noreferrer">在浏览器完成 Codex 登录</a>，然后刷新列表。</p>` : ""}<label for="cw-search">按 Codex 对话标题查找</label><div class="cw-actions"><input id="cw-search" value="${e(s.search)}" placeholder="输入在 Codex 中看到的对话名称">${btn("search-threads", "查找")}</div><p class="cw-muted">范围：原宣传片文案工作台 + 当前影片目录。不显示其他项目或 ChatGPT 网页聊天。</p><div class="cw-thread-list">${s.threads.map(t => `<article class="cw-thread"><h3>${e(t.title)}</h3><p>${e(t.preview)}</p><small>${e(t.cwd)}<br>${e(t.updatedAt ? new Date(t.updatedAt * 1000).toLocaleString("zh-CN") : "")}</small><div>${btn("bind", s.project.thread?.id === t.id ? "当前已绑定" : "绑定这条对话", `data-id="${e(t.id)}" ${t.disabledReason || s.project.thread?.id === t.id ? "disabled" : ""}`)}${t.disabledReason ? `<span class="cw-muted">${e(t.disabledReason)}</span>` : ""}</div></article>`).join("") || `<p class="cw-empty">没有找到可选对话。可清空标题搜索，或为本影片新建一条。</p>`}</div>${s.cursor ? btn("more-threads", "加载更多") : ""}<p class="cw-muted">沿用对话上下文。App 发起的回合使用只读权限，保存由你确认；请勿在两个窗口同时向该对话发消息。</p>`;
    } else {
      title = "原工作台文稿 · 只读浏览";
      body = `<p class="cw-muted">${s.project ? `可导入为当前“${e(s.stages.find(x => x.id === s.stage)?.title)}”阶段的新版本，原文件不改变。` : "请先新建影片项目，再导入需要继续创作的文稿。"}</p><label for="cw-source-stage">原稿所在阶段</label><select id="cw-source-stage">${s.stages.map(x => `<option value="${x.id}" ${x.id === (s.sourceStage || s.stage) ? "selected" : ""}>${e(x.title)}</option>`).join("")}</select><div class="cw-source-layout"><div class="cw-source-list">${s.files.map(f => `<button data-action="copy-source-file" data-path="${e(f.path)}" class="cw-file ${s.file?.path === f.path ? "active" : ""}">${e(f.name)}</button>`).join("") || "没有文稿"}</div><article class="cw-source-preview">${s.file ? `<h3>${e(s.file.name)}</h3>${s.project && s.file.previewable ? btn("import", `导入为 V${s.detail.latest + 1}`, "", true) : ""}${prose(s.file.text)}` : "点击左侧文件预览"}</article></div>`;
    }
    return `<div class="cw-modal-shade"><section class="cw-modal" role="dialog" aria-modal="true" aria-labelledby="cw-modal-title"><header><h2 id="cw-modal-title">${title}</h2>${btn("close", "关闭", 'aria-label="关闭对话框"')}</header>${s.error ? `<p role="alert" class="cw-error-text">${e(s.error)}</p>` : ""}<div class="cw-modal-body" data-copy-scroll="modal">${body}</div></section></div>`;
  }
  function startPolling() {
    clearInterval(poll);
    poll = setInterval(async () => {
      if (!document.querySelector(".copy-studio") || !s.project || !running() || s.busy) return;
      try {
        await refreshMessages();
        const box = document.querySelector("#cw-messages");
        if (box) { const bottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80, top = box.scrollTop; box.innerHTML = messagesPanel(); box.scrollTop = bottom ? box.scrollHeight : top; }
        const send = document.querySelector("#cw-send"), stop = document.querySelector("#cw-stop");
        if (send) send.disabled = running() || !s.project.thread; if (stop) stop.hidden = !running();
      } catch (error) { const box = document.querySelector("#cw-messages"); if (box && !box.querySelector(".cw-poll-error")) box.insertAdjacentHTML("beforeend", `<p class="cw-poll-error" role="alert">${e(error.message)}；正在重试连接。</p>`); }
    }, 1500);
  }
  async function threads(more = false) {
    s.status = await api(`${base}/codex/status`);
    if (!s.status.available) { s.threads = []; return; }
    const result = await api(`${route("threads")}?search=${encodeURIComponent(s.search)}${more && s.cursor ? `&cursor=${encodeURIComponent(s.cursor)}` : ""}`);
    s.threads = more ? [...s.threads, ...result.threads] : result.threads; s.cursor = result.nextCursor;
  }
  async function saveVersion(content, note, extra = {}) {
    await flush();
    const saved = await post(route("version"), { stage: s.stage, content, note, baseVersion: s.detail.latest, ...extra });
    s.detail.versions.push(saved); s.detail.latest = saved.number;
    s.editor = saved.content; s.detail.draft.baseVersion = saved.number; s.dirty = true;
    backup(); await flush(); s.selected = saved.number; s.compare = Math.max(1, saved.number - 1); s.mode = "read"; s.note = ""; s.restored = null; s.candidate = null;
    s.saved = `V${saved.number} 已保存，旧版本保留`;
  }
  async function action(node) {
    const a = node.dataset.action.slice(5);
    return task(async () => {
      if (a === "dismiss") return;
      if (a === "new") { s.modal = "new"; return; }
      if (a === "close") { s.modal = null; return; }
      if (a === "projects") { await flush(); s.project = null; s.detail = null; s.projects = (await api(`${base}/projects`)).projects; return; }
      if (a === "create") { await flush(); const p = await post(`${base}/projects`, { name: s.name, brand: s.brand, brief: s.brief }); s.projects.unshift(p); s.name = s.brand = s.brief = ""; await open(p.id); return; }
      if (a === "examples") { await flush(); const result = await post(`${base}/examples`); s.projects = (await api(`${base}/projects`)).projects; await open(result.projects[0].id, "copy"); return; }
      if (a === "project") return open(node.dataset.id);
      if (a === "stage") return open(s.project.id, node.dataset.stage);
      if (a === "toggle-chat") { s.chat = !s.chat; return; }
      if (a === "version") { await flush(); s.selected = Number(node.dataset.number); s.mode = "read"; s.candidate = null; return; }
      if (a === "read" || a === "diff") { s.mode = a; return; }
      if (a === "edit") { s.selected = 0; s.mode = "edit"; s.candidate = null; return; }
      if (a === "restore") {
        await flush(); const v = version();
        const different = s.editor.trim() && s.editor !== (s.detail.versions.at(-1)?.content || "") && s.editor !== v.content;
        if (different && !window.confirm("当前有不同的工作草稿。先把草稿另存一个版本，再载入历史稿，是否继续？")) return;
        if (different) await saveVersion(s.editor, "载入历史稿前保留工作草稿");
        s.editor = v.content; s.selected = 0; s.mode = "edit"; s.restored = v.number; s.note = `恢复自 V${v.number}`; s.detail.draft.baseVersion = s.detail.latest; s.dirty = true; backup(); await flush(); return;
      }
      if (a === "save") return saveVersion(s.editor, s.note || "手动修改", { baseVersion: s.detail.draft.baseVersion, restoredFrom: s.restored || null });
      if (a === "connect") { s.modal = "connect"; await flush(); await threads(); return; }
      if (["refresh-threads", "search-threads", "more-threads"].includes(a)) return threads(a === "more-threads");
      if (a === "login") { const result = await post(`${base}/codex/login`); if (new URL(result.authUrl).protocol !== "https:") throw new Error("登录链接无效"); s.loginUrl = result.authUrl; return; }
      if (a === "bind") {
        const chosen = s.threads.find(t => t.id === node.dataset.id);
        if (!chosen || !window.confirm(`将“${s.project.name}”连接到“${chosen.title}”？\n会沿用历史上下文。请确认是同一影片，不会立即发送消息。`)) return;
        s.project = await post(route("binding"), { threadId: chosen.id }); s.modal = null; return;
      }
      if (a === "new-thread") { s.project = await post(route("new-thread")); s.modal = null; return; }
      if (a === "unbind") { s.project = await post(route("binding"), { threadId: null }); await threads(); return; }
      if (a === "history") { s.history = (await api(route("history"))).turns; return; }
      if (a === "send") { await flush(); const sent = s.input; await post(route("send"), { stage: s.stage, request: sent, content: s.editor, baseVersion: s.detail.draft.baseVersion }); if (s.input === sent) { s.input = ""; storage.remove(`copy-input:${s.project.id}:${s.stage}`); } await refreshMessages(); return; }
      if (a === "stop") { await post(route("stop")); await refreshMessages(); return; }
      if (a === "candidate") { s.candidate = s.messages.find(m => m.id === node.dataset.id); return; }
      if (a === "close-candidate") { s.candidate = null; return; }
      if (a === "adopt") {
        const c = s.candidate;
        if (c.baseVersion !== s.detail.latest || c.content !== s.editor) throw new Error("生成后文稿已变化，不能直接覆盖。请复制建议内容到草稿中合并，再另存新版本。");
        return saveVersion(c.candidate, c.note || "采纳 AI 建议", { source: "codex", baseVersion: c.baseVersion });
      }
      if (a === "open-folder") return post(route("open"));
      if (a === "source") { s.modal = "source"; s.sourceStage = s.stage; s.file = null; s.files = (await api(`/api/copywriting/files?section=${s.sourceStage}`)).files; return; }
      if (a === "source-file") { s.file = await api(`/api/copywriting/document?path=${encodeURIComponent(node.dataset.path)}`); return; }
      if (a === "import") {
        if (!window.confirm("将原文稿复制到当前阶段并保存新版本？原文件不会修改。")) return;
        if (s.editor.trim() && s.editor !== (s.detail.versions.at(-1)?.content || "")) await saveVersion(s.editor, "导入原稿前保留工作草稿");
        await saveVersion(s.file.text, `导入原稿：${s.file.path}（原文件未改动）`, { source: "import" }); s.modal = null;
      }
    });
  }
  function input(event) {
    const id = event.target.id, value = event.target.value;
    if (id === "cw-editor" && event.type === "input") { s.editor = value; s.dirty = true; s.saved = "草稿待保存…"; backup(); statusLabel(); const count = document.querySelector(".cw-doc-footer > span:nth-child(2)"); if (count) count.textContent = `${value.length.toLocaleString()} 字`; clearTimeout(timer); if (!event.isComposing && !composing) timer = setTimeout(() => flush().catch(() => {}), 800); }
    if (id === "cw-request") { s.input = value; storage.set(`copy-input:${s.project?.id}:${s.stage}`, value); }
    for (const [field, name] of Object.entries({ "cw-note": "note", "cw-name": "name", "cw-brand": "brand", "cw-brief": "brief", "cw-search": "search" })) if (field === id) s[name] = value;
    if (id === "cw-compare" && event.type === "change") { s.compare = Number(value); render(); }
    if (id === "cw-source-stage" && event.type === "change") task(async () => { s.sourceStage = value; s.file = null; s.files = (await api(`/api/copywriting/files?section=${value}`)).files; });
  }
  document.addEventListener("compositionstart", event => { if (event.target.id?.startsWith("cw-")) composing = true; });
  document.addEventListener("compositionend", event => { if (event.target.id?.startsWith("cw-")) { composing = false; if (event.target.id === "cw-editor") input({ target: event.target, type: "input" }); } });
  document.addEventListener("keydown", event => {
    if (!document.querySelector(".copy-studio")) return;
    if (event.key === "Enter" && event.metaKey && event.target.id === "cw-request" && !event.isComposing && !composing) { event.preventDefault(); if (!running()) action({ dataset: { action: "copy-send" } }); }
    if (event.key === "Escape" && s.modal && !s.busy) { s.modal = null; render(); }
    if (event.key === "Tab" && s.modal) {
      const nodes = [...document.querySelectorAll(".cw-modal button:not(:disabled), .cw-modal input, .cw-modal textarea, .cw-modal select, .cw-modal a[href]")].filter(n => !n.hidden);
      if (!nodes.length) return;
      if (event.shiftKey && document.activeElement === nodes[0]) { event.preventDefault(); nodes.at(-1).focus(); }
      else if (!event.shiftKey && document.activeElement === nodes.at(-1)) { event.preventDefault(); nodes[0].focus(); }
    }
  });
  window.addEventListener("beforeunload", event => { if (s.dirty) { backup(); event.preventDefault(); event.returnValue = ""; } });
  return { page, load, action, input, prepareExit:async()=>{if(s.busy)throw Error('文案仍有任务，请完成后再退出');await flush();if(s.dirty)throw Error('文案仍有输入未保存');} };
}
