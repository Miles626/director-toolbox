import { access } from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";

export async function resolveCodexBinary(override, {
  candidates = [
    "/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex",
    "/Applications/Codex.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex",
    "/Applications/ChatGPT.app/Contents/Resources/codex",
    "/Applications/Codex.app/Contents/Resources/codex",
  ],
  searchPath = process.env.PATH || "",
} = {}) {
  // An explicit override is authoritative: never silently run another binary.
  const paths = override ? [override] : [...candidates, ...searchPath.split(path.delimiter).filter(Boolean).map(dir => path.join(dir, "codex"))];
  for (const binary of paths) {
    try { await access(binary, constants.X_OK); return binary; } catch { /* Try the next installed location. */ }
  }
  throw new Error(override ? `Codex 可执行文件不存在或不可运行：${override}` : "未找到 Codex 可执行文件，请检查桌面应用安装或指定工作台的 CODEX_BIN。");
}
