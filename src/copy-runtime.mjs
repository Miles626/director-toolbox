import {execFile} from 'node:child_process';
import {homedir} from 'node:os';
import {realpath} from 'node:fs/promises';
import path from 'node:path';
import {copyOverview,copyFiles,copyDocument,copyPrompt,resolveCopyPath} from './copywriting.mjs';
import {CopyStudio,fail as copyFail} from './copy-studio.mjs';
import {CopyCodex} from './copy-codex.mjs';
import {readJson,sendJson,errorJson} from './workbench-http.mjs';
export async function createCopyRuntime() {
  const dataRoot = process.env.DIRECTOR_DATA_ROOT || path.join(homedir(),'Library/Application Support/DirectorToolbox');
  const cache = process.env.DIRECTOR_CACHE_ROOT || path.join(dataRoot,'DirectorMediaAssistant/cache');
  // Preserve the old canonical project root, including an existing cache link;
  // an absent media cache on a new Mac is not a prerequisite for copywriting.
  const canonical = await realpath(cache).catch(error => {if(error.code==='ENOENT')return path.resolve(cache);throw error;});
  const copyStudio = new CopyStudio(process.env.DIRECTOR_COPY_DATA || path.resolve(canonical,'..','copywriting-projects'));
  const copyCodex = new CopyCodex(copyStudio);
  const PORT = Number(process.env.DIRECTOR_PUBLIC_PORT || 4312);
  async function handle(request,response,url) {
  if (url.pathname.startsWith("/api/copy-studio")) {
    // These endpoints expose local documents and can start account-backed turns.
    const allowed = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
    if (!allowed.has(request.headers.host) || (request.headers.origin && ![`http://127.0.0.1:${PORT}`, `http://localhost:${PORT}`].includes(request.headers.origin)) || request.headers["sec-fetch-site"] === "cross-site") return errorJson(response, 403, "仅允许从本机工作台访问");
    const endpoint = url.pathname.slice("/api/copy-studio".length);
    const body = request.method === "POST" ? await readJson(request) : {};
    let result;
    if (request.method === "GET" && endpoint === "/projects") result = await copyStudio.list();
    else if (request.method === "POST" && endpoint === "/projects") result = await copyStudio.create({ name: body.name, brand: body.brand, brief: body.brief });
    else if (request.method === "POST" && endpoint === "/examples") result = { projects: await copyStudio.seedExamples() };
    else if (request.method === "GET" && endpoint === "/codex/status") result = await copyCodex.status();
    else if (request.method === "POST" && endpoint === "/codex/login") {
      const login = await copyCodex.login();
      result = { authUrl: login.authUrl, loginId: login.loginId };
    } else {
      const match = /^\/projects\/([a-z0-9-]+)\/(stage|draft|version|threads|binding|new-thread|history|messages|send|stop|open|import)$/.exec(endpoint);
      if (!match) return errorJson(response, 404, "文案接口不存在");
      const [, id, action] = match;
      const stage = url.searchParams.get("stage") || body.stage || "brief";
      if (request.method === "GET" && action === "stage") result = await copyStudio.detail(id, stage);
      else if (request.method === "POST" && action === "draft") result = await copyStudio.saveDraft(id, stage, body);
      else if (request.method === "POST" && action === "version") result = await copyStudio.saveVersion(id, stage, body);
      else if (request.method === "GET" && action === "threads") result = await copyCodex.threads(id, { cursor: url.searchParams.get("cursor"), search: url.searchParams.get("search") || "" });
      else if (request.method === "POST" && action === "binding") result = await copyCodex.bind(id, body.threadId);
      else if (request.method === "POST" && action === "new-thread") result = await copyCodex.createThread(id);
      else if (request.method === "GET" && action === "history") result = await copyCodex.history(id);
      else if (request.method === "GET" && action === "messages") result = await copyCodex.messages(id);
      else if (request.method === "POST" && action === "send") result = await copyCodex.send(id, body);
      else if (request.method === "POST" && action === "stop") result = await copyCodex.stop(id);
      else if (request.method === "POST" && action === "import") {
        const document = await copyDocument(body.path);
        if (!document.previewable || !document.text.trim()) copyFail("该文件不能导入编辑区，请使用原文件预览");
        result = await copyStudio.saveVersion(id, stage, { content: document.text, baseVersion: body.baseVersion, source: "import", note: `从原工作台复制导入：${document.path}（原文件未改动）` });
      } else if (request.method === "POST" && action === "open") {
        const project = await copyStudio.project(id);
        await new Promise((resolve, reject) => execFile("/usr/bin/open", [project.folder], (error) => error ? reject(error) : resolve()));
        result = { ok: true };
      } else return errorJson(response, 405, "不支持此操作");
    }
    return sendJson(response, 200, result);
  }
  if (request.method === "GET" && url.pathname === "/api/copywriting") return sendJson(response, 200, await copyOverview());
  if (request.method === "GET" && url.pathname === "/api/copywriting/files") return sendJson(response, 200, await copyFiles(url.searchParams.get("section")));
  if (request.method === "GET" && url.pathname === "/api/copywriting/document") return sendJson(response, 200, await copyDocument(url.searchParams.get("path")));
  if (request.method === "POST" && url.pathname === "/api/copywriting/prompt") {
    const body = await readJson(request);
    return sendJson(response, 200, { prompt: copyPrompt(body.command, body.brief) });
  }
  if (request.method === "POST" && url.pathname === "/api/copywriting/open") {
    const body = await readJson(request);
    const { resolved } = await resolveCopyPath(body.path ?? "", { directory: body.directory === true });
    await new Promise((resolve, reject) => execFile("/usr/bin/open", [resolved], (error) => error ? reject(error) : resolve()));
    return sendJson(response, 200, { ok: true });
  }
    return errorJson(response,404,'文案接口不存在');
  }
  return {handle,canStop:()=>copyCodex.active.size===0&&copyStudio.locks.size===0,close:()=>copyCodex.close()};
}
