import { mkdir, readFile, readdir, writeFile, rename, realpath } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { COPY_ROOT, COPY_SECTIONS } from "./copywriting.mjs";

export function fail(message, statusCode = 400) { throw Object.assign(new Error(message), { statusCode }); }
const now = () => new Date().toISOString();
const validId = (id) => typeof id === "string" && /^[a-z0-9-]{1,80}$/.test(id);
export const STAGES = COPY_SECTIONS.filter((s) => s.id !== "library");
export function stageInfo(stage) { return STAGES.find((s) => s.id === stage) || fail("未知创作阶段"); }
function text(value, max, name, required = false) {
  if (typeof value !== "string" || value.length > max || (required && !value.trim())) fail(`${name}不能为空或超过 ${max} 字`);
  return value;
}
async function json(file, fallback) {
  try { return JSON.parse(await readFile(file, "utf8")); }
  catch (error) { if (error.code === "ENOENT" && fallback !== undefined) return fallback; throw error; }
}
async function atomic(file, value) {
  const temp = `${file}.${randomUUID()}.tmp`;
  await writeFile(temp, JSON.stringify(value, null, 2), { flag: "wx", mode: 0o600 });
  await rename(temp, file);
}

// Historical versions are write-once files and the source of truth. A crash
// between snapshot creation and any later UI response cannot lose the version.
export class CopyStudio {
  constructor(root, sourceRoot = COPY_ROOT) { this.root = path.resolve(root); this.sourceRoot = sourceRoot; this.locks = new Map(); }
  async lock(key, fn) {
    const previous = this.locks.get(key) || Promise.resolve();
    const work = previous.catch(() => {}).then(fn);
    this.locks.set(key, work);
    try { return await work; } finally { if (this.locks.get(key) === work) this.locks.delete(key); }
  }
  folder(id) { if (!validId(id)) fail("无效项目编号"); return path.join(this.root, id); }
  async project(id) {
    const folder = this.folder(id);
    const base = await realpath(this.root);
    const resolved = await realpath(folder).catch(() => fail("项目不存在", 404));
    if (!resolved.startsWith(base + path.sep)) fail("项目路径越界", 403);
    const project = await json(path.join(resolved, "project.json"));
    if (project.id !== id) fail("项目记录不一致", 409);
    return { ...project, folder: resolved };
  }
  async list() {
    await mkdir(this.root, { recursive: true });
    const projects = [];
    for (const entry of await readdir(this.root, { withFileTypes: true })) {
      if (!entry.isDirectory() || !validId(entry.name)) continue;
      const p = await this.project(entry.name);
      projects.push(p);
    }
    return { root: await realpath(this.root), stages: STAGES, projects: projects.sort((a, b) => b.createdAt.localeCompare(a.createdAt)) };
  }
  async create({ name, brand = "", brief = "", demo = false }) {
    text(name, 100, "项目名称", true); text(brand, 100, "品牌"); text(brief, 30000, "项目需求");
    await mkdir(this.root, { recursive: true });
    const id = randomUUID();
    const folder = this.folder(id);
    await mkdir(folder);
    const project = { id, name: name.trim(), brand: brand.trim(), demo, createdAt: now(), thread: null };
    await writeFile(path.join(folder, "project.json"), JSON.stringify(project, null, 2), { flag: "wx" });
    await writeFile(path.join(folder, "README.md"), `# ${project.name}\n\n${demo ? "演示项目，品牌与情节均为虚构，不得用作真实客户事实。\n" : ""}独立文案项目。versions 内是不可覆盖的历史快照；drafts 内是工作草稿。请连同整个目录备份，不要当作缓存删除。\n`, { flag: "wx" });
    if (brief.trim()) await this.saveVersion(id, "brief", { content: brief, note: "初始化：原样保存项目需求", baseVersion: 0 });
    return this.project(id);
  }
  async detail(id, stage) {
    stageInfo(stage);
    const project = await this.project(id);
    const dir = path.join(project.folder, "versions", stage);
    const files = await readdir(dir).catch((error) => { if (error.code === "ENOENT") return []; throw error; });
    const versions = await Promise.all(files.filter((f) => /^v\d+\.json$/.test(f)).map((f) => json(path.join(dir, f))));
    versions.sort((a, b) => a.number - b.number);
    const latest = versions.at(-1);
    const draft = await json(path.join(project.folder, "drafts", `${stage}.json`), { content: latest?.content || "", revision: 0, baseVersion: latest?.number || 0 });
    return { project, stage, versions, draft, latest: latest?.number || 0 };
  }
  async saveVersion(id, stage, { content, note = "手动保存", baseVersion, restoredFrom = null, source = "manual" }) {
    text(content, 100000, "文稿", true); text(note, 1000, "修改说明");
    return this.lock(`${id}:${stage}`, async () => {
      const state = await this.detail(id, stage);
      if (baseVersion !== state.latest) fail("当前文稿已有新版本。你的草稿仍然保留，请先查看最新版本再保存。", 409);
      if (restoredFrom && !state.versions.some((v) => v.number === restoredFrom)) fail("历史版本不存在", 404);
      const version = { number: state.latest + 1, content, note, source, restoredFrom, parentVersion: state.latest, createdAt: now() };
      const dir = path.join(state.project.folder, "versions", stage);
      await mkdir(dir, { recursive: true });
      await writeFile(path.join(dir, `v${version.number}.json`), JSON.stringify(version, null, 2), { flag: "wx", mode: 0o600 });
      return version;
    });
  }
  async saveDraft(id, stage, { content, revision, baseVersion }) {
    text(content, 100000, "草稿");
    return this.lock(`${id}:${stage}`, async () => {
      const state = await this.detail(id, stage);
      if (revision !== state.draft.revision) fail("另一窗口已修改草稿。当前输入仍保留在本窗口，请复制备份后重新打开项目。", 409);
      if (!Number.isInteger(baseVersion) || baseVersion < 0 || baseVersion > state.latest) fail("无效的草稿版本");
      const draft = { content, baseVersion, revision: revision + 1, savedAt: now() };
      const dir = path.join(state.project.folder, "drafts");
      await mkdir(dir, { recursive: true });
      await atomic(path.join(dir, `${stage}.json`), draft);
      return draft;
    });
  }
  async bind(id, thread) {
    return this.lock("bindings", async () => {
      const project = await this.project(id);
      if (thread) {
        const { projects } = await this.list();
        if (projects.some((p) => p.id !== id && p.thread?.id === thread.id)) fail("这条对话已绑定其他影片，请为当前影片选择独立对话。", 409);
      }
      const { folder, ...record } = project;
      await atomic(path.join(folder, "project.json"), { ...record, thread });
      return this.project(id);
    });
  }
  async saveMessage(id, message) {
    const project = await this.project(id);
    if (!validId(message.id)) fail("无效消息编号");
    const dir = path.join(project.folder, "conversations");
    await mkdir(dir, { recursive: true });
    await atomic(path.join(dir, `${message.id}.json`), message);
  }
  async messages(id) {
    const project = await this.project(id);
    const dir = path.join(project.folder, "conversations");
    const files = await readdir(dir).catch((error) => { if (error.code === "ENOENT") return []; throw error; });
    return (await Promise.all(files.filter((f) => f.endsWith(".json")).map((f) => json(path.join(dir, f))))).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }
  async context(id, stage, sources=[]) {
    stageInfo(stage);
    // Current draft is sent separately. No fallback to every stage or to historical versions.
    const upstream={
      brief:[], strategy:['brief'], creative:['brief','strategy'],
      copy:['brief','strategy','creative'], pitch:['brief','strategy','creative'],
      challenge:['brief','strategy','creative','copy'],
      final:['brief','strategy','creative','copy','challenge','feedback'],
      feedback:['brief','copy','final'], doctor:['brief']
    }[stage];
    const why={brief:'需求与待核事实',strategy:'传播方向',creative:'创意约束',copy:'当前保存稿',challenge:'异议待核验',feedback:'仅采用明确确认的意见'};
    const states=await Promise.all(upstream.map(key=>this.detail(id,key)));
    return states.map(s=>{
      const v=s.versions.at(-1),title=stageInfo(s.stage).title;
      if(!v)return title+' · 未提供';
      const version=v.number||s.latest, file='versions/'+s.stage+'/v'+version+'.json';
      sources.push({title,version,file,why:why[s.stage]});
      return title+' V'+version+' · '+why[s.stage]+'（已保存，审核状态未知）\\n'+v.content;
    }).join('\\n\\n')||'仅依据本轮输入和当前草稿';
  }
  async seedExamples() {
    return this.lock("examples", async () => {
      const { projects } = await this.list();
      const created = [];
      for (const sample of EXAMPLES) {
        const old = projects.find((p) => p.demo && p.name === sample.name);
        if (old) { created.push(old); continue; }
        const project = await this.create({ ...sample, demo: true });
        for (const [stage, content] of Object.entries(sample.upstream)) await this.saveVersion(project.id, stage, { content, baseVersion: 0, note: "虚构样例 · 用于体验流程，不代表审核结论" });
        for (let i = 0; i < sample.copies.length; i++) await this.saveVersion(project.id, "copy", { content: sample.copies[i], baseVersion: i, note: sample.notes[i], source: "demo" });
        await this.saveMessage(project.id, { id: randomUUID(), stage: "copy", status: "completed", createdAt: now(), request: sample.request, reply: "这是预置的演示反馈，不是实时 AI 回复。请点击上方 V1 / V2 / V3，对比每次修改；也可以把某版载入草稿再修改。", candidate: null });
        created.push(project);
      }
      return created;
    });
  }
}

const EXAMPLES = [
  { name: "样例一 · 远行重卡品牌片", brand: "远行重卡（虚构）", brief: "【虚构演示】90 秒品牌片。受众：需要按时交货的长途司机。目标：用一次准时抵达表现可靠。现有画面：清晨装车、雨夜检查轮胎、到站卸货。不要编造油耗或安全性能数字。", upstream: { strategy: "用司机的一次履约表达可靠；只讲一件事：把答应的货送到。没有已验证的技术参数，不做性能承诺。", creative: "主题《答应的那一趟》。以送货单为线索，雨夜停靠检查形成阻力，清晨交货收束。以下为演示构想，不是真实人物经历。" }, copies: ["天还没亮，他已经出发。\n\n一张送货单，写着今天的目的地。路上有晴天，也有风雨。他握住方向盘，继续向前。\n\n把货送到，把承诺做到。\n\n远行重卡", "出发前，他又看了一眼收货时间。\n\n雨下大了。他靠边停稳，打着手电检查轮胎。电话那头问：还来得及吗？\n\n他没急着回答。检查完，才重新上路。\n\n清晨，仓库的门开了。送货单上，多了一个签名。\n\n远行重卡", "收货时间，他记在心里。\n\n雨夜，他靠边停稳，下车检查。电话响起：还来得及吗？\n\n镜头留给检查的手、雨衣上的水，不用旁白替他说答案。\n\n清晨，仓库门打开。收货人签字，他把单子仔细折好。\n\n【留白，发动机声渐远】\n远行重卡"], notes: ["V1：建立初稿", "V2：把抽象可靠改为雨夜检查与签收动作", "V3：减少解释，增加画面与声音留白"], request: "不要一直说可靠，用一个具体动作表现它，结尾留一点余味。" },
  { name: "样例二 · 微澜科技产品片", brand: "微澜科技（虚构）", brief: "【虚构演示】60 秒产品概念片。受众：整理大量项目资料的设计师。目标：表现找回资料后继续工作的轻松。只展示已设想的搜索交互，不宣称准确率或性能。", upstream: { strategy: "从找不到文件的困境入手，不堆叠科技概念，以恢复创作节奏作为价值。", creative: "主题《接着想下去》。手停在键盘上，查找、找到、继续设计；界面只是工具，人是主角。" }, copies: ["灵感涌现，科技连接未来。\n\n从海量信息中找到所需，让创意高效生长。\n\n微澜科技", "那张图，明明见过。\n\n换了三个文件夹，思路却停在原地。\n\n输入一句还记得的描述。屏幕上的那一张，让他重新想起刚才的构图。\n\n找到它，接着想下去。\n微澜科技", "那张图，明明见过。\n\n【只有翻找文件夹的点击声】\n\n他输入：雨后，蓝色玻璃上的光。\n\n图像出现。鼠标停了一下，接着，回到画布。\n\n不打断你的下一笔。\n微澜科技"], notes: ["V1：故意保留空泛措辞，供对比", "V2：增加具体使用困境", "V3：删去功能解释，用交互与动作承载"], request: "科技感不靠大词，改成一个设计师真实会遇到的情境。" },
  { name: "样例三 · 山间茶品牌短片", brand: "山间茶（虚构）", brief: "【虚构演示】45 秒短片。受众：结束一天工作、想放松片刻的都市年轻人。目标：邀请停下来喝一杯茶。不宣称助眠、治疗或保健效果。画面：关电脑、烧水、泡茶。", upstream: { strategy: "只提供生活片刻，不承诺健康功效；用节奏变慢而不是文字说教。", creative: "主题《等水开的时间》。由办公提示音切到水声，人物给自己留一会儿。" }, copies: ["生活很快，偶尔慢下来。\n\n让一杯茶，陪伴属于自己的时光。\n\n山间茶", "最后一封邮件发出去了。\n\n他合上电脑，去烧了一壶水。没有立刻去拿手机，就看着水汽往上走。\n\n等一杯茶的时间，先不赶路。\n山间茶", "邮件已发送。\n\n【电脑合上。水开始沸腾。】\n\n手机亮了，他把屏幕朝下。\n\n茶叶舒展开来。这一会儿，不用回复。\n\n山间茶"], notes: ["V1：情绪方向初稿", "V2：补入下班后的具体动作", "V3：压缩旁白，留出水声和停顿"], request: "删掉鸡汤式表达，少说一点，把安静留给画面。" }
];
