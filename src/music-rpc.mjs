import { spawn } from "node:child_process";
import { DesktopGate, cli, restrictedEnv } from "./desktop-gate.mjs";

export function readOnlyConfig() { return { sandbox:"read-only" }; }

export class CodexRPC {
  constructor({cwd = process.cwd()} = {}) {
    this.cwd = cwd; this.pending = new Map(); this.listeners = new Set(); this.nextId = 1; this.child = null; this.starting = null;
  }
  async start() {
    if (this.starting) return this.starting;
    if (this.child) {this.gate.check(); return;}
    this.starting = (async () => {
      this.gate = new DesktopGate(); this.gate.check(); this.binary=cli;
      const child = spawn(this.binary, ["app-server", "--listen", "stdio://"], { cwd: this.cwd, env: restrictedEnv(), stdio: ["pipe", "pipe", "pipe"] });
      this.child = child;
      let buffer = "";
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk) => {
        buffer += chunk;
        let index;
        while ((index = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, index); buffer = buffer.slice(index + 1);
          try { this.receive(JSON.parse(line)); } catch { /* Non-protocol log line. */ }
        }
      });
      child.stderr.on("data", () => {}); // Never expose auth/session logs to browsers.
      const disconnected = () => {
        if (this.child !== child) return;
        this.child = null;
        for (const pending of this.pending.values()) { clearTimeout(pending.timer); pending.reject(new Error("Codex 连接已断开，请重新连接")); }
        this.pending.clear();
        for (const listener of this.listeners) listener("disconnected", {});
      };
      child.on("error", disconnected); child.on("exit", disconnected);
      this.gate.watch(child);
      await this.call("initialize", { clientInfo: { name: "director_music", title: "导演工具箱 · 配乐项目", version: "0.9.0" }, capabilities: { experimentalApi: true } });
      this.gate.check();
      child.stdin.write(JSON.stringify({ method: "initialized", params: {} }) + "\n");
    })();
    try { await this.starting; } catch (error) { this.stop(); throw error; } finally { this.starting = null; }
  }
  receive(message) {
    if (message.id !== undefined && ("result" in message || "error" in message)) {
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id); clearTimeout(pending.timer);
      return message.error ? pending.reject(new Error(message.error.message || "Codex 请求失败")) : pending.resolve(message.result);
    }
    if (message.id !== undefined) {
      // Read-only candidate generation never auto-approves tools or permissions.
      this.child?.stdin.write(JSON.stringify({ id: message.id, error: { code: -32601, message: "此客户端仅支持配乐文字讨论，请在回复中向用户说明所需操作。" } }) + "\n");
      return;
    }
    for (const listener of this.listeners) listener(message.method, message.params || {});
  }
  async call(method, params = {}) {
    this.gate.check();
    if(method==="turn/start"){
      const account=await this.call("account/read",{refreshToken:false});
      if(account.account?.type!=="chatgpt")throw Error("请使用 ChatGPT 账号登录，工作台不使用 API 密钥");
      this.gate.check();
    }
    return new Promise((resolve, reject) => {
      if (!this.child?.stdin?.writable) return reject(new Error("Codex 尚未连接"));
      const id = this.nextId++;
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`${method} 连接超时，请重试`)); }, 25000);
      this.pending.set(id, { resolve, reject, timer });
      this.child.stdin.write(JSON.stringify({ id, method, params }) + "\n", (error) => {
        if (error) { clearTimeout(timer); this.pending.delete(id); reject(error); }
      });
    });
  }
  stop() { this.gate?.close(); }
}
