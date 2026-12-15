import { randomUUID } from 'node:crypto';
import { mkdir, writeFile, access, readFile, rename } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { buildFinalCutXml } from './fcpxml.mjs';
import { validateLibrary } from './final-cut-context.mjs';
import { DEFAULT_EVENT, librarySession, defaultDestination, eventName as validateEventName } from './final-cut-destination.mjs';
import {selectionItems, selectionPlan} from './final-cut-selection.mjs';

export const FINAL_CUT_EVENT = DEFAULT_EVENT;
const execute = promisify(execFile);
const fail = (message, statusCode = 409) => Object.assign(new Error(message), {statusCode});
function fingerprint(context) {
  return librarySession(context);
}
export class FinalCutTransfer {
  constructor({readContext, exportDirectory, validate = validateLibrary, checkMedia = checkFinalCutMedia, now = Date.now, deliver, save, loadPreference, savePreference}) {
    this.readContext = readContext;
    this.validate = validate;
    this.checkMedia = checkMedia;
    this.now = now;
    this.drafts = new Map();
    this.busy = false;
    let memory = null;
    const preferencePath = exportDirectory && path.join(exportDirectory, 'destination.json');
    this.loadPreference = loadPreference || (async () => {
      if (!preferencePath) return memory;
      try { return JSON.parse(await readFile(preferencePath, 'utf8')); }
      catch (error) { if (error.code === 'ENOENT') return null; throw error; }
    });
    this.savePreference = savePreference || (async value => {
      if (!preferencePath) { memory = structuredClone(value); return; }
      await mkdir(exportDirectory, {recursive:true});
      const temporary = `${preferencePath}.${randomUUID()}.tmp`;
      await writeFile(temporary, JSON.stringify(value), {encoding:'utf8', flag:'wx', mode:0o600});
      await rename(temporary, preferencePath);
    });
    this.save = save || (async (id, xml) => {
      await mkdir(exportDirectory, {recursive: true});
      const destination = path.join(exportDirectory, `导演工具箱选片-${id}.fcpxml`);
      await writeFile(destination, xml, {encoding: 'utf8', flag: 'wx'});
      return destination;
    });
    this.deliver = deliver || (async destination => {
      await execute('/usr/bin/open', ['-b', 'com.apple.FinalCut', destination], {timeout: 15000});
    });
  }
  async prepare({items, query = ''}) {
    // Validate the clip range before asking the user to choose a destination.
    buildFinalCutXml({items, query});
    for (const [id, draft] of this.drafts) if ((draft.selectionExpires ?? draft.expires) < this.now() && !draft.pending) this.drafts.delete(id);
    if (this.drafts.size >= 100) throw fail('待确认的发送过多，请稍后重试', 429);
    const context = await this.readContext();
    let defaults;
    try { defaults = defaultDestination(context, await this.loadPreference()); }
    catch { defaults = {destination:null, reason:'无法读取上次目标，请重新选择并保存。'}; }
    const id = randomUUID();
    const draft = {id, items: structuredClone(items), query, context, signature: fingerprint(context), expires: this.now() + 180000};
    this.drafts.set(id, draft);
    return {id, eventName: FINAL_CUT_EVENT, context, ...defaults, expiresAt: draft.expires,
      items: items.map(item => ({name: item.asset.name, startTime: item.startTime ?? 0, endTime: item.endTime ?? item.asset.duration}))};
  }
  async remember({id, libraryPath, eventName = FINAL_CUT_EVENT, confirmed}) {
    const draft = this.drafts.get(id);
    if (!draft || draft.expires < this.now()) throw fail('目标确认已过期，请重新识别');
    if (confirmed !== true) throw fail('请先确认要保存的目标');
    if (this.busy) throw fail('正在发送素材，请稍后再更换目标');
    this.busy = true;
    try {
      const destination = await this.validateDestination(draft, libraryPath, eventName);
      await this.savePreference({...destination,session:draft.signature});
      return {ok:true,destination};
    } finally { this.busy = false; }
  }
  async validateDestination(draft, libraryPath, eventName) {
    const name = validateEventName(eventName);
    if (!draft.context.candidates.some(item => item.path === libraryPath)) throw fail('请选择本次实际打开的资源库');
    const fresh = await this.readContext();
    if (!fresh.running || fingerprint(fresh) !== draft.signature) throw fail('打开的资源库已变化，请重新识别并确认；没有导入任何素材。');
    const canonical = await this.validate(libraryPath);
    if (canonical !== libraryPath || !fresh.candidates.some(item => item.path === canonical)) throw fail('资源库已关闭或位置发生变化，请重新识别');
    return {libraryPath:canonical,eventName:name};
  }
  async send({id, libraryPath, eventName = FINAL_CUT_EVENT, confirmed}) {
    const draft = this.drafts.get(id);
    if (!draft) throw fail('请重新识别本次目标资源库，再确认发送');
    if (draft.result) return draft.result; // Replayed requests must not import twice.
    if (draft.pending) return draft.pending;
    if (draft.expires < this.now()) throw fail('目标确认已过期，请重新识别当前资源库');
    if (confirmed !== true) throw fail('请先确认本次发送的资源库');
    if (!draft.context.candidates.some(item => item.path === libraryPath)) throw fail('请选择本次实际打开的资源库');
    if (this.busy) throw fail('已有镜头正在发送，请稍后重试');
    this.busy = true;
    draft.pending = this.dispatch(draft, libraryPath, eventName);
    try { return await draft.pending; }
    finally { draft.pending = null; this.busy = false; }
  }
  async dispatch(draft, libraryPath, eventName) {
    await this.checkMedia(draft.items);
    const destinationInfo = await this.validateDestination(draft, libraryPath, eventName);
    const canonical = destinationInfo.libraryPath;
    eventName = destinationInfo.eventName;
    await this.savePreference({...destinationInfo,session:draft.signature});
    draft.selectionItems = selectionItems(draft.items, draft.id);
    const xml = buildFinalCutXml({items: draft.selectionItems, query: draft.query, mode: 'event', eventName, libraryPath: canonical});
    const destination = await this.save(randomUUID(), xml);
    try { await this.deliver(destination); }
    catch (error) {
      // Preserve the export and don't silently retry an indeterminate delivery.
      draft.expires = 0;
      throw fail(`未能确认已交给 Final Cut：${error.message}。请先检查 Final Cut 是否已接收，再重新发送。`, 502);
    }
    draft.result = {ok: true, status: 'dispatched', imported: false, path: destination, itemCount: draft.items.length,
      libraryPath: canonical, eventName, sourcePolicy: 'link-original',
      selectionId:draft.id, selectionReady:false,
      selections:draft.selectionItems.map(item=>({label:item.browserName,startTime:item.startTime,endTime:item.endTime})),
      message: `已交给 Final Cut，请在“${eventName}”事件中确认导入结果。`};
    draft.selectionExpires = this.now() + 30 * 60 * 1000;
    return draft.result;
  }
  async selection({id, index = 0}) {
    const draft = this.drafts.get(id);
    if (!draft?.result || !draft.selectionItems || draft.selectionExpires < this.now()) throw fail('本次选区交接已过期，请在 FCP 手动选择标记范围；不要重复发送素材');
    const fresh = await this.readContext();
    if (!fresh.running || fingerprint(fresh) !== draft.signature) throw fail('Final Cut 或打开的资源库已变化，已停止定位；没有修改时间线');
    return selectionPlan(draft,index);
  }
}

export async function checkFinalCutMedia(items) {
  for (const item of items) {
    try { await access(item.asset.path); }
    catch { throw fail(`原素材不可读取，请检查外接硬盘：${item.asset.name}`, 400); }
  }
}
