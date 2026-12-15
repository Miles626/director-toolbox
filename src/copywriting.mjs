import {homedir} from "node:os";
import { lstat, readdir, realpath, readFile, stat } from "node:fs/promises";
import path from "node:path";

export const COPY_ROOT = process.env.DIRECTOR_COPY_ROOT || path.join(homedir(), "Documents", "Director Toolbox", "Writing");
export const COPY_SECTIONS = [
  { id: "brief", title: "需求与立项", directory: "0.Inputs", command: "开始立项", description: "整理客户需求、品牌事实与创作目标。" },
  { id: "strategy", title: "策略", directory: "1.Strategy", command: "启动策略", description: "明确受众、核心信息与传播方向。" },
  { id: "creative", title: "创意", directory: "2.Creative", command: "开启创意", description: "在策略基础上发展主题和创意方向。" },
  { id: "copy", title: "写稿", directory: "3.Copy", command: "开始写稿", description: "依据已确认的策略、创意和风格创作文案。" },
  { id: "pitch", title: "比稿", directory: "7.Pitches", command: "比稿", description: "可选阶段：准备比稿 Brief、评估候选稿。" },
  { id: "challenge", title: "甲方挑战", directory: "4.Challenge", command: "甲方挑战", description: "从甲方视角检查逻辑、证据和传播风险。" },
  { id: "final", title: "精修与交付", directory: "5.Final", command: "开始精修", description: "完成精修后，再执行文案交付。" },
  { id: "feedback", title: "反馈与风格", directory: "6.Feedback", command: "查看进度", description: "查看反馈和已确认的风格锚点。" },
  { id: "doctor", title: "已有文案诊改", directory: "8.CopyDoctor", command: "诊断文案", description: "独立诊断、优化或重写已有文案。" },
  { id: "library", title: "文案案例库", directory: "library", command: "收录文案", description: "查看长期积累的案例、结构和语言资产。" }
];
export const COPY_COMMANDS = ["查看进度", "开始立项", "启动策略", "开启创意", "开始写稿", "比稿", "收稿", "甲方挑战", "开始精修", "文案交付", "诊断文案", "优化文案", "重写文案", "收录文案", "校验收录"];
const documents = new Set([".md", ".txt", ".json", ".csv", ".docx", ".pdf"]);
const textDocuments = new Set([".md", ".txt", ".json", ".csv"]);
const rootFiles = new Set(["briefing.md", "README.md", "user-guide.md"]);

function fail(message, statusCode = 400) { throw Object.assign(new Error(message), { statusCode }); }

// A fixed project boundary: neither path traversal nor symlinks may expose
// unrelated files. System scripts and archives are intentionally not browsable.
export async function resolveCopyPath(relative, { root = COPY_ROOT, directory = false } = {}) {
  if (typeof relative !== "string" || relative.includes("\0") || path.isAbsolute(relative)) fail("无效的项目路径");
  const parts = relative.split("/");
  if (parts.some((part) => part === ".." || part.startsWith("."))) fail("禁止访问此项目路径", 403);
  if (relative !== "" && !rootFiles.has(relative) && !COPY_SECTIONS.some((s) => s.directory === parts[0])) fail("该文件不在文案工作台的浏览范围内", 403);
  const base = await realpath(root);
  let current = base;
  for (const part of parts.filter(Boolean)) {
    current = path.join(current, part);
    if ((await lstat(current)).isSymbolicLink()) fail("不支持打开符号链接", 403);
  }
  const resolved = await realpath(current);
  if (resolved !== base && !resolved.startsWith(base + path.sep)) fail("禁止访问项目外文件", 403);
  const info = await stat(resolved);
  if (directory ? !info.isDirectory() : !info.isFile() || !documents.has(path.extname(resolved).toLowerCase())) fail("不支持打开此文件类型");
  return { resolved, info };
}

export async function copyOverview(root = COPY_ROOT) {
  try { await resolveCopyPath("", { root, directory: true }); }
  catch (error) { return { available: false, root, sections: [], commands: COPY_COMMANDS, error: error.code === "ENOENT" ? "未找到文案项目，请检查项目位置。" : "文案项目暂时无法读取，请检查磁盘或目录权限。" }; }
  return { available: true, root, sections: COPY_SECTIONS, commands: COPY_COMMANDS };
}

export async function copyFiles(sectionId, root = COPY_ROOT) {
  const section = COPY_SECTIONS.find((s) => s.id === sectionId);
  if (!section) fail("未知的创作阶段");
  const files = [];
  let directories = 0;
  let limited = false;
  async function walk(relative, depth = 0) {
    if (++directories > 200 || depth > 5 || files.length >= 1500) { limited = true; return; }
    let resolved;
    try { ({ resolved } = await resolveCopyPath(relative, { root, directory: true })); }
    catch (error) { if (error.code === "ENOENT") return; throw error; }
    const entries = await readdir(resolved, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
    for (const entry of entries) {
      if (entry.name.startsWith(".") || entry.isSymbolicLink()) continue;
      if (files.length >= 1500) { limited = true; break; }
      const name = `${relative}/${entry.name}`;
      if (entry.isDirectory()) await walk(name, depth + 1);
      else if (entry.isFile() && documents.has(path.extname(entry.name).toLowerCase())) {
        const info = await stat(path.join(resolved, entry.name));
        files.push({ path: name, name: entry.name, size: info.size, modifiedAt: info.mtime.toISOString() });
      }
    }
  }
  await walk(section.directory);
  if (sectionId === "brief") {
    try {
      const { info } = await resolveCopyPath("briefing.md", { root });
      files.push({ path: "briefing.md", name: "briefing.md", size: info.size, modifiedAt: info.mtime.toISOString() });
    } catch (error) { if (error.code !== "ENOENT") throw error; }
  }
  files.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt) || a.path.localeCompare(b.path, "zh-CN", { numeric: true }));
  return { files, limited };
}

export async function copyDocument(relative, root = COPY_ROOT) {
  const { resolved, info } = await resolveCopyPath(relative, { root });
  const previewable = textDocuments.has(path.extname(relative).toLowerCase()) && info.size <= 512 * 1024;
  return { path: relative, name: path.basename(relative), size: info.size, previewable,
    text: previewable ? await readFile(resolved, "utf8") : "此文件请点击“打开原文件”，使用本机应用查看。" };
}

export function copyPrompt(command, brief = "", root = COPY_ROOT) {
  if (!COPY_COMMANDS.includes(command)) fail("未知的创作指令");
  if (typeof brief !== "string" || brief.length > 30000) fail("补充要求请控制在 30000 字以内");
  return `请在以下项目中继续工作：\n${root}\n\n本次指令：${command}\n\n先按项目 AGENTS.md 和对应 Skill 检查当前阶段与前置条件，再执行本次指令。保留历史版本；不要编造缺失事实。\n${brief.trim() ? `\n我的补充要求：\n${brief.trim()}\n` : ""}`;
}
